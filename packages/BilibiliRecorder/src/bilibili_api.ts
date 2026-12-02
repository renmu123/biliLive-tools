/**
 * API 参考自 https://github.com/SocialSisterYi/bilibili-API-collect
 */
import axios from "axios";
import { assert } from "./utils.js";
import { buildCdnStreamUrl } from "./safe-url.js";
import { extractWbiKey, getMixinKey, signWbi } from "./wbi.js";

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
      // 是否隐藏
      is_hidden: boolean;
      // 是否锁定(直播间被封禁)
      is_locked: boolean;
      // 锁定/封禁结束时间戳(秒级)，未锁定为 0
      lock_till: number;
      // 是否加密
      encrypted: boolean;
      // 加密房是否已通过密码验证(B站 完整放行口径 encrypted && !pwd_verified)；部分响应可能缺省
      pwd_verified?: boolean;
      // 是否付费/充电直播间(0 普通，1 付费)。B站 web 前端不以此判类型，保留仅为完整响应
      is_sp: 0 | 1;
      // 直播间特殊类型：0 普通；1 付费/充电(DRM)。B站 前端不以此判类型，保留仅为完整响应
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
  >(`http://api.live.bilibili.com/live_user/v1/Master/info?uid=${userId}`);

  assert(res.data.code === 0, `Unexpected resp, code ${res.data.code}, msg ${res.data.message}`);

  return res.data.data;
}

export async function getAnchorInRoom(roomId: number) {
  const res = await requester.get<BilibiliResp<{ info: { uname: string } }>>(
    "https://api.live.bilibili.com/live_user/v1/UserInfo/get_anchor_in_room",
    { params: { roomid: roomId } },
  );

  assert(res.data.code === 0, `Unexpected resp, code ${res.data.code}, msg ${res.data.message}`);

  return res.data.data;
}

export async function getInfoByUser(roomId: number) {
  const res = await requester.get<
    BilibiliResp<{
      // 帐号被主播拉黑(小黑屋)：web 端据此拒绝播放，room_init/getRoomPlayInfo 均不携带该状态
      forbid_live?: {
        is_forbid?: boolean;
        forbid_text?: string;
      };
    }>
  >("https://api.live.bilibili.com/xlive/web-room/v1/index/getInfoByUser", {
    params: { room_id: roomId },
  });

  assert(res.data.code === 0, `Unexpected resp, code ${res.data.code}, msg ${res.data.message}`);

  return res.data.data;
}

export async function getStatusInfoByUIDs<UID extends number>(userIds: UID[]) {
  const res = await requester.get<
    BilibiliResp<
      Record<
        UID,
        {
          title: string;
          uname: string;
          face: string;
          live_status: LiveStatus;
          cover_from_user: string;
          live_time: number;
          online: number;
          room_id: number;
          short_id: number;
          // 父分区名称
          area_v2_parent_name: string;
        }
      >
    >
  >("http://api.live.bilibili.com/room/v1/Room/get_status_info_by_uids", {
    params: { uids: userIds },
  });

  assert(res.data.code === 0, `Unexpected resp, code ${res.data.code}, msg ${res.data.message}`);

  return res.data.data;
}

