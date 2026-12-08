/**
 * API 参考自 https://github.com/SocialSisterYi/bilibili-API-collect
 */
import axios from "axios";
import { assert } from "./utils.js";

const requester = axios.create({
  timeout: 10e3,
  // axios 会自动读取环境变量中的 http_proxy 和 https_proxy 并应用，
  // 但会导致请求报错 "Client network socket disconnected before secure TLS connection was established"。
  proxy: false,
  headers: {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/119.0.0.0 Safari/537.36",
  },
});

interface BilibiliResp<T = unknown> {
  code: number;
  message: string;
  msg?: string;
  data: T;
}

export type LiveStatus =
  // 未开播
  | 0
  // 直播中
  | 1
  // 轮播中
  | 2;

export async function getRoomInit(roomIdOrShortId: number) {
  const res = await requester.get<
    BilibiliResp<{
      room_id: number;
      short_id: number;
      uid: number;
      live_status: LiveStatus;
      live_time: number;
      // 是否加密
      encrypted: boolean;
      // 普通直播间 / 付费直播间(充电直播)
      is_sp: 0 | 1;
      // 直播间特殊类型，0 普通；1 充电直播(付费/DRM 加密)；其余为活动等特殊类型
      special_type: number;
    }>
  >(`https://api.live.bilibili.com/room/v1/Room/room_init?id=${roomIdOrShortId}`);

  assert(res.data.code === 0, `Unexpected resp, code ${res.data.code}, msg ${res.data.message}`);

  return res.data.data;
}

export async function getRoomInfo(roomIdOrShortId: number) {
  const res = await requester.get<
    BilibiliResp<{
      room_id: number;
      short_id: number;
      uid: number;
      attention: number;
      online: number;
      description: string;
      title: string;
      user_cover: string;
      parent_area_name: string;
      live_status: LiveStatus;
      // YYYY-MM-DD HH:mm:ss
      live_time: string;
      pk_status: number;
    }>
  >(`https://api.live.bilibili.com/room/v1/Room/get_info?id=${roomIdOrShortId}`);

  assert(res.data.code === 0, `Unexpected resp, code ${res.data.code}, msg ${res.data.message}`);

  return res.data.data;
}

export async function getMasterInfo(userId: number) {
  const res = await requester.get<
    BilibiliResp<{
      info: {
        uname: string;
        face: string;
      };
      exp: {
        level: number;
      };
      follower_num: number;
      medal_name: string;
    }>
  >(`https://api.live.bilibili.com/live_user/v1/Master/info?uid=${userId}`);

  assert(res.data.code === 0, `Unexpected resp, code ${res.data.code}, msg ${res.data.message}`);

  return res.data.data;
}

export async function getAnchorInRoom(roomId: number) {
  const res = await requester.get<BilibiliResp<{ info: { uname: string; face?: string } }>>(
    "https://api.live.bilibili.com/live_user/v1/UserInfo/get_anchor_in_room",
    { params: { roomid: roomId } },
  );

  assert(res.data.code === 0, `Unexpected resp, code ${res.data.code}, msg ${res.data.message}`);

  return res.data.data;
}

/**
 * getRoomBaseInfo 批量接口的原始响应条目(2026-12 实测字段)。
 * 注意与原 get_status_info_by_uids 的字段差异：
 * - live_time 为东八区字符串 "YYYY-MM-DD HH:mm:ss"，未开播为 "0000-00-00 00:00:00"
 * - 封面为 cover(原 cover_from_user)、父分区为 parent_area_name(原 area_v2_parent_name)
 * - 无 face(头像)、无 lock_till 字段
 */
export interface RoomBaseInfoItem {
  room_id: number;
  uid: number;
  title: string;
  uname: string;
  /** 东八区 "YYYY-MM-DD HH:mm:ss"；未开播为 "0000-00-00 00:00:00" */
  live_time: string;
  live_status: LiveStatus;
  cover: string;
  /** 父分区名称(对应原 status 接口的 area_v2_parent_name) */
  parent_area_name?: string;
  area_name?: string;
  is_encrypted: boolean;
  lock_status?: number;
  hidden_status?: number;
}

