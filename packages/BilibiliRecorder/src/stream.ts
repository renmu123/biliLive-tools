import { Recorder, utils } from "@bililive-tools/manager";
import {
  CodecInfo,
  FormatInfo,
  getRoomInit,
  getRoomPlayInfo,
  ProtocolInfo,
  SourceProfile,
  StreamProfile,
  getAnchorInRoom,
  getInfoByUser,
  getPayPlayInfo,
  getChargeRoomPlayInfo,
  getWbiKeys,
} from "./bilibili_api.js";
import { getRoomBaseInfoList } from "./room-status.js";
import { assert } from "./utils.js";

import type { RecorderCreateOpts } from "@bililive-tools/manager";
import type { PayPlayInfo } from "./bilibili_api.js";

const BiliQualities = [30000, 20000, 25000, 15000, 10000, 400, 250, 150, 80] as const;

/**
 * 充电专属(PayLive)信号判定：payPlay/getInfo 三字段并集。
 * 生效的充电场次会出现非零 live_id / goods_id 或非空 live_validate_resp；
 * 未开播、未开通的房间各字段全为 0/null。请求异常时调用方传 null → 无信号。
 */
export function hasChargeSignal(payPlay: PayPlayInfo | null | undefined): boolean {
  if (!payPlay) return false;
  return (
    Number(payPlay.live_id ?? 0) !== 0 ||
    Number(payPlay.goods_id ?? 0) !== 0 ||
    payPlay.live_validate_resp != null
  );
}

// WBI 密钥缓存：nav 密钥轮换频率低，charge 探测/录制复用，TTL 1h
type WbiKeys = Awaited<ReturnType<typeof getWbiKeys>>;
let wbiKeysCache: { keys: WbiKeys; fetchedAt: number } | null = null;
const WBI_KEYS_TTL_MS = 3600_000;

async function getWbiKeysCached(cookie?: string): Promise<WbiKeys> {
  if (wbiKeysCache && Date.now() - wbiKeysCache.fetchedAt < WBI_KEYS_TTL_MS) {
    return wbiKeysCache.keys;
  }
  const keys = await getWbiKeys({ cookie });
  wbiKeysCache = { keys, fetchedAt: Date.now() };
  return keys;
}

/**
 * SSRF 校验与 CDN URL 构造：实现移至 safe-url.ts（供 bilibili_api.ts 共用，避免循环依赖），
 * 此处按原 API 面再导出保持兼容。
 */
export { assertStreamUrlSafe, buildCdnStreamUrl } from "./safe-url.js";

// 本模块内部也需构造 CDN URL（getStrictStream/getStream）
import { buildCdnStreamUrl } from "./safe-url.js";

export async function getStrictStream(
  roomId: number,
  options: {
    qn: number;
    cookie?: string;
    protocol_name: string;
    format_name: string;
    codec_name: string;
  },
) {
  const res = await getRoomPlayInfo(roomId, options);
  const streamInfo = res.playurl_info.playurl.stream
    .find(({ protocol_name }) => protocol_name === options.protocol_name)
    ?.format.find(({ format_name }) => format_name === options.format_name)
    ?.codec.find(({ codec_name }) => codec_name === options.codec_name);

  assert(streamInfo, "没有找到支持的流");

  const expectSource = streamInfo.url_info[0];
  const url = buildCdnStreamUrl(expectSource.host, streamInfo.base_url, expectSource.extra);
  return url;
}

export async function getLiveStatus(channelId: string): Promise<{
  living: boolean;
  liveId: string;
  owner: string;
  title: string;
}> {
  // 批量接口(带退避与 room_init 降级)保证单点接口异常不中断开播检测
  const list = await getRoomBaseInfoList([Number(channelId)]);
  const data = list[Number(channelId)];
  const startTime = new Date((data?.live_time ?? 0) * 1000);
  return {
    // living 仅反映主播是否在播(live_status===1)；加密/付费/权限等"房间特殊状态"
    // 不并入 living，由 getInfo 的 liveType/canRecord 单独判定。
    living: data?.live_status === 1,
    liveId: utils.md5(`${channelId}-${startTime.getTime()}`),
    owner: data?.uname ?? "",
    title: data?.title ?? "",
  };
}

