import path from "node:path";

import fs from "fs-extra";
import axios from "axios";
import { live, video } from "douyu-api";
import filenamify from "filenamify";
import { provider as providerForDouYu } from "@bililive-tools/douyu-recorder";

import { videoSubService, videoSubDataService } from "../db/index.js";
import { appConfig } from "../config.js";
import logger from "../utils/log.js";
import biliApi from "../task/bili.js";
import douyu from "./douyu.js";
import huya from "./huya.js";
import { sleep } from "../utils/index.js";

import type { VideoSubItem } from "../db/model/videoSub.js";

type ItemScanState = {
  running: boolean;
  lastScanTime: number;
  lastResult: "success" | "error" | null;
  lastError: string | null;
};

const itemScanStates = new Map<number, ItemScanState>();
const itemRuns = new Map<number, Promise<void>>();
let globalScanPromise: Promise<void> | null = null;
let lastGlobalScanTime = 0;
let nextScanTime = 0;

export function getStatus() {
  const items = videoSubService.list();
  return {
    running: globalScanPromise !== null,
    lastScanTime: lastGlobalScanTime,
    nextScanTime,
    intervalMinutes: Math.max(1, appConfig?.data?.video?.subCheckInterval ?? 60),
    totalCount: items.length,
    activeCount: items.filter((item) => item.enable).length,
    items: items.map((item) => {
      const state = itemScanStates.get(item.id);
      const summary = videoSubDataService.getSummary({
        platform: item.platform,
        subId: item.subId,
      });
      return {
        id: item.id,
        running: state?.running ?? false,
        lastScanTime: state?.lastScanTime ?? item.lastRunTime,
        lastResult: state?.lastResult ?? (item.lastRunTime ? "success" : null),
        lastError: state?.lastError ?? null,
        ...summary,
      };
    }),
  };
}

/**
 * 保存订阅
 */
export function add(data: Parameters<typeof videoSubService.add>[0]) {
  const item = videoSubService.query({
    platform: data.platform,
    subId: data.subId,
  });
  if (item) throw new Error("已存在相同订阅");

  const id = Number(videoSubService.add(data));
  void check(id).catch((error) => logger.error(`初始化订阅${data.name}失败`, error));
  return id;
}

/**
 * 删除订阅
 */
export function remove(id: number) {
  return videoSubService.delete(id);
}

/**
 * 更新订阅
 */
export function update(data: Parameters<typeof videoSubService.update>[0]) {
  return videoSubService.update(data);
}

/**
 * 解析url，查看是否支持
 * @param url
 */
export async function parse(url: string): Promise<Parameters<typeof videoSubService.add>[0]> {
  url = url.trim().replace(/^https\\:/i, "https:");
  if (/^https?:\/\/space\.bilibili\.com\//i.test(url)) {
    const link = new URL(url);
    const match = link.pathname.match(/^\/([1-9]\d*)\/lists\/([1-9]\d*)\/?$/);
    const type = link.searchParams.get("type");
    if (!match || (type !== "series" && type !== "season")) {
      throw new Error("请输入 B 站系列或合集链接");
    }
    const [, mid, subId] = match;
    const { meta } =
      type === "season"
        ? await getBiliSeason(mid, subId)
        : await biliApi.getSeriesInfo(Number(subId));
    if (
      String(meta?.mid) !== mid ||
      String("season_id" in meta ? meta.season_id : meta.series_id) !== subId
    ) {
      throw new Error("B 站系列或合集与 UP 主不匹配，请检查链接");
    }
    return {
      name: await getBiliSubscriptionName(meta.name, mid),
      platform: type === "season" ? "bilibili_season" : "bilibili_series",
      subId,
      roomId: mid,
      enable: true,
      options: { danma: false, sendWebhook: false, quality: "highest" },
    };
  }

  const douyuMathReg = /https?:\/\/(?:.*?\.)?douyu.com\//;
  const huyaMathReg = /https?:\/\/(?:.*?\.)?huya.com\//;
  if (douyuMathReg.test(url)) {
    const res = await providerForDouYu.resolveChannelInfoFromURL(url);
    if (!res) {
      throw new Error("解析失败，请检查链接");
    }
    const room_id = res.id;
    const roomInfo = await live.getRoomInfo(Number(room_id));
    return {
      name: roomInfo.room.nickname,
      subId: roomInfo.room.up_id,
      platform: "douyu",
      enable: true,
      roomId: room_id,
      options: {
        danma: true,
        sendWebhook: false,
        quality: "highest",
      },
    };
  } else if (huyaMathReg.test(url)) {
    const res = await axios.get<string>(url);
    const html = res.data;
    const match = html.match(/var hyPlayerConfig = ({[^]+?};)/);
    const hyPlayerConfigString = match?.[1];
    if (!hyPlayerConfigString) {
      throw new Error(`解析失败，请检查链接: ${url}`);
    }

    const hyPlayerConfig = new Function(`return ${hyPlayerConfigString}`)();
    const gameLiveInfo = hyPlayerConfig?.stream?.data?.[0]?.gameLiveInfo;
    if (!gameLiveInfo) {
      throw new Error(`解析失败，请检查链接: ${url}`);
    }
    return {
      name: gameLiveInfo.nick,
      subId: gameLiveInfo.uid,
      platform: "huya",
      enable: true,
      roomId: String(gameLiveInfo.profileRoom),
      options: {
        danma: false,
        sendWebhook: false,
        quality: "highest",
      },
    };
  } else {
    throw new Error("不支持的平台");
  }
}

