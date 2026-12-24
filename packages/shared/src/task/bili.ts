import path from "node:path";
import fs from "fs-extra";
import axios from "axios";
import pLimit from "p-limit";

import { Client, TvQrcodeLogin, WebQrcodeLogin, WebVideoUploader, utils } from "@renmu/bili-api";
import { getRoomIdFromURL, resolveShortURL } from "@bililive-tools/bilibili-recorder/url.js";
import { parseBiliCookie } from "../biliLogin.js";
import M3U8Downloader from "@renmu/m3u8-downloader";
import { appConfig } from "../config.js";
import { container } from "../index.js";
import { statisticsService } from "../db/index.js";

import {
  BiliAddVideoTask,
  taskQueue,
  BiliDownloadVideoTask,
  BiliPartVideoTask,
  BiliEditVideoTask,
  BilibiliLiveDownloadVideoTask,
} from "./task.js";
import log from "../utils/log.js";
import {
  sleep,
  encrypt,
  decrypt,
  getTempPath,
  replaceExtName,
  trashItem,
  uuid,
} from "../utils/index.js";
import { sendNotify } from "../notify.js";
import { getBinPath, pasrseMetadata, promiseTask } from "./video.js";
import {
  formatTitle,
  formatSeasonTitle,
  formatPartTitle,
  formatDesc,
  buildRoomLink,
} from "../utils/webhook.js";

import type { BiliupConfig, BiliUser, AppConfig as AppConfigType } from "@biliLive-tools/types";
import type { MediaOptions, DescV2 } from "@renmu/bili-api/dist/types/index.js";
import type { WebCredential } from "@renmu/bili-api";
import type { Item as MediaItem } from "./BiliCheckQueue.js";

type ClientInstance = InstanceType<typeof Client>;
type ParsedUploadFileMeta = Awaited<ReturnType<typeof pasrseMetadata>>;
type UploadFileMeta = ParsedUploadFileMeta & {
  index?: number;
};
type UploadFileItem = {
  path: string;
  title?: string;
  meta?: UploadFileMeta;
};
type UploadFileInput = string[] | UploadFileItem[];
type NormalizedUploadFileItem = {
  path: string;
  title: string;
  meta?: UploadFileMeta;
};
type UploadFormatContext = {
  title: string;
  username: string;
  time: string;
  roomId: string | number;
  filename: string;
};

// 用于存储最近发送的通知，key为aid，value为发送时间戳
const notificationCache = new Map<number, number>();

/**
 * 带限流功能的通知发送函数
 * @param title 通知标题
 * @param desp 通知内容
 * @param aid 稿件ID
 * @param options 通知选项
 */
async function sendNotifyWithThrottle(
  title: string,
  desp: string,
  aid: number,
  options?: Parameters<typeof sendNotify>[2],
) {
  const now = Date.now();
  const lastNotificationTime = notificationCache.get(aid);

  // 如果5秒内已经发送过通知，则跳过
  if (lastNotificationTime && now - lastNotificationTime < 5000) {
    log.info(`稿件 ${aid} 的通知在5秒内已发送过，跳过`);
    return;
  }

  // 更新缓存
  notificationCache.set(aid, now);

  // 发送通知
  await sendNotify(title, desp, options);

  // 5秒后清理缓存
  setTimeout(() => {
    notificationCache.delete(aid);
  }, 5000);
}

/**
 * 生成client
 */
export async function createClient(uid?: number) {
  const client = new Client();

  const mid = uid || appConfig.get("uid");

  if (!mid) {
    return client;
  }
  const user = readUser(mid);
  if (user) {
    await client.setAuth(user.cookie, user.mid, user.accessToken);
    const key = `bili_ticket_${mid}`;
    const cached = statisticsService.query(key);
    let ticketCookie: { bili_ticket: string; bili_ticket_expires: number } | undefined;
    if (cached) {
      try {
        const value = JSON.parse(cached.value);
        if (
          typeof value?.bili_ticket === "string" &&
          value.bili_ticket &&
          typeof value.bili_ticket_expires === "number" &&
          value.bili_ticket_expires > Math.floor(Date.now() / 1000)
        ) {
          ticketCookie = value;
        }
      } catch {
        log.warn("bili_ticket 缓存解析失败", mid);
      }
    }
    if (!ticketCookie) {
      const ticket = await client.common.getBiliTicket(true);
      ticketCookie = {
        bili_ticket: ticket.ticket,
        bili_ticket_expires: ticket.created_at + ticket.ttl,
      };
      statisticsService.addOrUpdate({
        where: { stat_key: key },
        create: { stat_key: key, value: JSON.stringify(ticketCookie) },
      });
    }
    await client.setAuth({ ...user.cookie, ...ticketCookie }, user.mid, user.accessToken);

    // console.log(`已使用用户 ${user.name}(${user.mid}) 的cookie创建client`, {
    //   ...user.cookie,
    //   ...ticketCookie,
    // });
    return client;
  } else {
    log.error("用户不存在", mid);
    return client;
  }
}

/**
 * 获取上传账号的昵称，用于在任务名称中区分上传账号
 * @param uid 用户uid，为空时使用当前默认账号
 */
function getUserName(uid?: number): string {
  const mid = uid || appConfig.get("uid");
  if (!mid) return "";

  try {
    const user = readUser(mid);
    return user?.name || `${mid}`;
  } catch (error) {
    log.error("读取用户昵称失败", error);
    return `${mid}`;
  }
}

export async function getRoomInfo(room_id: number, uid?: number) {
  const client = await createClient(uid);
  return client.live.getRoomInfo(room_id);
}

export async function getSliceList(liveUid: number) {
  const client = await createClient();
  return client.live.getSliceList({
    live_uid: liveUid,
    time_range: 3,
    page: 1,
    page_size: 50,
  });
}

export async function getSliceStream(params: {
  live_key: string;
  start_time: number;
  end_time: number;
  live_uid: number;
}) {
  const client = await createClient();
  return client.live.getSliceStream(params);
}

export async function getArchives(
  params?: Parameters<ClientInstance["platform"]["getArchives"]>[0],
  uid?: number,
) {
  const client = await createClient(uid);
  return client.platform.getArchives(params);
}

async function checkTag(tag: string, uid: number) {
  const client = await createClient(uid);
  return client.platform.checkTag(tag);
}