/**
 * 直播类型(B站专属)：
 * - normal:    普通直播，可正常录制
 * - paid:      付费直播，流为 DRM(SAMPLE-AES + Widevine/FairPlay/com.bilidrm)加密，无法录制
 * - charge:    充电专属直播(PayLive)：需开通充电观看。账号已开通且能取到流时可录；
 *              未开通时 canRecord=false，走 charge-skipped 并给出开通引导
 * - guard:     大航海/权限专属直播(舰长/提督/总督等)，无观看权限时拿不到流
 * - password:  密码加密直播间，未验证密码拿不到流
 * - banned:    直播间被封禁/拉黑
 * - forbidden: 帐号被主播拉黑(小黑屋)且无流可取；流仍可取时按 normal 正常录制
 *              (信号仅 getInfoByUser 携带)
 */
export type BiliLiveType =
  | "normal"
  | "paid"
  | "charge"
  | "guard"
  | "password"
  | "banned"
  | "hidden"
  | "forbidden";

const LIVE_TYPE_DESC: Record<BiliLiveType, string> = {
  normal: "普通直播",
  paid: "付费直播(DRM 加密)",
  charge: "充电专属直播(需开通)",
  guard: "大航海/舰长专属直播，无观看权限",
  password: "密码加密直播",
  banned: "直播间已被封禁",
  hidden: "直播间已隐藏",
  forbidden: "已被主播拉黑，无观看权限",
};

/**
 * 按 B站 播放器 isDRMRoom 口径判定流是否 DRM 加密：任一 codec 带 drm=true 即是。
 */
function isDRMStream(streams?: ProtocolInfo[]): boolean {
  if (!streams) return false;
  for (const s of streams) {
    for (const f of s.format ?? []) {
      for (const c of f.codec ?? []) {
        if (c.drm === true) return true;
      }
    }
  }
  return false;
}

/**
 * 房间可录性判定所需的原始事实(各接口返回字段的归一化收集)。
 */
export interface RoomFacts {
  living: boolean;
  isLocked: boolean;
  isHidden: boolean;
  encrypted: boolean;
  /** 密码验证状态；缺省按未验证处理(保守方向：宁可误跳过也不误录) */
  pwdVerified: boolean;
  allSpecialTypes: number[];
  /** 流是否含 DRM 加密 codec(见 isDRMStream) */
  streamDRM: boolean;
  hasStream: boolean;
  /** 取流接口异常(网络/瞬时错误) */
  playInfoError?: boolean;
}

/**
 * 房间可录性判定(纯函数，对齐 B站 web 前端口径)。
 * 不变式：canRecord=true ⇔ liveType==="normal" 且 living。
 * 优先级：!living > 封禁 > 隐藏 > 密码门(encrypted && !pwd_verified) >
 *   取流异常放行 > DRM付费(203 或 codec.drm) > 无流权限受限 > 普通可录。
 * 已验证密码的加密房(pwd_verified)放行，继续按流判定。
 */
export function classifyRoom(f: RoomFacts): { liveType: BiliLiveType; canRecord: boolean } {
  if (!f.living) return { liveType: "normal", canRecord: false };
  if (f.isLocked) return { liveType: "banned", canRecord: false };
  if (f.isHidden) return { liveType: "hidden", canRecord: false };
  if (f.encrypted && !f.pwdVerified) {
    return { liveType: "password", canRecord: false };
  }
  if (f.playInfoError) {
    // 取流异常：不臆断为权限受限，按普通直播放行，交由 getStream 重试兜底
    return { liveType: "normal", canRecord: true };
  }
  if (f.allSpecialTypes.includes(203) || f.streamDRM) {
    return { liveType: "paid", canRecord: false };
  }
  if (!f.hasStream) {
    // 无流且非 DRM/锁定/加密：疑似权限受限(大航海/舰长专属等)。
    // 上层(index.ts)对 guard 有观察期，避免开播初期流未就绪被误跳
    return { liveType: "guard", canRecord: false };
  }
  return { liveType: "normal", canRecord: true };
}

/**
 * 帐号是否被该直播间拉黑(小黑屋)。信号仅 getInfoByUser 携带(room_init/getRoomPlayInfo 均无)，
 * web 端据此拒绝播放。查询失败按未拉黑处理，不影响后续取流探测。
 */
