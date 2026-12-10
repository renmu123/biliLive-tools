/**
 * Bilibili API 层
 * API 参考：https://github.com/SocialSisterYi/bilibili-API-collect
 */

import type { HttpClient } from "../http.js";
import { ParseError } from "../errors.js";
import type { BilibiliResp, LiveStatus, ProtocolInfo, StreamProfile } from "./types.js";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new ParseError(message, "bilibili");
  }
}

export async function getRoomInit(http: HttpClient, roomIdOrShortId: number | string) {
  const data = await http.get<
    BilibiliResp<{
      room_id: number;
      short_id: number;
      uid: number;
      live_status: LiveStatus;
      live_time: number;
      encrypted: boolean;
      is_sp: 0 | 1;
    }>
  >(`https://api.live.bilibili.com/room/v1/Room/room_init?id=${roomIdOrShortId}`);

  assert(data.code === 0, `Unexpected resp, code ${data.code}, msg ${data.message}`);

  return data.data;
}

export async function getRoomInfo(http: HttpClient, roomIdOrShortId: number) {
  const data = await http.get<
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
      live_time: string; // YYYY-MM-DD HH:mm:ss
      pk_status: number;
    }>
  >(`https://api.live.bilibili.com/room/v1/Room/get_info?id=${roomIdOrShortId}`);

  assert(data.code === 0, `Unexpected resp, code ${data.code}, msg ${data.message}`);

  return data.data;
}

export async function getMasterInfo(http: HttpClient, userId: number) {
  const data = await http.get<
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

  assert(data.code === 0, `Unexpected resp, code ${data.code}, msg ${data.message}`);

  return data.data;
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
export async function getRoomBaseInfoByRoomIds<RoomId extends number>(
  http: HttpClient,
  roomIds: RoomId[],
) {
  const url = new URL("https://api.live.bilibili.com/xlive/web-room/v1/index/getRoomBaseInfo");
  for (const roomId of roomIds) {
    url.searchParams.append("room_ids", String(roomId));
  }
  url.searchParams.set("req_biz", "web_room_componet");

  const response = await http.get<
    BilibiliResp<{
      by_uids: {};
      by_room_ids: Record<RoomId, RoomBaseInfoItem>;
    }>
  >(url.toString());

  assert(response.code === 0, `Unexpected resp, code ${response.code}, msg ${response.message}`);

  return response.data.by_room_ids;
}

export async function getPlayURL(
  http: HttpClient,
  roomId: number,
  opts: {
    useHLS?: boolean;
    quality?: number;
    qn?: string;
  } = {},
) {
  const url = new URL(`https://api.live.bilibili.com/room/v1/Room/playUrl`);
  url.searchParams.set("cid", String(roomId));
  url.searchParams.set("platform", opts.useHLS ? "h5" : "web");
  if (opts.quality) url.searchParams.set("quality", String(opts.quality));
  if (opts.qn) url.searchParams.set("qn", opts.qn);

  const data = await http.get<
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
  >(url.toString());

  assert(data.code === 0, `Unexpected resp, code ${data.code}, msg ${data.message}`);

  return data.data;
}

export async function getRoomPlayInfo(
  http: HttpClient,
  roomIdOrShortId: number,
  opts: {
    qn?: number;
    cookie?: string;
    onlyAudio?: boolean;
  } = {},
) {
  const url = new URL("https://api.live.bilibili.com/xlive/web-room/v2/index/getRoomPlayInfo");
  url.searchParams.set("room_id", String(roomIdOrShortId));
  url.searchParams.set("qn", String(opts.qn || 10000));
  url.searchParams.set("protocol", "0,1");
  url.searchParams.set("codec", "0,1");
  url.searchParams.set("format", "0,1,2");
  url.searchParams.set("only_audio", opts.onlyAudio ? "1" : "0");

  const response = await http.get<
    BilibiliResp<{
      uid: number;
      room_id: number;
      short_id: number;
      live_status: LiveStatus;
      live_time: number;
      playurl_info: {
        conf_json: string;
        playurl: {
          g_qn_desc: StreamProfile[];
          stream: ProtocolInfo[];
        };
      };
    }>
  >(url.toString(), {
    headers: {
      Cookie: opts.cookie || "",
    },
  });

  assert(response.code === 0, `Unexpected resp, code ${response.code}, msg ${response.message}`);

  return response.data;
}

export async function getBuvidConf() {
  const res = await fetch("https://api.bilibili.com/x/frontend/finger/spi", {
    headers: {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    },
  });

  if (!res.ok) throw new ParseError(`Failed to get buvid conf: ${res.statusText}`, "bilibili");

  const data = await res.json();

  return data;
}