async function searchTopic(keyword: string, uid: number) {
  const client = await createClient(uid);
  return client.platform.searchTopic({
    page_size: 20,
    offset: 0,
    keywords: keyword,
  });
}

async function getUserInfo(mid: number) {
  const client = await createClient();
  return client.user.getUserInfo(mid);
}

async function getMyInfo(uid: number) {
  const client = await createClient(uid);
  return client.user.getMyInfo();
}

function login() {
  const web = new WebQrcodeLogin();
  web.on("error", (error) => log.warn(error.data?.message || error.message || "扫码登录失败"));
  return web.login();
}

async function getArchiveDetail(videoId: string, uid?: number) {
  const client = await createClient(uid);
  return client.video.detail(
    /^av\d+$/.test(videoId) ? { aid: Number(videoId.slice(2)) } : { bvid: videoId },
  );
}

async function getSeriesInfo(seriesId: number) {
  const client = await createClient();
  return client.user.getSeriesInfo({ series_id: seriesId });
}

async function getSeriesVideos(params: Parameters<ClientInstance["user"]["getSeriesVideos"]>[0]) {
  const client = await createClient();
  return client.user.getSeriesVideos(params);
}

async function getSeasons(params: Parameters<ClientInstance["user"]["getSeasons"]>[0]) {
  const client = await createClient();
  return client.user.getSeasons(params);
}

async function getPlayUrl(bvid: string, cid: number, uid?: number) {
  const client = await createClient(uid);
  return client.video.playurl({ bvid, cid, fnval: 16 | 4048, fourk: 1 });
}

async function getVideoSubtitles(bvid: string, cids: number[], uid?: number) {
  const client = await createClient(uid);
  const subtitles = new Map<number, { label: string; value: string }[]>();
  if (!client.auth.cookie) return subtitles;

  const video = client.video;
  const limit = pLimit(3);
  await Promise.all(
    cids.map((cid) =>
      limit(async () => {
        try {
          const info = await video.playerInfo({ bvid, cid });
          const tracks = info.subtitle?.subtitles ?? [];
          subtitles.set(
            cid,
            tracks.map(({ lan, lan_doc }) => ({ label: lan_doc || lan, value: lan })),
          );
        } catch (error) {
          log.warn(`获取字幕列表失败：${bvid} / ${cid}`, error);
        }
      }),
    ),
  );
  return subtitles;
}

/**
 * 直播回放下载
 */
async function sliceDownload(
  output: string,
  url: string,
  options: {
    override?: boolean;
  },
) {
  if ((await fs.pathExists(output)) && !options.override) throw new Error(`${output}已存在`);

  const { ffmpegPath } = getBinPath();
  const downloader = new M3U8Downloader(url, output, {
    convert2Mp4: true,
    ffmpegPath: ffmpegPath,
    segmentsDir: path.join(getTempPath(), uuid()),
    suffix: "m4s",
    retries: 8,
  });

  const task = new BilibiliLiveDownloadVideoTask(downloader, {
    name: `下载任务：${path.parse(output).name}`,
  });
  taskQueue.addTask(task, false);

  return task;
}

// 下载视频
async function download(
  options: {
    bvid: string;
    cid: number;
    output: string;
    override?: boolean;
    onlyAudio?: boolean;
    danmu?: "none" | "xml";
    subtitleLang?: string;
    qn?: number;
    waitForCompletion?: boolean;
  },
  uid?: number,
) {
  if ((await fs.pathExists(options.output)) && !options.override)
    throw new Error(`${options.output}已存在`);

  const client = await createClient(uid);
  if (options.subtitleLang && !client.auth.cookie) throw new Error("请先登录 B 站再下载字幕");
  const { ffmpegPath } = getBinPath();
  const tmpPath = getTempPath();
  const { waitForCompletion, ...downloadOptions } = options;
  const command = await client.video.dashDownload(
    {
      ...downloadOptions,
      ffmpegBinPath: ffmpegPath,
      cachePath: tmpPath,
      disableVideo: options.onlyAudio,
    },
    {
      // @ts-ignore
      qn: Number(options.qn),
    },
    false,
  );

  const { bvid, cid, output, subtitleLang } = options;
  const downloadSubtitle = async () => {
    if (!subtitleLang) return;
    const srtPath = replaceExtName(output, ".srt");
    if (!options.override && (await fs.pathExists(srtPath))) return;
    await client.video.downloadSubtitle({ bvid, cid, lan: subtitleLang, output: srtPath });
  };
  const downloadDanmu = async () => {
    if (!options.danmu || options.danmu === "none") return;
    const data = await client.video.getAllDm({ bvid, cid });
    await fs.writeFile(replaceExtName(output, ".xml"), await utils.protoBufToXml(data));
  };

  const task = new BiliDownloadVideoTask(
    command,
    {
      name: `下载任务：${path.parse(options.output).name}`,
    },
    {
      onEnd: async () => {
        const [subtitle, danmu] = await Promise.allSettled([downloadSubtitle(), downloadDanmu()]);
        const errors: string[] = [];
        if (subtitle.status === "rejected") errors.push(`字幕下载失败：${subtitle.reason}`);
        if (danmu.status === "rejected") errors.push(`弹幕下载失败：${danmu.reason}`);
        if (errors.length) throw new Error(`视频已保存，${errors.join("，")}`);
      },
    },
  );

  const completion = waitForCompletion ? promiseTask(task) : undefined;
  taskQueue.addTask(task, false);
  if (completion) await completion;
  return { taskId: task.taskId };
}

/**
 * 解析desc
 */
export function parseDesc(input: string): DescV2[] {
  const tokens: DescV2[] = [];

  const regex = /\[([^\]]*)\]<([^>]*)>/g;
  let lastIndex = 0;
  let match;

  while ((match = regex.exec(input)) !== null) {
    const precedingText = input.substring(lastIndex, match.index);
    if (precedingText) {
      tokens.push({ raw_text: precedingText, type: 1, biz_id: "" });
    }

    const innerText = match[1];
    const biz_id = match[2];
    tokens.push({ raw_text: innerText, type: 2, biz_id });

    lastIndex = regex.lastIndex;
  }

  const trailingText = input.substring(lastIndex);
  if (trailingText) {
    tokens.push({ raw_text: trailingText, type: 1, biz_id: "" });
  }

  return tokens;
}

