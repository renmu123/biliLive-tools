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

function getLiveApi<T>(http: HttpClient, url: string, cookie?: string) {
  return http.get<T>(url, {
    headers: {
      Referer: "https://live.bilibili.com/",
      Origin: "https://live.bilibili.com",
      ...http.defaultOptions?.headers,
      ...(cookie !== undefined ? { Cookie: cookie } : {}),
    },
  });
}

export async function getRoomInit(http: HttpClient, roomIdOrShortId: number | string) {
  const data = await getLiveApi<
    BilibiliResp<{
      room_id: number;
      short_id: number;
      uid: number;
      live_status: LiveStatus;
      live_time: number;
      encrypted: boolean;
      is_sp: 0 | 1;
    }>
  >(http, `https://api.live.bilibili.com/room/v1/Room/room_init?id=${roomIdOrShortId}`);

  assert(data.code === 0, `Unexpected resp, code ${data.code}, msg ${data.message}`);

  return data.data;
}

export async function getRoomInfo(http: HttpClient, roomIdOrShortId: number) {
  const data = await getLiveApi<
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
  >(http, `https://api.live.bilibili.com/room/v1/Room/get_info?id=${roomIdOrShortId}`);

  assert(data.code === 0, `Unexpected resp, code ${data.code}, msg ${data.message}`);

  return data.data;
}

export async function getMasterInfo(http: HttpClient, userId: number) {
  const data = await getLiveApi<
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
  >(http, `http://api.live.bilibili.com/live_user/v1/Master/info?uid=${userId}`);

  assert(data.code === 0, `Unexpected resp, code ${data.code}, msg ${data.message}`);

  return data.data;
}

export async function getRoomBaseInfo<RoomId extends number>(http: HttpClient, roomId: RoomId) {
  const url = new URL("https://api.live.bilibili.com/xlive/web-room/v1/index/getRoomBaseInfo");
  url.searchParams.set("room_ids", String(roomId));
  url.searchParams.set("req_biz", "web_room_componet");

  const response = await getLiveApi<
    BilibiliResp<{
      by_uids: {};
      by_room_ids: Record<
        RoomId,
        {
          title: string;
          uname: string;
          live_time: string;
          live_status: LiveStatus;
          cover: string;
          keyframe: string;
          is_encrypted: boolean;
          uid: number;
          area_name: string;
          area_id: number;
        }
      >;
    }>
  >(http, url.toString());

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

  const data = await getLiveApi<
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
  >(http, url.toString());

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

  const response = await getLiveApi<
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
  >(http, url.toString(), opts.cookie);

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