async function downloadDouyuVideo(videoId: string, item: VideoSubItem) {
  const videoData = await video.parseVideo(`https://v.douyu.com/show/${videoId}`);
  const rawName = videoData.ROOM.name;
  const name = filenamify(rawName, { replacement: "_" });
  let output = path.join(appConfig.data.video.subSavePath, `${name}.mp4`);

  const task = await douyu.download(output, videoData.decodeData, {
    danmu: item.options.danma ? "xml" : "none",
    override: false,
    resoltion: item.options.quality,
    vid: videoData.ROOM.vid,
    danmuMeta: {
      platform: "douyu",
      user_name: videoData.ROOM.author_name,
      room_id: videoData.DATA.content.room_id,
      room_title: videoData.DATA.content.title,
      live_start_time: new Date(videoData?.DATA?.liveShow?.starttime * 1000).toISOString(),
      video_start_time: new Date(videoData?.DATA?.content?.start_time * 1000).toISOString(),
    },
  });
  return new Promise((resolve, reject) => {
    task.on("task-end", async () => {
      if (item.options.sendWebhook) {
        // 发送webhook
        const webhookUrl = `http://127.0.0.1:${appConfig.data.port}/webhook/custom`;
        await axios.post(webhookUrl, {
          event: "FileOpening",
          filePath: output,
          roomId: videoData.DATA.content.room_id,
          time: new Date(videoData.DATA.content.start_time * 1000).toISOString(),
          title: rawName,
          username: videoData.ROOM.author_name,
          platform: "douyu",
          software: "biliLive-tools",
        });
        await sleep(4000);
        await axios.post(webhookUrl, {
          event: "FileClosed",
          filePath: output,
          roomId: videoData.DATA.content.room_id,
          time: new Date(
            (videoData.DATA.content.start_time +
              Math.floor(videoData.DATA.content.video_duration)) *
              1000,
          ).toISOString(),
          title: rawName,
          username: videoData.ROOM.author_name,
          platform: "douyu",
          software: "biliLive-tools",
        });
      }
      resolve(output);
    });
    task.on("task-error", (err) => {
      logger.error("下载失败", err);
      reject(err);
    });
  });
}

async function downloadHuyaVideo(videoId: string, item: VideoSubItem) {
  // 解析视频信息
  const videoData = await huya.parseVideo(videoId);
  const rawName = videoData.moment.title;
  const name = filenamify(rawName, { replacement: "_" });
  const output = path.join(appConfig.data.video.subSavePath, `${name}.mp4`);

  // 获取最高(或指定)清晰度的视频链接
  const definitions = videoData.moment.videoInfo.definitions;
  let videoUrl = "";

  if (item.options.quality === "highest") {
    // 获取最高清晰度
    videoUrl = definitions[0].m3u8;
  } else {
    // 查找指定清晰度
    const targetDef = definitions.find((def) => def.definition === item.options.quality);
    videoUrl = targetDef ? targetDef.m3u8 : definitions[0].m3u8;
  }
  if (!videoUrl) {
    throw new Error("无法找到对应的流");
  }

  // 下载视频
  const task = await huya.download(output, videoUrl, {
    override: false,
  });

  await new Promise<void>((resolve, reject) => {
    task.on("task-end", () => resolve());
    task.on("task-error", reject);
    task.on("task-cancel", () => reject(new Error("任务取消")));
  });
  await sendDownloadWebhook(item, output, rawName, item.name);
}