export function formatOptions(options: BiliupConfig, coverDir: string | undefined = undefined) {
  const descV2 = parseDesc(options.desc || "");
  const hasAt = descV2.some((item) => item.type === 2);
  const desc = descV2
    .map((item) => {
      if (item.type === 1) {
        return item.raw_text;
      } else if (item.type === 2) {
        return `@${item.raw_text} `;
      } else {
        throw new Error(`不存在该type:${item.type}`);
      }
    })
    .join("");
  const tags = (options.tag ?? []).map((item) => item.trim());
  if (options.topic_name) {
    tags.unshift(options.topic_name);
  }

  let cover: string | undefined;
  if (options.cover) {
    if (path.isAbsolute(options.cover)) {
      cover = options.cover;
    } else {
      if (coverDir) cover = path.join(coverDir, options.cover);
    }
  } else {
    cover = undefined;
  }

  if (cover && !fs.pathExistsSync(cover)) {
    console.warn("封面不存在", cover);
    cover = undefined;
  }

  // 联合投稿时自动设置copyright为3
  const hasStaffs = !!(options.staffs && options.staffs.length > 0);
  const finalCopyright = hasStaffs ? 3 : options.copyright;

  let creationStatement: { id: -1 | 1 | 2 | 3 | 4 } | undefined = undefined;
  if (finalCopyright === 1 || finalCopyright === 3) {
    if (options.creationStatement) {
      creationStatement = { id: options.creationStatement };
    }
    if (finalCopyright === 3 && !options.creationStatement) {
      creationStatement = { id: -1 };
    }
  }

  const data = {
    cover: cover,
    title: options.title,
    // 移除老分区后，web的默认分区为21
    tid: 21,
    human_type2: options.human_type2,
    tag: tags.slice(0, 10).join(","),
    copyright: finalCopyright,
    source: options.source,
    dolby: options.dolby,
    lossless_music: options.hires,
    no_reprint: options.noReprint,
    up_close_danmu: options.closeDanmu ? true : false,
    up_close_reply: options.closeReply ? true : false,
    up_selection_reply: options.selectiionReply ? true : false,
    open_elec: 0,
    desc_v2: hasAt ? descV2 : undefined,
    desc: desc,
    recreate: options.recreate || -1,
    no_disturbance: options.no_disturbance || 0,
    topic_id: options.topic_id,
    mission_id: options.mission_id,
    is_only_self: options.is_only_self || 0,
    space_hidden: options.space_hidden || 2,
    dtime: options.dtime ? options.dtime : undefined,
    act_reserve: options.act_reserve ? options.act_reserve : undefined,
    staffs:
      options.staffs && options.staffs.length > 0
        ? options.staffs.map((s: any) => ({ title: s.title, mid: Number(s.mid) }))
        : undefined,
    watermark:
      finalCopyright === 2 || options.watermark === undefined
        ? undefined
        : { state: options.watermark },
    creation_statement: creationStatement,
  };
  return data as MediaOptions;
}

/**
 * 合集列表
 */
async function getSeasonList(uid: number) {
  const client = await createClient(uid);
  return client.platform.getSeasonList({
    pn: 1,
    ps: 100,
  });
}

/**
 * 上传视频接口
 */
export async function addMediaApi(
  uid: number,
  video: { cid: number; filename: string; title: string; desc?: string }[],
  options: BiliupConfig,
) {
  const globalConfig = container.resolve("globalConfig");
  const mediaOptions = formatOptions(options, path.join(globalConfig.userDataPath, "cover"));
  const client = await createClient(uid);
  return client.platform.addMediaWebApiV3(video, mediaOptions);
}

/**
 * 编辑视频接口
 */
export async function editMediaApi(
  uid: number,
  aid: number,
  video: { cid: number; filename: string; title: string; desc?: string }[],
  options: BiliupConfig,
) {
  const mediaOptions = {
    sortByCid: options.sortByCid,
  };
  // console.log("编辑视频", options);

  // const globalConfig = container.resolve("globalConfig");
  // const mediaOptions = formatOptions(options, path.join(globalConfig.userDataPath, "cover"));
  const client = await createClient(uid);
  return client.platform.editMediaWebApi(video, { aid, ...mediaOptions }, "append");
}

/**
 * 格式化上传稿件参数，并非上传接口
 */
function formatMediaOptions(options: AppConfigType["biliUpload"]) {
  let line = options.line ?? "auto";
  const splitedLine = line.split("-");
  let zone = "";

  if (splitedLine.length === 2) {
    [zone, line] = splitedLine;
  }

  return {
    ...options,
    line: line,
    zone: zone,
    limitRate: Math.floor((options.limitRate || 0) / (options.concurrency || 1)),
    bcutPreUpload: true,
    lineBlacklist: ["cs-bldsa"],
  };
}

/**
 * 审核后的相关操作
 */
async function biliMediaAction(
  status: "completed" | "error",
  options: {
    comment?: string;
    top: boolean;
    notification?: boolean;
    uid: number;
    aid: number;
    removeOriginAfterUploadCheck?: boolean;
    files: string[];
  },
  media: MediaItem,
) {
  if (status === "completed") {
    // 通知
    if (options.notification) {
      const notification = appConfig.get("notification")?.task?.mediaStatusCheck;
      if (notification?.includes("success")) {
        try {
          await sendNotifyWithThrottle(
            `《${media.title}》稿件审核通过`,
            `请前往B站创作中心查看详情\n稿件名：${media.title}`,
            options.aid!,
            {
              type: "mediaStatusCheck",
              context: {
                event: "media_status_success",
                eventLabel: "稿件审核通过",
                aid: options.aid,
                mediaTitle: media.title,
                mediaStatus: media.state_desc,
                mediaStateCode: media.state,
                uid: options.uid,
              },
            },
          );
        } catch (error) {
          log.error("发送通知失败", error);
        }
      }
    }
    // 评论
    if (options.comment) {
      try {
        const client = await createClient(options.uid);
        const res = await client.reply.add({
          oid: options.aid,
          type: 1,
          message: options.comment,
          plat: 1,
        });
        if (options.top) {
          await sleep(5000);
          await client.reply.top({ oid: options.aid, type: 1, action: 1, rpid: res.rpid });
        }
      } catch (error) {
        log.error("评论失败", error);
      }
    }
    // 删除源文件
    if (options.removeOriginAfterUploadCheck) {
      for (const file of options.files) {
        try {
          await trashItem(file);
        } catch (error) {
          log.error("删除源文件失败", error);
        }
      }
    }
  } else {
    // 通知
    if (options.notification) {
      const notification = appConfig.get("notification")?.task?.mediaStatusCheck;
      if (notification?.includes("failure")) {
        try {
          await sendNotifyWithThrottle(
            `《${media.title}》稿件审核未通过`,
            `请前往B站创作中心查看详情\n稿件名：${media.title}\n状态：${media.state_desc}\n状态码：${media.state}`,
            options.aid!,
            {
              type: "mediaStatusCheck",
              context: {
                event: "media_status_failure",
                eventLabel: "稿件审核未通过",
                aid: options.aid,
                mediaTitle: media.title,
                mediaStatus: media.state_desc,
                mediaStateCode: media.state,
                uid: options.uid,
              },
            },
          );
        } catch (error) {
          log.error("发送通知失败", error);
        }
      }
    }
  }
}

