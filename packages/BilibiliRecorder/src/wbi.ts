/**
 * WBI 签名（B站 web 接口风控签名），充电专属直播取流接口要求携带。
 * 算法参考 https://github.com/SocialSisterYi/bilibili-API-collect/blob/master/docs/misc/sign/wbi.md
 *
 * 注意：服务端固定要求 MD5(query + mixinKey)，属 B站协议硬性规定，
 * 因此复用仓库既有 utils.md5（与 liveId 生成同一实现），不可更换算法。
 */
import { utils } from "@bililive-tools/manager";

// img_key + sub_key 的固定位置混淆表，取前 32 字符得到 mixinKey
const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28,
  14, 39, 12, 38, 41, 13, 37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54,
  21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
] as const;

/** 从 nav wbi_img 的 img_url/sub_url 提取 key（文件名去扩展名） */
export function extractWbiKey(url: string): string {
  const name = url.split("/").pop() ?? "";
  return name.split(".")[0] ?? "";
}

/** img_key + sub_key → 32 字符 mixinKey（64 位混淆表映射后取前 32） */
export function getMixinKey(imgKey: string, subKey: string): string {
  const raw = imgKey + subKey;
  return MIXIN_KEY_ENC_TAB.map((i) => raw[i] ?? "")
    .join("")
    .slice(0, 32);
}

export interface WbiSignedQuery {
  /** 已按 key 排序并附加 wts/w_rid 的查询串（不含 ?） */
  query: string;
  wts: number;
  w_rid: string;
}

const FILTER_CHARS = /[!'()*]/g;

/**
 * 对参数做 WBI 签名。参数值会被字符串化并过滤特殊字符；
 * 多值参数(如 protocol=0,1)按原样编码，与播放器行为一致。
 */
export function signWbi(
  params: Record<string, string | number | undefined | null>,
  mixinKey: string,
  nowMs = Date.now(),
): WbiSignedQuery {
  const wts = Math.floor(nowMs / 1000);
  const merged: Record<string, string> = {};
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined || v === null) continue;
    merged[k] = String(v).replace(FILTER_CHARS, "");
  }
  merged.wts = String(wts);
  const query = Object.keys(merged)
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(merged[k])}`)
    .join("&");
  const w_rid = utils.md5(query + mixinKey);
  return { query: `${query}&w_rid=${w_rid}`, wts, w_rid };
}