async function sendDownloadWebhook(
  item: VideoSubItem,
  filePath: string,
  title: string,
  username: string,
) {
  if (!item.options.sendWebhook) return;
  const url = `http://127.0.0.1:${appConfig.data.port}/webhook/custom`;
  const data = {
    filePath,
    roomId: item.roomId,
    title,
    username,
    platform: item.platform,
    software: "biliLive-tools",
  };
  await axios.post(url, { ...data, event: "FileOpening", time: new Date().toISOString() });
  await sleep(4000);
  await axios.post(url, { ...data, event: "FileClosed", time: new Date().toISOString() });
}

async function getBiliSubscriptionName(name: string, mid: string) {
  const user = await biliApi.getUserInfo(Number(mid)).catch((error) => {
    logger.warn(`获取 B 站 UP 主 ${mid} 的昵称失败`, error);
  });
  return `${name}（${user?.name?.trim() || `UID ${mid}`}）`;
}

function getBiliSeason(mid: string, seasonId: string) {
  return biliApi.getSeasons({
    mid: Number(mid),
    season_id: Number(seasonId),
    sort_reverse: true,
    page_num: 1,
    page_size: 30,
  });
}

async function getBiliVideoIds(item: VideoSubItem) {
  const { archives, page } =
    item.platform === "bilibili_season"
      ? await getBiliSeason(item.roomId, item.subId)
      : await biliApi.getSeriesVideos({
          mid: Number(item.roomId),
          series_id: Number(item.subId),
          only_normal: true,
          sort: "desc",
          pn: 1,
          ps: 30,
        });
  if (page?.total === 0) return [];
  if (!archives?.length) throw new Error("B 站投稿列表不完整，请稍后重试");
  const ids = new Set<string>();
  for (const archive of archives) {
    if (!archive.bvid) throw new Error("B 站投稿缺少 BV 号");
    ids.add(archive.bvid);
  }
  // 从旧到新处理，最近记录的链接指向最新投稿。
  return [...ids].reverse();
}

function selectSubtitleLang(languages: string[], preference?: string) {
  if (!preference) return;
  if (preference !== "auto") return languages.find((lang) => lang === preference);
  return (
    languages.find((lang) => /^zh(?:-|$)/i.test(lang)) ??
    languages.find((lang) => /^ai-zh(?:-|$)/i.test(lang)) ??
    languages[0]
  );
}

async function downloadBiliVideo(bvid: string, item: VideoSubItem) {
  const { View: view } = await biliApi.getArchiveDetail(bvid);
  if (!view.pages?.length) throw new Error(`未找到分 P：${bvid}`);
  const name = filenamify(view.title, { replacement: "_", maxLength: 120 });
  const pending: { cid: number; output: string }[] = [];
  for (const [index, part] of view.pages.entries()) {
    const suffix = view.pages.length > 1 ? `-P${index + 1}` : "";
    const output = path.join(appConfig.data.video.subSavePath, `${name} [${bvid}]${suffix}.mp4`);
    if (!(await fs.pathExists(output))) pending.push({ cid: part.cid, output });
  }
  if (!pending.length) return;

  const preference = item.options.subtitleLang;
  const subtitles = preference
    ? await biliApi
        .getVideoSubtitles(
          bvid,
          pending.map((part) => part.cid),
        )
        .catch((error) => {
          logger.warn(`获取 B 站字幕列表失败：${bvid}`, error);
        })
    : undefined;
  for (const { cid, output } of pending) {
    const languages = subtitles?.get(cid)?.map((track) => track.value) ?? [];
    await biliApi.download({
      bvid,
      cid,
      output,
      override: false,
      danmu: item.options.danma ? "xml" : "none",
      subtitleLang: selectSubtitleLang(languages, preference),
      qn: item.options.quality === "highest" ? undefined : Number(item.options.quality),
      waitForCompletion: true,
    });
    await sendDownloadWebhook(item, output, view.title, view.owner?.name || item.name);
  }
}

async function getReplayIds(item: VideoSubItem) {
  if (item.platform === "bilibili_series" || item.platform === "bilibili_season") {
    return getBiliVideoIds(item);
  }
  if (item.platform === "huya") {
    const replayList = await huya.parseReplayList(item.subId);
    return replayList.slice(0, 1).map((video) => String(video.vid));
  }
  if (item.platform !== "douyu") throw new Error("不支持的平台");

  const replayList = await video.getReplayList({
    up_id: item.subId,
    page: 1,
    limit: 1,
  });
  const videoIds = new Set<string>();
  for (const replay of replayList.list) {
    for (const { hash_id } of replay.video_list) {
      const videos = await video.getVideos(hash_id, item.subId);
      for (const segment of videos.list) videoIds.add(segment.hash_id);
    }
  }
  return [...videoIds];
}