function normalizeUploadFiles(filePath: UploadFileInput): NormalizedUploadFileItem[] {
  return filePath.map((item) => {
    if (typeof item === "string") {
      return {
        path: item,
        title: path.parse(item).name,
      };
    }

    return {
      path: item.path,
      title: item.title ?? path.parse(item.path).name,
      meta: item.meta,
    };
  });
}

async function resolveUploadFileMeta(
  item: NormalizedUploadFileItem,
  onErrorMessage: string,
): Promise<UploadFileMeta | null> {
  if (item.meta !== undefined) {
    return item.meta;
  }

  try {
    return await pasrseMetadata({
      videoFilePath: item.path,
    });
  } catch (e) {
    log.warn(onErrorMessage, e);
    return null;
  }
}

function getUploadFormatContext(
  meta: UploadFileMeta | null,
  filePath: string,
): UploadFormatContext | null {
  if (!meta?.title || !meta.username || !meta.roomId || !meta.startTimestamp) {
    return null;
  }

  const filename = path.parse(filePath).name;
  return {
    title: meta.title,
    username: meta.username,
    time: new Date(meta.startTimestamp * 1000).toISOString(),
    roomId: meta.roomId,
    filename: filename,
  };
}

function hasTemplateVariable(template?: string) {
  return !!template?.trim() && (template.includes("{{") || template.includes("<%"));
}

/**
 * 预格式化选项
 * 解析视频元数据并格式化标题、分P标题和转载来源
 * @param options 上传配置
 * @param filePath 视频文件路径数组
 * @returns 格式化后的配置
 */
export async function preFormatOptions(
  options: BiliupConfig,
  filePath: UploadFileInput,
): Promise<{
  options: BiliupConfig;
  videos: { path: string; title: string }[];
}> {
  if (filePath.length === 0) {
    return { options, videos: [] };
  }

  const normalizedFiles = normalizeUploadFiles(filePath);

  // 判断是否需要解析元数据
  const needParseForTitle = hasTemplateVariable(options.title);
  const needParseForSource = options.copyright === 2 && !options.source;
  const needParseForPartTitle = hasTemplateVariable(options.partTitleTemplate);
  const needParseForDesc = hasTemplateVariable(options.desc);
  const needParseForSeasonTitle =
    !!options.seasonId &&
    hasTemplateVariable(options.seasonTitleTemplate) &&
    options.seasonTitleTemplate?.trim() !== "{{mediaTitle}}";

  const resultOptions = { ...options };
  const formatSeasonOptions = (context?: UploadFormatContext | null) => {
    if (options.seasonId) {
      resultOptions.seasonTitleTemplate = formatSeasonTitle(
        {
          filename: path.parse(normalizedFiles[0].path).name,
          ...context,
          mediaTitle: resultOptions.title,
        },
        options.seasonTitleTemplate,
      );
    }
  };

  if (
    !needParseForTitle &&
    !needParseForSource &&
    !needParseForPartTitle &&
    !needParseForDesc &&
    !needParseForSeasonTitle
  ) {
    formatSeasonOptions();
    // 不需要解析，直接返回
    return {
      options: resultOptions,
      videos: normalizedFiles.map((item) => ({
        path: item.path,
        title: item.title,
      })),
    };
  }

  let firstFormatContext: UploadFormatContext | null = null;
  if (needParseForTitle || needParseForDesc || needParseForSource || needParseForSeasonTitle) {
    const firstFile = normalizedFiles[0];
    const firstMeta = await resolveUploadFileMeta(firstFile, "解析视频文件信息失败");
    firstFormatContext = getUploadFormatContext(firstMeta, firstFile.path);

    // 格式化主标题
    if (needParseForTitle && firstFormatContext) {
      resultOptions.title = formatTitle(firstFormatContext, options.title);
    }

    // 格式化简介
    if (needParseForDesc && firstFormatContext) {
      resultOptions.desc = formatDesc(firstFormatContext, options.desc!);
    }

    // 处理转载来源
    if (needParseForSource) {
      if (firstMeta?.platform && firstMeta.roomId) {
        const source = buildRoomLink(firstMeta.platform, firstMeta.roomId);
        if (source) {
          resultOptions.source = source;
        } else {
          log.warn(
            `构建转载来源链接失败，平台${firstMeta.platform}或房间号${firstMeta.roomId}可能无效`,
          );
        }
      }
      if (!resultOptions.source && firstMeta?.roomId) {
        // 如果平台信息不可用，但有房间号，尝试使用房间号
        resultOptions.source = firstMeta.roomId;
      }
    }
  }

  formatSeasonOptions(firstFormatContext);

  // 格式化分P标题
  const videos: { path: string; title: string }[] = [];
  if (needParseForPartTitle) {
    for (let i = 0; i < normalizedFiles.length; i++) {
      const item = normalizedFiles[i];
      const itemMeta = await resolveUploadFileMeta(item, `解析分P[${i + 1}]元数据失败，使用原标题`);
      const itemFormatContext = getUploadFormatContext(itemMeta, item.path);

      if (itemFormatContext) {
        const formattedTitle = formatPartTitle(
          {
            ...itemFormatContext,
            index: itemMeta?.index ?? i + 1,
          },
          options.partTitleTemplate!,
        );
        videos.push({ path: item.path, title: formattedTitle });
      } else {
        videos.push({ path: item.path, title: item.title });
        log.warn(`分P[${i + 1}]元数据不完整，使用原标题`);
      }
    }
  } else {
    // 不需要格式化分P标题，使用原标题
    for (const item of normalizedFiles) {
      videos.push({ path: item.path, title: item.title });
    }
  }

  return { options: resultOptions, videos };
}