export async function getRoomBaseInfo<RoomId extends number>(roomId: RoomId) {
  const res = await requester.get<
    BilibiliResp<{
      by_uids: {};
      by_room_ids: Record<
        RoomId,
        {
          title: string;
          uname: string;
          live_time: string;
          // face: string;
          live_status: LiveStatus;
          cover: string;
          is_encrypted: boolean;
          // live_time: number;
          // online: number;
          // room_id: number;
          // short_id: number;
        }
      >;
    }>
  >("https://api.live.bilibili.com/xlive/web-room/v1/index/getRoomBaseInfo", {
    params: { room_ids: roomId, req_biz: "web_room_componet" },
  });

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
      // 是否隐藏
      is_hidden: boolean;
      // 是否锁定(直播间被封禁)
      is_locked: boolean;
      // 锁定/封禁结束时间戳(秒级)，未锁定为 0
      lock_till: number;
      // 是否加密
      encrypted: boolean;
      // 加密房是否通过密码验证
      pwd_verified: boolean;
      // 直播间特殊标志数组：已确认 203=商业 DRM(付费/充电)、19=回放；其余取值 B站 未公开。
      // 通用 DRM 判定还须检查各 codec 的 drm 标记(见 CodecInfo.drm)
      all_special_types?: number[];
      // 官方直播标记(0=非官方)；>0 的语义未证实，暂不参与类型判定
      official_type?: number;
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

/**
 * PayLive / 充电专属直播信息(payPlay/getInfo)。
 * 字段从宽：未开通、未登录或无生效场次时各字段可能为 0/null/空串。
 * 与 getRoomPlayInfo 不同，本端点用非 0 code(如 1005 未登录)表达"无充电信息"，
 * 属正常业务态而非错误，故此处不 assert code===0，交由调用方判断信号。
 */
export interface PayPlayInfo {
  live_id?: number | null;
  goods_id?: number | null;
  goods_type?: number | null;
  /** 开通/购买跳转链接(如 upower-pay) */
  goods_link?: string | null;
  /** 权限校验结果，permission=0 表示未开通/无权限 */
  live_validate_resp?: { permission?: number; [k: string]: unknown } | null;
  [key: string]: unknown;
}

export async function getPayPlayInfo(
  roomId: number,
  opts: {
    cookie?: string;
  } = {},
): Promise<PayPlayInfo | null> {
  const res = await requester.get<BilibiliResp<PayPlayInfo | null>>(
    "https://api.live.bilibili.com/xlive/web-ucenter/v1/payPlay/getInfo",
    {
      params: { room_id: roomId },
      headers: {
        Referer: "https://live.bilibili.com/",
        Cookie: opts.cookie,
      },
    },
  );

  // code!==0(未登录/无信息)时 data 可能为空，返回 null 由调用方按"无信号"处理
  return res.data.data ?? null;
}

/** nav 接口的 WBI 密钥（wbi_img.img_url/sub_url 文件名即 img_key/sub_key） */
export interface WbiKeys {
  imgKey: string;
  subKey: string;
}

export async function getWbiKeys(opts: { cookie?: string } = {}): Promise<WbiKeys> {
  const res = await requester.get<
    BilibiliResp<{
      wbi_img?: { img_url?: string; sub_url?: string };
    }>
  >("https://api.bilibili.com/x/web-interface/nav", {
    headers: {
      Referer: "https://live.bilibili.com/",
      Cookie: opts.cookie,
    },
  });
  const img = res.data.data?.wbi_img?.img_url ?? "";
  const sub = res.data.data?.wbi_img?.sub_url ?? "";
  return { imgKey: extractWbiKey(img), subKey: extractWbiKey(sub) };
}

/**
 * 充电专属直播取流（getRoomPlayInfo 的 WBI 签名变体）。
 * 付费标记房(all_special_types 含 203)服务端仅向"WBI 签名 + supported_drms 声明"的
 * 请求下发流 URL；不带签名即使已开通账号也返回 playurl=null（Phase 0 实测）。
 * 返回 codec 级 drm 元数据（drm_key_systems: license/certificate URL 等），
 * 供 BiliDRM 密钥获取流程使用。
 */
export interface ChargeDrmKeySystem {
  name?: number;
  license_url?: string;
  certificate_url?: string;
  security?: string;
  drm_uri?: string;
  [key: string]: unknown;
}

export interface ChargePlayInfo {
  room_id: number;
  live_status: LiveStatus;
  all_special_types?: number[];
  streamUrls: Array<{
    protocol: string;
    format: string;
    codec: string;
    qn: number;
    url: string;
    drm: boolean;
    drm_key_systems: ChargeDrmKeySystem[];
  }>;
  playurl: unknown;
}

const CHARGE_PLAY_PARAMS: Record<string, string> = {
  protocol: "0,1",
  format: "0,1,2",
  codec: "0,1,2",
  qn: "10000",
  platform: "web",
  ptype: "8",
  dolby: "5",
  panorama: "1",
  hdr_type: "0",
  eotf: "0,1,2",
  req_reason: "",
  supported_drms: "0,1,2,3",
};

export async function getChargeRoomPlayInfo(
  roomId: number,
  opts: { cookie?: string; wbiKeys: WbiKeys; qn?: number },
): Promise<ChargePlayInfo> {
  const mixinKey = getMixinKey(opts.wbiKeys.imgKey, opts.wbiKeys.subKey);
  const { query } = signWbi(
    { ...CHARGE_PLAY_PARAMS, room_id: roomId, qn: opts.qn ?? CHARGE_PLAY_PARAMS.qn },
    mixinKey,
  );
  const res = await requester.get<BilibiliResp<Record<string, unknown>>>(
    `https://api.live.bilibili.com/xlive/web-room/v2/index/getRoomPlayInfo?${query}`,
    {
      headers: {
        Referer: "https://live.bilibili.com/",
        Origin: "https://live.bilibili.com",
        Cookie: opts.cookie,
      },
    },
  );

  assert(res.data.code === 0, `Unexpected resp, code ${res.data.code}, msg ${res.data.message}`);

  const data = res.data.data;
  const rawStreamUrls =
    (
      data?.playurl_info as
        | {
            playurl?: {
              stream?: Array<{
                protocol_name?: string;
                format?: Array<{
                  format_name?: string;
                  codec?: Array<{
                    codec_name?: string;
                    current_qn?: number;
                    drm?: boolean;
                    drm_key_systems?: ChargeDrmKeySystem[];
                    url_info?: Array<{ host?: string; extra?: string }>;
                    base_url?: string;
                  }>;
                }>;
              }>;
            };
          }
        | undefined
    )?.playurl?.stream ?? [];

  const streamUrls: ChargePlayInfo["streamUrls"] = [];
  for (const s of rawStreamUrls) {
    for (const f of s.format ?? []) {
      for (const c of f.codec ?? []) {
        const src = c.url_info?.[0];
        if (src?.host && c.base_url) {
          streamUrls.push({
            protocol: s.protocol_name ?? "",
            format: f.format_name ?? "",
            codec: c.codec_name ?? "",
            qn: c.current_qn ?? 0,
            url: buildCdnStreamUrl(src.host, c.base_url, src.extra ?? ""),
            drm: c.drm === true,
            drm_key_systems: c.drm_key_systems ?? [],
          });
        }
      }
    }
  }

  return {
    room_id: (data?.room_id as number) ?? roomId,
    live_status: (data?.live_status as LiveStatus) ?? 0,
    all_special_types: data?.all_special_types as number[] | undefined,
    streamUrls,
    playurl: data?.playurl_info,
  };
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
  // 该 codec 是否为 DRM 加密(Widevine/FairPlay/com.bilidrm)，此类直播间无法录制
  drm?: boolean;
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