async function runTask(item: VideoSubItem) {
  // 首次成功检查只记录基线。即使列表为空也更新时间，失败则留待下次重试。
  const baseline = item.lastRunTime === 0;
  const videoIds = await getReplayIds(item);
  const { platform, subId } = item;
  const recorded = new Set(videoSubDataService.list({ platform, subId }).map((row) => row.videoId));
  const newIds = videoIds.filter((id) => !recorded.has(id));
  if (baseline) {
    videoSubDataService.addBaseline({ platform, subId }, newIds);
  } else if (platform === "bilibili_series" || platform === "bilibili_season") {
    // 单条投稿失败不阻塞后续投稿。下次检查会跳过已保存的分 P。
    const errors: string[] = [];
    for (const videoId of newIds) {
      try {
        await downloadBiliVideo(videoId, item);
        videoSubDataService.add({ subId, platform, videoId, completed: 1, retry: 0 });
      } catch (error) {
        errors.push(`${videoId} ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (errors.length) throw new Error(errors.join("\n"));
  } else {
    const download = platform === "douyu" ? downloadDouyuVideo : downloadHuyaVideo;
    for (const videoId of newIds) {
      videoSubDataService.add({ subId, platform, videoId, completed: 1, retry: 0 });
      await download(videoId, item);
    }
  }

  // 更新订阅时间
  videoSubService.updateLastRunTime({
    id: item.id,
    lastRunTime: new Date().getTime(),
  });
}

export async function check(id: number) {
  const item = videoSubService.query({ id });
  if (!item) {
    throw new Error("不存在的订阅");
  }
  if (item.lastRunTime && !appConfig?.data?.video?.subSavePath) {
    throw new Error("请先设置下载路径");
  }
  await runItem(item);
}

function runItem(item: VideoSubItem) {
  const existingRun = itemRuns.get(item.id);
  if (existingRun) return existingRun;

  const state: ItemScanState = itemScanStates.get(item.id) ?? {
    running: false,
    lastScanTime: item.lastRunTime,
    lastResult: item.lastRunTime ? "success" : null,
    lastError: null,
  };
  state.running = true;
  itemScanStates.set(item.id, state);
  const run = Promise.resolve().then(async () => {
    try {
      await runTask(item);
      state.lastResult = "success";
      state.lastError = null;
    } catch (error) {
      state.lastResult = "error";
      state.lastError = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      state.running = false;
      state.lastScanTime = Date.now();
      itemRuns.delete(item.id);
    }
  });
  itemRuns.set(item.id, run);
  return run;
}

function getScanItems() {
  const items = videoSubService.list().filter((item) => item.enable);
  if (!items.length || appConfig?.data?.video?.subSavePath) return items;

  // 未设置下载目录时，仍可为首次检查失败的订阅补建基线。
  const pending = items.filter((item) => item.lastRunTime === 0);
  if (!pending.length) throw new Error("请先设置下载路径");
  return pending;
}

function runCheckAll(items: VideoSubItem[]) {
  globalScanPromise = Promise.resolve().then(async () => {
    try {
      if (items.some((item) => item.lastRunTime)) {
        await fs.ensureDir(appConfig.data.video.subSavePath);
      }

      for (const item of items) {
        try {
          await check(item.id);
        } catch (error) {
          logger.error(`订阅${item.name}失败`, error);
        }
      }
    } finally {
      lastGlobalScanTime = Date.now();
      globalScanPromise = null;
    }
  });
  return globalScanPromise;
}

export async function checkAll() {
  return globalScanPromise ?? runCheckAll(getScanItems());
}

export function startCheckAll() {
  if (globalScanPromise) return false;
  void runCheckAll(getScanItems()).catch((error) => logger.error("手动检查订阅失败", error));
  return true;
}

export async function createInterval() {
  try {
    await checkAll();
  } catch (error) {
    logger.error("检查订阅失败", error);
  } finally {
    const interval = Math.max(1, appConfig?.data?.video?.subCheckInterval ?? 60);
    nextScanTime = Date.now() + interval * 60 * 1000;
    setTimeout(
      () => {
        nextScanTime = 0;
        void createInterval();
      },
      interval * 60 * 1000,
    );
  }
}

export default {
  list: () => videoSubService.list(),
  add,
  remove,
  update,
  parse,
  check,
  checkAll,
  startCheckAll,
  getStatus,
  createInterval,
};