// 排队期间可以取消或追加分 P，审核通过后只清理最初选择且实际提交的文件。
function getSubmittedFiles(videos: { path: string }[], submittedPaths: ReadonlySet<string>) {
  return videos.map((video) => video.path).filter((file) => submittedPaths.has(file));
}

/**
 * 上传稿件
 */
async function addMedia(
  filePath: UploadFileInput,
  options: BiliupConfig,
  uid: number,
  extraOptions?: {
    limitedUploadTime?: [] | [string, string];
    afterUploadDeletAction?: "none" | "delete" | "deleteAfterCheck";
    // 强制检查稿件状态
    forceCheck?: boolean;
    checkCallback?: (status: "completed" | "error") => void;
  },
) {
  // 预格式化选项（解析元数据、格式化标题等）
  const { options: formattedOptions, videos } = await preFormatOptions(options, filePath);

  if (formattedOptions.title.length > 80) {
    throw new Error("标题不能超过80个字符");
  }
  const client = await createClient(uid);
  const userName = getUserName(uid);

  const pTask = new BiliAddVideoTask(
    {
      name: `创建稿件：${formattedOptions.title}${userName ? `(${userName})` : ""}`,
      uid,
      mediaOptions: formattedOptions,
    },
    {
      onEnd: async (data, submittedPaths) => {
        try {
          // 合集相关功能
          if (formattedOptions.seasonId) {
            const archive = await client.platform.getArchive({ aid: data.aid });
            const cid = archive.videos[0].cid;
            let sectionId = formattedOptions.sectionId;
            if (!formattedOptions.sectionId) {
              sectionId = (await client.platform.getSeasonDetail(formattedOptions.seasonId))
                .sections.sections[0].id;
            }
            if (!sectionId) {
              throw new Error("无法获取合集分区ID");
            }
            client.platform.addMedia2Season({
              sectionId: sectionId,
              episodes: [
                {
                  aid: data.aid,
                  cid: cid,
                  title: formattedOptions.seasonTitleTemplate || formattedOptions.title,
                },
              ],
            });
          }
        } catch (error) {
          log.error("加入合集失败", error);
        }
        // 稿件检查
        if (
          extraOptions?.forceCheck ||
          (formattedOptions.autoComment && formattedOptions.comment) ||
          appConfig.get("notification")?.task?.mediaStatusCheck?.length ||
          extraOptions?.afterUploadDeletAction === "deleteAfterCheck"
        ) {
          const commentQueue = container.resolve("commentQueue");
          commentQueue.add({
            aid: data.aid,
            uid: uid,
          });

          commentQueue.once(`update:${data.aid}`, (status, media) => {
            biliMediaAction(
              status,
              {
                comment: formattedOptions.autoComment ? formattedOptions.comment : "",
                top: formattedOptions.commentTop || false,
                notification: !!appConfig.get("notification")?.task?.mediaStatusCheck?.length,
                removeOriginAfterUploadCheck:
                  extraOptions?.afterUploadDeletAction === "deleteAfterCheck",
                files: getSubmittedFiles(videos, submittedPaths),
                uid: uid,
                aid: data.aid,
              },
              media,
            );
            extraOptions?.checkCallback && extraOptions?.checkCallback(status);
          });
        }

        // 处理上传后操作
        if (extraOptions?.afterUploadDeletAction === "delete") {
          for (const video of videos) {
            try {
              trashItem(video.path);
            } catch (error) {
              log.error("删除源文件失败", error);
            }
          }
        }
      },
    },
  );

  const config = appConfig.getAll();
  const uploadOptions = config.biliUpload;
  for (const part of videos) {
    const uploader = new WebVideoUploader(part, client.auth, formatMediaOptions(uploadOptions));

    const task = new BiliPartVideoTask(
      uploader,
      {
        name: `上传视频：${part.title}(${path.parse(part.path).base})`,
        pid: pTask.taskId,
        limitTime: extraOptions?.limitedUploadTime ?? [],
        uid: pTask.uid,
      },
      {},
    );

    taskQueue.addTask(task, false);
    pTask.addTask(task);
  }
  taskQueue.addTask(pTask, true);

  return pTask;
}

/**
 * 编辑稿件
 */
export async function editMedia(
  aid: number,
  filePath: UploadFileInput,
  options: BiliupConfig,
  uid: number,
  extraOptions?: {
    limitedUploadTime?: [] | [string, string];
    afterUploadDeletAction?: "none" | "delete" | "deleteAfterCheck";
    // 强制检查稿件状态
    forceCheck?: boolean;
    // 用于排序，按照列表顺序排序，cid可能为空，如果cid为空从上传分P件名中提取cid
    sortParams?: { filePath: string; cid?: number }[];
    checkCallback?: (status: "completed" | "error") => void;
  },
) {
  if (filePath.length === 0) {
    throw new Error("请至少上传一个视频");
  }

  // 预格式化选项（解析元数据、格式化标题等）
  const { options: formattedOptions, videos } = await preFormatOptions(options, filePath);

  const client = await createClient(uid);
  const title = videos[0].title;
  const userName = getUserName(uid);

  const pTask = new BiliEditVideoTask(
    {
      name: `编辑稿件：${title}${userName ? `(${userName})` : ""}`,
      uid,
      mediaOptions: formattedOptions,
      aid,
      sortParams: extraOptions?.sortParams,
    },
    {
      onEnd: async (_data, submittedPaths) => {
        // 审核检查
        if (
          extraOptions?.forceCheck ||
          appConfig.get("notification")?.task?.mediaStatusCheck?.length ||
          extraOptions?.afterUploadDeletAction === "deleteAfterCheck"
        ) {
          const commentQueue = container.resolve("commentQueue");
          commentQueue.add({ aid: aid, uid });
          commentQueue.once(`update:${aid}`, (status, media) => {
            biliMediaAction(
              status,
              {
                comment: "",
                top: false,
                notification: !!appConfig.get("notification")?.task?.mediaStatusCheck?.length,
                removeOriginAfterUploadCheck:
                  extraOptions?.afterUploadDeletAction === "deleteAfterCheck",
                files: getSubmittedFiles(videos, submittedPaths),
                uid: uid,
                aid: aid,
              },
              media,
            );
            extraOptions?.checkCallback && extraOptions?.checkCallback(status);
          });
        }
        // 处理上传后操作
        if (extraOptions?.afterUploadDeletAction === "delete") {
          for (const video of videos) {
            try {
              trashItem(video.path);
            } catch (error) {
              log.error("删除源文件失败", error);
            }
          }
        }
      },
    },
  );

  const config = appConfig.getAll();
  const uploadOptions = config.biliUpload;
  for (const part of videos) {
    const uploader = new WebVideoUploader(part, client.auth, formatMediaOptions(uploadOptions));

    const task = new BiliPartVideoTask(
      uploader,
      {
        name: `上传视频：${part.title}(${path.parse(part.path).base})`,
        pid: pTask.taskId,
        limitTime: extraOptions?.limitedUploadTime ?? [],
        uid: pTask.uid,
      },
      {},
    );

    taskQueue.addTask(task, false);
    pTask.addTask(task);
  }
  taskQueue.addTask(pTask, true);

  return pTask;
}