/**
 * 批量查询房间基础信息(免登录、稳定，替代已风控的 get_status_info_by_uids)。
 * 请求必须重复 room_ids 参数(room_ids=a&room_ids=b)，逗号分隔会返回 code -400；
 * 响应 by_room_ids 以真实 room_id 为键(请求短号时键为解析后的 room_id)。
 */
export async function getRoomBaseInfoRaw<RoomId extends number>(roomIds: RoomId[]) {
  const params = roomIds.map((id) => `room_ids=${id}`).join("&");
  const res = await requester.get<
    BilibiliResp<{
      by_uids: {};
      by_room_ids: Record<RoomId, RoomBaseInfoItem>;
    }>
  >(
    `https://api.live.bilibili.com/xlive/web-room/v1/index/getRoomBaseInfo?${params}&req_biz=web_room_componet`,
  );

  assert(res.data.code === 0, `Unexpected resp, code ${res.data.code}, msg ${res.data.message}`);

  return res.data.data.by_room_ids;
}

export async function getPlayURL(
  roomId: number,
  opts: {
    useHLS?: boolean;
    quality?: number;
    qn?: string;
  } = {},
) {
  const res = await requester.get<
    BilibiliResp<{
      current_quality: number;
      accept_quality: string[];
      current_qn: number;
      quality_description: StreamProfile[];
      durl: {
        url: string;
        length: number;
        order: number;
        stream_type: number;
        p2p_type: number;
      }[];
    }>
  >(`https://api.live.bilibili.com/room/v1/Room/playUrl`, {
    params: {
      cid: roomId,
      platform: opts.useHLS ? "h5" : "web",
      quality: opts.quality,
      qn: opts.qn,
    },
  });

  assert(res.data.code === 0, `Unexpected resp, code ${res.data.code}, msg ${res.data.message}`);

  return res.data.data;
}

export async function getRoomPlayInfo(
  roomIdOrShortId: number,
  opts: {
    qn?: number;
    cookie?: string;
    onlyAudio?: boolean;
  } = {},
) {
  const res = await requester.get<
    BilibiliResp<{
      uid: number;
      room_id: number;
      short_id: number;
      live_status: LiveStatus;
      live_time: number;
      // 特殊直播间标志数组(B站播放器据此判定 DRM 等)，203=DRM 加密直播
      all_special_types?: number[];
      playurl_info: {
        conf_json: string;
        playurl: {
          g_qn_desc: StreamProfile[];
          stream: ProtocolInfo[];
        };
      };
    }>
  >("https://api.live.bilibili.com/xlive/web-room/v2/index/getRoomPlayInfo", {
    params: {
      room_id: roomIdOrShortId,
      qn: opts.qn,
      // 0 http_stream, 1 http_hls
      protocol: "0,1",
      // 0 avc, 1 hevc，2 av1
      codec: "0,1,2",
      // 0 flv, 1 ts, 2 fmp4
      format: "0,1,2",
      only_audio: opts.onlyAudio ? "1" : "0",
    },
    headers: {
      Cookie: opts.cookie,
    },
  });

  assert(res.data.code === 0, `Unexpected resp, code ${res.data.code}, msg ${res.data.message}`);

  return res.data.data;
}

export async function getBuvidConf() {
  const res = await fetch("https://api.bilibili.com/x/frontend/finger/spi", {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    },
  });

  if (!res.ok) throw new Error(`Failed to get buvid conf: ${res.statusText}`);

  const data = await res.json();

  return data;
}

export interface ProtocolInfo {
  protocol_name: "http_stream" | "http_hls";
  format: FormatInfo[];
}

export interface FormatInfo {
  format_name: string | "flv" | "ts" | "fmp4";
  codec: CodecInfo[];
}

export interface CodecInfo {
  codec_name: string | "avc" | "hevc";
  accept_qn: number[];
  base_url: string;
  current_qn: number;
  url_info: Omit<SourceProfile, "name">[];
}

export interface StreamProfile {
  desc: string;
  qn: number;
}

export interface SourceProfile {
  name: string;
  host: string;
  extra: string;
  stream_ttl: number;
}