async function isRoomForbidden(roomId: number): Promise<boolean> {
  try {
    const infoByUser = await getInfoByUser(roomId);
    return infoByUser.forbid_live?.is_forbid === true;
  } catch {
    return false;
  }
}

function formatDateTime(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// 头像进程内缓存：getRoomBaseInfo 无 face 字段，头像由 getAnchorInRoom 补全，
// 头像变更频率极低，按房间缓存避免轮询热路径每周期多一次请求
const avatarCache = new Map<number, string>();

/** 测试用：清空头像缓存 */
export function resetAvatarCache() {
  avatarCache.clear();
}

export async function getInfo(
  channelId: string,
  opts: { cookie?: string } = {},
): Promise<{
  living: boolean;
  owner: string;
  title: string;
  roomId: number;
  avatar: string;
  cover: string;
  uid: number;
  liveId: string;
  liveStartTime: Date;
  recordStartTime: Date;
  area: string;
  // 直播类型 + 中文提示
  liveType: BiliLiveType;
  liveTypeDesc: string;
  // 能否录制(= 在播 && 普通直播 && 能拿到非加密流；charge 房 = 带 cookie 取流探测非空流)
  canRecord: boolean;
  // 是否为付费/充电类直播(DRM 或充电专属)。保留向后兼容
  isCharge: boolean;
  // 封禁截止时间戳(秒级，仅 liveType==="banned" 时有意义，0=未指明)
  lockTill: number;
  // 充电专属房的开通/购买跳转链接(未开通时供 UI/通知引导)
  chargeLink?: string;
}> {
  const roomInit = await getRoomInit(Number(channelId));
  // 判断 1：是否在直播。仅看 live_status，不混入加密/付费等房间特殊状态。
  const living = roomInit.live_status === 1;
  const recordStartTime = new Date();

  // 基础信息(主播名/标题/封面等)始终获取，供频道预览(离线也要展示)。
  // 走 getRoomBaseInfo 批量接口(原 get_status_info_by_uids 已被 IP 风控)，
  // 字段差异由防腐层适配；批量失败退避后降级 room_init 单查，保证不中断。
  let owner = "";
  let title = "";
  // getRoomBaseInfo 无 face(头像)字段：avatar 由 getAnchorInRoom 补全(info.face)
  let avatar = "";
  let cover = "";
  let area = "";
  let liveStartTime = new Date(0);
  const statusList = await getRoomBaseInfoList([roomInit.room_id]);
  const status = statusList[roomInit.room_id];
  if (status) {
    owner = status.uname;
    title = status.title;
    cover = status.cover_from_user;
    area = status.area_v2_parent_name;
    liveStartTime = new Date(status.live_time * 1000);
  }

  // 头像进程内缓存：头像变更频率极低，按房间缓存，避免轮询热路径每周期多一次请求
  const cachedAvatar = avatarCache.get(roomInit.room_id);
  if (cachedAvatar) {
    avatar = cachedAvatar;
  } else if (!owner || !avatar) {
    // 主播名缺失或头像未缓存时，走房间主播接口一次补全(info 同时含 uname/face)
    try {
      const anchor = await getAnchorInRoom(roomInit.room_id);
      owner = anchor?.info?.uname || owner;
      avatar = anchor?.info?.face || "";
      if (avatar) avatarCache.set(roomInit.room_id, avatar);
    } catch (error) {
      console.warn("获取B站主播信息失败", error);
    }
  }

  // 判断 2 + 3：直播类型与能否录制。仅在播时才探测流(不在播无需多余请求)。
  // 判定细节与优先级见 classifyRoom；类型口径对齐 B站 web 前端(不使用 is_sp/special_type)，
  // 仅把 is_sp/special_type 作为充电(payPlay)探测的触发信号之一。
  let liveType: BiliLiveType = "normal";
  let canRecord = false;
  let chargeLink: string | undefined;
  // 封禁截止(秒级)：room_init 优先，取流成功时回读取流接口的
  let lockTill = roomInit.lock_till || 0;
  if (living) {
    // 封禁/隐藏无需取流即可判定
    if (roomInit.is_locked) {
      liveType = "banned";
    } else if (roomInit.is_hidden) {
      liveType = "hidden";
    } else {
      // 小黑屋(帐号被主播拉黑)：仅作为标签，不拦截录制——实测拉黑帐号仍可取流。
      // 流可取时按普通直播录制；仅当确实无流时才用 forbidden 替代 guard，给出准确原因
      const forbidden = await isRoomForbidden(Number(channelId));
      // 取流探测：加密房也取流，读取 pwd_verified 完整口径(已验证密码的会话放行按流判定)
      const paidByRoomInit = roomInit.is_sp === 1 || roomInit.special_type === 1;
      try {
        const playInfo = await getRoomPlayInfo(Number(channelId), {
          cookie: opts.cookie,
        });
        const allSpecialTypes = playInfo.all_special_types ?? [];
        const streamDRM = isDRMStream(playInfo.playurl_info?.playurl?.stream);
        // 充电(payPlay)探测触发信号：DRM 付费标记(203/codec.drm)或 room_init 付费标记，
        // 普通房不额外请求。探测异常/无信号 → 不臆断为 charge，交回 classifyRoom 口径。
        const payMarked = allSpecialTypes.includes(203) || streamDRM || paidByRoomInit;
        const payPlay = payMarked
          ? await getPayPlayInfo(Number(channelId), {
              cookie: opts.cookie,
            }).catch(() => null)
          : null;
        if (payPlay && hasChargeSignal(payPlay)) {
          // 充电专属房：服务端只向 WBI 签名 + supported_drms 声明的请求下发流
          // (普通探测恒为空)，用专用探测判定能否取流(= 账号已开通且能取到加密流)
          liveType = "charge";
          try {
            const wbiKeys = await getWbiKeysCached(opts.cookie);
            const chargeInfo = await getChargeRoomPlayInfo(Number(channelId), {
              cookie: opts.cookie,
              wbiKeys,
            });
            canRecord = chargeInfo.streamUrls.length > 0;
          } catch {
            // 探测异常(未开通/风控/网络) → 不可录，走开通引导
            canRecord = false;
          }
          chargeLink =
            typeof payPlay.goods_link === "string" && payPlay.goods_link
              ? payPlay.goods_link
              : undefined;
        } else {
          ({ liveType, canRecord } = classifyRoom({
            living,
            isLocked: roomInit.is_locked || !!playInfo.is_locked,
            isHidden: !!roomInit.is_hidden,
            encrypted: !!roomInit.encrypted,
            pwdVerified: playInfo.pwd_verified === true || roomInit.pwd_verified === true,
            allSpecialTypes,
            streamDRM,
            hasStream: (playInfo.playurl_info?.playurl?.stream?.length ?? 0) > 0,
          }));
          lockTill = roomInit.lock_till || playInfo.lock_till || 0;
        }
      } catch {
        ({ liveType, canRecord } = classifyRoom({
          living,
          isLocked: false,
          isHidden: false,
          encrypted: !!roomInit.encrypted,
          // 取流失败无法确认验证状态 → 保守按未验证
          pwdVerified: false,
          allSpecialTypes: [],
          streamDRM: false,
          hasStream: false,
          playInfoError: true,
        }));
      }
      if (forbidden && liveType === "guard") {
        liveType = "forbidden";
      }
    }
  }

  // 封禁文案带解封时间；lock_till 为异常大值(哨兵/永久封禁)时不带时间，回退通用文案
  let liveTypeDesc = LIVE_TYPE_DESC[liveType];
  const nowSec = Math.floor(Date.now() / 1000);
  if (liveType === "banned" && lockTill > nowSec && lockTill <= nowSec + 10 * 365 * 24 * 3600) {
    liveTypeDesc = `封禁中，预计 ${formatDateTime(lockTill * 1000)} 解除`;
  }

  return {
    uid: roomInit.uid,
    living,
    liveType,
    liveTypeDesc,
    canRecord,
    isCharge: liveType === "paid" || liveType === "charge",
    lockTill,
    // 充电专属房的开通/购买跳转链接(未开通时用于 UI/通知引导)
    chargeLink,
    owner,
    title,
    avatar,
    cover,
    roomId: roomInit.room_id,
    liveStartTime,
    liveId: utils.md5(`${roomInit.room_id}-${liveStartTime.getTime()}`),
    recordStartTime,
    area,
  };
}

async function getLiveInfo(
  roomIdOrShortId: number,
  opts: {
    qn: number;
    cookie?: string;
    formatName: RecorderCreateOpts["formatName"];
    codecName: RecorderCreateOpts["codecName"];
    onlyAudio?: boolean;
  },
) {
  const res = await getRoomPlayInfo(roomIdOrShortId, opts);
  assert(res.playurl_info?.playurl, "没有找到流");
  // 区分「房间未返回任何流」与「参数组合命不中」两种失败：
  // 前者通常是权限受限/付费/流尚未就绪，应等待重试而不是引导改参数
  const streamAll = res.playurl_info.playurl.stream ?? [];
  assert(streamAll.length > 0, "直播间暂无可用视频流，稍后自动重试");

  // https://github.com/FFmpeg/FFmpeg/commit/b76053d8bf322b197a9d07bd27bbdad14fd5bc15
  let conditons: {
    protocol_name: ProtocolInfo["protocol_name"];
    format_name: FormatInfo["format_name"];
    codec_name: CodecInfo["codec_name"];
    sort: number;
  }[] = [
    {
      protocol_name: "http_stream",
      format_name: "flv",
      codec_name: "avc",
      sort: 9,
    },
    {
      protocol_name: "http_hls",
      format_name: "fmp4",
      codec_name: "avc",
      sort: 8,
    },
    {
      protocol_name: "http_hls",
      format_name: "ts",
      codec_name: "avc",
      sort: 7,
    },
    {
      protocol_name: "http_stream",
      format_name: "flv",
      codec_name: "hevc",
      sort: 6,
    },
    {
      protocol_name: "http_hls",
      format_name: "fmp4",
      codec_name: "hevc",
      sort: 5,
    },
    {
      protocol_name: "http_hls",
      format_name: "ts",
      codec_name: "hevc",
      sort: 4,
    },
    {
      protocol_name: "http_stream",
      format_name: "flv",
      codec_name: "av1",
      sort: 3,
    },
    {
      protocol_name: "http_hls",
      format_name: "fmp4",
      codec_name: "av1",
      sort: 2,
    },
    {
      protocol_name: "http_hls",
      format_name: "ts",
      codec_name: "av1",
      sort: 1,
    },
  ];

  // 处理formatName
  if (opts.formatName === "flv_only") {
    conditons = conditons.filter((item) => item.format_name === "flv");
  } else if (opts.formatName === "hls_only") {
    conditons = conditons.filter((item) => item.format_name === "ts");
  } else if (opts.formatName === "fmp4_only") {
    conditons = conditons.filter((item) => item.format_name === "fmp4");
  } else if (opts.formatName === "hls") {
    // hls优先,avc比hevc优先
    conditons.forEach((item) => {
      if (item.format_name === "ts") {
        item.sort += 10;
      }
    });
    conditons = conditons.sort((a, b) => b.sort - a.sort);
  } else if (opts.formatName === "fmp4") {
    // fmp4优先,将format_name=fmp4的放在前面,avc比hevc优先
    conditons.forEach((item) => {
      if (item.format_name === "fmp4") {
        item.sort += 10;
      }
    });
    conditons = conditons.sort((a, b) => b.sort - a.sort);
  }

  // 处理codecName
  if (opts.codecName === "avc_only") {
    conditons = conditons.filter((item) => item.codec_name === "avc");
  } else if (opts.codecName === "hevc_only") {
    conditons = conditons.filter((item) => item.codec_name === "hevc");
  } else if (opts.codecName === "hevc") {
    conditons.forEach((item) => {
      if (item.codec_name === "hevc") {
        item.sort += 100;
      }
    });
    conditons = conditons.sort((a, b) => b.sort - a.sort);
  } else if (opts.codecName === "av1") {
    conditons.forEach((item) => {
      if (item.codec_name === "av1") {
        item.sort += 100;
      }
    });
    conditons = conditons.sort((a, b) => b.sort - a.sort);
  } else if (opts.codecName === "av1_only") {
    conditons = conditons.filter((item) => item.codec_name === "av1");
  }

  let streamInfo: CodecInfo | undefined;
  let streamOptions!: {
    protocol_name: "http_stream" | "http_hls";
    format_name: string;
    codec_name: string;
    qn: number;
  };
  // console.log("conditons", JSON.stringify(res.playurl_info.playurl.stream, null, 2));
  for (const condition of conditons) {
    const streamList = res.playurl_info.playurl.stream
      .find(({ protocol_name }) => protocol_name === condition.protocol_name)
      ?.format.find(({ format_name }) => format_name === condition.format_name)
      ?.codec.filter(({ codec_name }) => codec_name === condition.codec_name);

    if (streamList && streamList.length > 1) {
      // 由于直播姬直推hevc时，指定qn，服务端仍会返回其他画质的流，这里需要指定找一下流
      streamInfo = streamList.find((item) => item.current_qn === opts.qn);
    }

    if (!streamInfo) {
      streamInfo = streamList?.[0];
    }

    if (streamInfo) {
      streamOptions = {
        ...condition,
        qn: streamInfo.current_qn,
      };
      break;
    }
  }
  // console.log(
  //   "streamOptions",
  //   streamOptions,
  //   JSON.stringify(res.playurl_info.playurl.stream, null, 2),
  // );
  assert(
    streamInfo,
    `未找到可用的流，请尝试更换画质/协议/编码参数，可用画质: ${res.playurl_info.playurl.g_qn_desc.map((item) => `${item.desc}(${item.qn})`).join(", ")}，可用协议: ${res.playurl_info.playurl.stream.map((item) => item.protocol_name).join(", ")}，选择画质：${opts.qn}，选择协议：${opts.formatName}，选择编码：${opts.codecName}；若使用 HEVC/AV1 编码请确认本机支持解码`,
  );

  const streams: StreamProfile[] = streamInfo.accept_qn.map((qn) => {
    const qnDesc = res.playurl_info.playurl.g_qn_desc.find((item) => item.qn === qn);
    assert(qnDesc, "Unexpected getRoomPlayInfo resp");
    return qnDesc;
  });

  const sources: SourceProfile[] = streamInfo.url_info.map((info, idx) => ({
    ...info,
    name: idx === 0 ? "主线" : `备线 ${idx}`,
  }));

  const currentStreamName = res.playurl_info.playurl.g_qn_desc.find(
    (item) => item.qn === streamInfo.current_qn,
  )?.desc;
  assert(currentStreamName, "Unexpected getRoomPlayInfo resp");

  return {
    ...streamInfo,
    streams,
    sources,
    name: currentStreamName,
    streamOptions,
  };
}

export async function getStream(
  opts: Pick<Recorder, "channelId" | "quality"> & {
    cookie?: string;
    strictQuality?: boolean;
    formatName: RecorderCreateOpts["formatName"];
    codecName: RecorderCreateOpts["codecName"];
    onlyAudio?: boolean;
    customHost?: string;
  },
) {
  const roomId = Number(opts.channelId);
  const qn = BiliQualities.includes(opts.quality as any) ? (opts.quality as number) : 10000;

  let liveInfo = await getLiveInfo(roomId, {
    qn: qn,
    cookie: opts.cookie,
    formatName: opts.formatName,
    codecName: opts.codecName,
    onlyAudio: opts.onlyAudio,
  });
  // console.log(JSON.stringify(liveInfo, null, 2));

  if (liveInfo.current_qn !== qn && opts.strictQuality) {
    throw new Error("Can not get expect quality because of strictQuality");
  }
  if ((liveInfo?.accept_qn ?? []).length !== 0 && liveInfo.current_qn !== qn) {
    // 当前流不是预期的流，需要切换。
    const acceptQn = liveInfo.accept_qn[0];
    liveInfo = await getLiveInfo(roomId, {
      qn: acceptQn,
      cookie: opts.cookie,
      formatName: opts.formatName,
      codecName: opts.codecName,
      onlyAudio: opts.onlyAudio,
    });
  }

  let expectSource = liveInfo.sources[0];
  if (!expectSource) {
    throw new Error("Can not get expect source");
  }

  const host = opts.customHost ? `https://${opts.customHost}` : expectSource.host;
  const url = buildCdnStreamUrl(host, liveInfo.base_url, expectSource.extra);

  return {
    ...liveInfo,
    currentStream: {
      name: liveInfo.name,
      source: expectSource.name,
      url: url,
    },
  };
}