/**
 * 为稿件任务添加额外的视频任务
 */
export async function addExtraVideoTask(pTaskId: string, filePath: string, partName: string) {
  const pTask = taskQueue.queryTask(pTaskId) as BiliAddVideoTask;
  if (!pTask) {
    throw new Error("任务不存在");
  }
  if (pTask.type !== "bili") {
    throw new Error("不支持的任务类型");
  }
  const config = appConfig.getAll();
  const uploadOptions = config.biliUpload;
  const part = {
    path: filePath,
    title: partName,
  };
  const client = await createClient(pTask.uid);
  const uploader = new WebVideoUploader(part, client.auth, formatMediaOptions(uploadOptions));

  const task = new BiliPartVideoTask(
    uploader,
    {
      name: `上传视频：${part.title}(${path.parse(part.path).base})`,
      pid: pTask.taskId,
      limitTime: [],
      uid: pTask.uid,
    },
    {},
  );

  taskQueue.addTask(task, false);
  pTask.addTask(task);
}

/**
 * 编辑分p名称
 */
async function editVideoPartName(taskId: string, partName: string) {
  const task = taskQueue.queryTask(taskId) as BiliPartVideoTask;
  if (!task) {
    throw new Error("任务不存在");
  }
  if (task.type !== "biliUpload") {
    throw new Error("不支持的任务类型");
  }
  if (!task.command) {
    throw new Error("任务已结束");
  }
  task.command.title = partName;
  task.extra = { ...task.extra, title: partName };
  task.name = `上传视频：${partName}(${path.parse(task.command.filePath).base})`;
}

/**
 * 查询视频状态
 */
async function queryVideoStatus(taskId: string) {
  const task = taskQueue.queryTask(taskId) as BiliAddVideoTask;
  if (!task) {
    throw new Error("任务不存在");
  }
  if (task.type !== "bili") {
    throw new Error("不支持的任务类型");
  }
  const client = await createClient(task.uid);
  const res = await client.platform.getArchive({ aid: Number(task.output) });
  return {
    state: res.archive.state,
    state_desc: res.archive.state_desc,
  };
}

async function getSessionId(
  aid: number,
  uid: number,
): Promise<{
  /** 合集id */
  id: number;
  title: string;
  desc: string;
  cover: string;
  isEnd: number;
  mid: number;
  isAct: number;
  is_pay: number;
  state: number;
  partState: number;
  signState: number;
  rejectReason: string;
  ctime: number;
  mtime: number;
  no_section: number;
  forbid: number;
  protocol_id: string;
  ep_num: number;
  season_price: number;
  is_opened: number;
}> {
  const client = await createClient(uid);
  return client.platform.getSessionId(aid);
}

/**
 * 获取创作中心的稿件详情
 */
async function getPlatformArchiveDetail(aid: number, uid: number) {
  const client = await createClient(uid);
  return client.platform.getArchive({ aid });
}

// 验证配置
export const validateBiliupConfig = (config: BiliupConfig): [boolean, string | null] => {
  let msg: string | null = null;
  if (!config.title) {
    msg = "标题不能为空";
  }
  if (config.copyright === 2) {
    if (config.source) {
      if (config.source.length > 200) {
        msg = "转载来源不能超过200个字符";
      }
    }
    if (config.topic_name) {
      msg = "转载类型稿件不支持活动参加哦~";
    }
  } else if (config.copyright === 3) {
    if (!config.creationStatement) {
      msg = "必须选择一个创作声明";
    }
  }
  if (config.tag.length === 0) {
    msg = "标签至少存在一个";
  }
  if (config.tag.length > 10) {
    msg = "标签不能超过10个";
  }

  if (msg) {
    return [false, msg];
  }
  return [true, null];
};

function getPassKey() {
  if (process.env.BILILIVE_TOOLS_BILIKEY) {
    return process.env.BILILIVE_TOOLS_BILIKEY;
  }
  return "7d628cb145deba521d5b0195924c466cae6559289cf5a335624ad8e6d7ef0085";
}

// 迁移B站登录信息
export const migrateBiliUser = async () => {
  const users = appConfig.getAll()?.biliUser || {};
  for (const key in users) {
    const user = users[key];
    await writeUser(user);
  }
  if (Object.keys(users).length > 0) {
    appConfig.set("biliUser", {});
  }
};

// 删除bili登录的cookie
export const deleteUser = async (uid: number) => {
  const users = appConfig.getAll().bilibiliUser || {};
  delete users[uid];
  appConfig.set("bilibiliUser", users);
  return true;
};

// 写入用户数据
export const writeUser = async (data: BiliUser) => {
  const users = appConfig.getAll().bilibiliUser || {};
  const passKey = getPassKey();
  users[data.mid] = encrypt(JSON.stringify(data), passKey);
  appConfig.set("bilibiliUser", users);
};

// 解码用户数据并增加expires参数
const decodeUser = (data: string) => {
  const passKey = getPassKey();
  const user = JSON.parse(decrypt(data, passKey));
  let expires = 0;
  try {
    expires = JSON.parse(user.rawAuth ?? "{}")?.cookie_info?.cookies?.find(
      (item) => item.name === "SESSDATA",
    )?.expires;
  } catch (e) {
    console.log("解析用户expires失败", e);
  }

  return {
    ...user,
    expires: user.platform === "Web" ? user.expires || 0 : expires * 1000,
  };
};

// 读取用户数据
export const readUser = (mid: number): BiliUser | undefined => {
  const users = appConfig.getAll().bilibiliUser || {};
  return users[mid] ? decodeUser(users[mid]) : undefined;
};

// 读取用户列表
export const readUserList = (): BiliUser[] => {
  const users = appConfig.getAll().bilibiliUser || {};
  return Object.values(users).map((item: string) => decodeUser(item));
};

const updateUserInfo = async (uid: number) => {
  const user = readUser(uid);
  if (!user) throw new Error("用户不存在");
  const userInfo = await biliApi.getMyInfo(uid);
  user.name = userInfo.profile.name;
  user.avatar = userInfo.profile.face;
  await writeUser(user);
};

// 添加用户
export const addUser = async (data: any) => {
  const cookieObj = {};
  (data?.cookie_info?.cookies || []).map((item: any) => (cookieObj[item.name] = item.value));

  const user: BiliUser = {
    mid: data.mid,
    rawAuth: JSON.stringify(data),
    cookie: cookieObj as any,
    expires: data.expires_in,
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    platform: "TV",
  };

  await writeUser(user);
  await updateUserInfo(user.mid);
};

export const addWebUser = async (user: BiliUser) => {
  const client = new Client();
  await client.setAuth(user.cookie, user.mid);
  const info = await client.user.getMyInfo();
  await writeUser({ ...user, name: info.profile.name, avatar: info.profile.face });
};

/** 用手动导入的 Cookie 更新指定账号，验证成功前不修改原授权。 */
export const importUserCookie = async (uid: number, value: string) => {
  if (!readUser(uid)) throw new Error("用户不存在");
  const cookie = parseBiliCookie(value);
  if (Number(cookie.DedeUserID) !== uid) throw new Error("Cookie 所属账号与当前账号不一致");
  const client = new Client();
  await client.setAuth(cookie, uid);
  let info: Awaited<ReturnType<typeof client.user.getMyInfo>>;
  try {
    info = await client.user.getMyInfo();
  } catch {
    // 不向日志或前端传递包含 Cookie 的原始请求错误。
    throw new Error("Cookie 校验失败，请确认 Cookie 有效或稍后重试");
  }
  if (Number(info?.profile?.mid) !== uid) {
    throw new Error("Cookie 实际登录账号与当前账号不一致");
  }
  if (!readUser(uid)) throw new Error("用户不存在");
  await writeUser({
    mid: uid,
    name: info.profile.name,
    avatar: info.profile.face,
    cookie,
    expires: 0,
    rawAuth: "{}",
    platform: "Web",
  });
};

/**
 * 更新 TV 授权
 */
const updateTvAuth = async (uid: number) => {
  const user = readUser(uid);
  if (!user) throw new Error("用户不存在");
  if (!user.accessToken || !user.refreshToken) {
    throw new Error("TV 登录账号缺少 token，请重新扫码更新授权");
  }
  const client = new TvQrcodeLogin();
  let data: any = await client.refresh(user.accessToken, user.refreshToken);

  data = {
    ...data,
    ...data?.token_info,
  };
  const cookieObj = {};
  (data?.cookie_info?.cookies || []).map((item: any) => (cookieObj[item.name] = item.value));

  const newUser: BiliUser = {
    ...user,
    rawAuth: JSON.stringify(data),
    cookie: cookieObj as any,
    expires: data.expires_in,
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    platform: "TV",
  };
  await writeUser(newUser);
};

const toWebCredential = (user: BiliUser): WebCredential => ({
  SESSDATA: user.cookie.SESSDATA,
  bili_jct: user.cookie.bili_jct,
  DedeUserID: user.cookie.DedeUserID,
  refresh_token: user.refreshToken!,
  buvid3: user.cookie.buvid3,
  buvid4: user.cookie.buvid4,
});

/**
 * 更新 Web 授权，刷新后旧的 refresh_token 会失效
 */
const updateWebAuth = async (uid: number) => {
  const user = readUser(uid);
  if (!user) throw new Error("用户不存在");
  if (!user.refreshToken) {
    throw new Error("Web 登录账号缺少 refresh_token，请重新扫码更新授权");
  }
  const client = new WebQrcodeLogin();
  const data = await client.refresh(toWebCredential(user));
  if (!data.SESSDATA || !data.bili_jct || !data.DedeUserID) {
    throw new Error("更新授权未返回完整 Cookie，请重新扫码");
  }
  if (Number(data.DedeUserID) !== uid) {
    throw new Error("更新授权返回的账号与当前账号不一致");
  }

  const { expires, refresh_token, ...cookie } = data;
  const expiresInSeconds = Number(expires);
  await writeUser({
    ...user,
    rawAuth: JSON.stringify(data),
    cookie: cookie as BiliUser["cookie"],
    expires:
      Number.isFinite(expiresInSeconds) && expiresInSeconds > 0 ? expiresInSeconds * 1000 : 0,
    refreshToken: refresh_token,
    platform: "Web",
  });

  // 授权已变更，旧的 bili_ticket 缓存不再可用
  try {
    statisticsService.delete(`bili_ticket_${uid}`);
  } catch (error) {
    log.warn("删除 bili_ticket 缓存失败", error);
  }
};

/**
 * 检查 Web 授权是否需要刷新，需要时刷新
 */
const checkWebAuth = async (user: BiliUser) => {
  // const client = new WebQrcodeLogin();
  // if (!(await client.checkRefresh(toWebCredential(user)))) return;
  await updateWebAuth(user.mid);
};

/**
 * 更新授权，Web 与 TV 账号使用各自的刷新接口
 */
const updateAuth = async (uid: number) => {
  const user = readUser(uid);
  if (!user) throw new Error("用户不存在");
  return user.platform === "Web" ? updateWebAuth(uid) : updateTvAuth(uid);
};

// 获取cookie
export const getCookie = (uid: number) => {
  const user = readUser(uid);
  if (!user) throw new Error("用户不存在");
  return user.cookie;
};

// 检查b站账号有效期
export const checkBiliAccountLoop = () => {
  const canAutoCheck = appConfig.get("biliUpload")?.accountAutoCheck ?? false;
  let interval = 24 * 60 * 60 * 1000;
  try {
    if (!canAutoCheck) return;
    const userList = readUserList();
    // 账号有效期小于10天时更新授权
    userList.forEach((user) => {
      const isWeb = user.platform === "Web";
      if (!user.refreshToken || (!isWeb && !user.accessToken)) return;
      if (!user.expires || user.expires - Date.now() >= 10 * 24 * 60 * 60 * 1000) return;

      const tasks = taskQueue.list();
      const runningBiliTask = tasks
        .filter((item) => ["bili", "biliUpload"].includes(item.type))
        .filter((item) => item.status === "running");
      if (runningBiliTask.length) {
        log.warn("正在上传视频，无法更新授权，请稍后再试");
        interval = 60 * 60 * 1000; // 1小时后再检查
        return;
      }
      const update = isWeb ? checkWebAuth(user) : updateTvAuth(user.mid);
      void update.catch(() => log.warn(`B站账号 ${user.mid} 更新授权失败`));
    });
  } catch (e) {
    console.log("检查授权失败", e);
  } finally {
    // 24小时检查一次
    setTimeout(checkBiliAccountLoop, interval);
  }
};

export async function getBuvidConf(): Promise<{
  code: number;
  message: string;
  data: {
    b_3: string;
    b_4: string;
  };
}> {
  const res = await axios.get("https://api.bilibili.com/x/frontend/finger/spi", {
    headers: {
      user_agent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:107.0) Gecko/20100101 Firefox/107.0",
      Referer: "https://www.bilibili.com/",
    },
  });
  return res.data;
}

/**
 * 获取预约列表
 */
async function getReserveList(uid: number) {
  const cookie = getCookie(uid);
  const cookieStr = Object.entries(cookie)
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
  const res = await axios.get("https://member.bilibili.com/x/vupre/web/archive/pre", {
    headers: {
      Cookie: cookieStr,
      Referer: "https://member.bilibili.com/platform/upload/video/frame",
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    },
  });
  return res.data;
}

// 搜索联合投稿UP主
export async function searchStaffUser(uid: number, kw: string) {
  try {
    const cookie = getCookie(uid);
    const cookieStr = Object.entries(cookie)
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
    const res = await axios.get("https://member.bilibili.com/x/web/staff/user/search", {
      params: { kw, t: Date.now() },
      headers: {
        Cookie: cookieStr,
        Referer: "https://member.bilibili.com/platform/upload/video/frame",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
    });
    return res.data;
  } catch (e: any) {
    log.error("搜索联合投稿UP主失败", e?.message);
    return { data: { users: [] } };
  }
}

// 获取联合投稿剩余次数
export async function getStaffRemaining(uid: number) {
  try {
    const cookie = getCookie(uid);
    const cookieStr = Object.entries(cookie)
      .map(([k, v]) => `${k}=${v}`)
      .join("; ");
    const res = await axios.get("https://member.bilibili.com/x/vupre/web/archive/pre", {
      params: { lang: "cn", t: Date.now() },
      headers: {
        Cookie: cookieStr,
        Referer: "https://member.bilibili.com/platform/upload/video/frame",
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      },
    });
    const body = res.data;
    const cntRemaining = body?.data?.myinfo?.staff_qualification?.cnt_remaining;
    const tips = body?.data?.myinfo?.staff_qualification_v2?.tips?.cnt_remaining_tips;
    // 从接口返回数据中提取职位选项
    // 正确字段名: data.common_staff_conf.titles (字符串数组)
    // 备用字段名: data.staff_activity_conf.titles / data.staff_conf.titles (对象数组)
    let staffTitles: any[] = [];
    const commonTitles = body?.data?.common_staff_conf?.titles;
    if (Array.isArray(commonTitles) && commonTitles.length > 0) {
      // common_staff_conf.titles 是字符串数组，直接用
      staffTitles = commonTitles;
    } else {
      // 备用：staff_activity_conf.titles 或 staff_conf.titles 是对象数组，提取 name
      const activityTitles = body?.data?.staff_activity_conf?.titles;
      const confTitles = body?.data?.staff_conf?.titles;
      const titlesArr = Array.isArray(activityTitles)
        ? activityTitles
        : Array.isArray(confTitles)
          ? confTitles
          : [];
      if (titlesArr.length > 0 && typeof titlesArr[0] === "object") {
        staffTitles = titlesArr.map((item: any) => item.name || item.translate_name || item);
      }
    }
    const staffEnabled = body?.data?.myinfo?.staff_qualification_v2?.staff_auth;

    return {
      cnt_remaining: cntRemaining ?? -1,
      tips: typeof tips === "string" ? tips : "",
      staff_titles: staffTitles,
      enabled: Boolean(staffEnabled),
    };
  } catch (e: any) {
    log.error("获取联合投稿剩余次数失败", e?.message);
    return { cnt_remaining: -1, tips: "", staff_titles: [], enabled: false };
  }
}

export const biliApi = {
  resolveShortURL,
  getRoomIdFromURL,
  getArchives,
  checkTag,
  searchTopic,
  login,
  getUserInfo,
  getMyInfo,
  addMedia,
  editMedia,
  getSeasonList,
  getReserveList,
  searchStaffUser,
  getStaffRemaining,
  getArchiveDetail,
  getSeriesInfo,
  getSeriesVideos,
  getSeasons,
  download,
  getSessionId,
  getPlatformArchiveDetail,
  validateBiliupConfig,
  deleteUser,
  updateUserInfo,
  readUserList,
  migrateBiliUser,
  addUser,
  addWebUser,
  importUserCookie,
  updateAuth,
  updateWebAuth,
  updateTvAuth,
  getCookie,
  getBuvidConf,
  getRoomInfo,
  getSliceList,
  getSliceStream,
  sliceDownload,
  addExtraVideoTask,
  editVideoPartName,
  queryVideoStatus,
  getPlayUrl,
  getVideoSubtitles,
  readUser,
  writeUser,
};

export default biliApi;
