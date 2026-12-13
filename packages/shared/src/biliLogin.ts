import type { BiliUser } from "@biliLive-tools/types";

/** 将 biliAPI completed 事件的数据转换为项目账号，秒级有效期转为毫秒。 */
export function parseWebLogin<
  T extends {
    DedeUserID: string;
    SESSDATA: string;
    bili_jct: string;
    expires?: string;
    refresh_token?: string;
  },
>(data: T): BiliUser {
  const { expires, refresh_token, ...cookie } = data;
  const mid = Number(cookie.DedeUserID);
  if (!Number.isSafeInteger(mid) || mid <= 0 || !cookie.SESSDATA || !cookie.bili_jct) {
    throw new Error("扫码登录未返回完整 Cookie，请重新扫码");
  }
  const expiresInSeconds = Number(expires);
  return {
    mid,
    cookie,
    expires:
      Number.isFinite(expiresInSeconds) && expiresInSeconds > 0 ? expiresInSeconds * 1000 : 0,
    rawAuth: JSON.stringify(data),
    refreshToken: refresh_token,
    platform: "Web",
  };
}

/** 解析浏览器 Cookie 请求头，不解码或截断 Cookie 值。 */
export function parseBiliCookie(value: string): BiliUser["cookie"] {
  const text = value.trim().replace(/^cookie:\s*/i, "");
  if (!text || /[\x00-\x1f\x7f]/.test(text)) {
    throw new Error("请输入有效的 Cookie 字符串");
  }
  const cookie: Record<string, string> = Object.create(null);
  for (const part of text.split(";")) {
    if (!part.trim()) continue;
    const separator = part.indexOf("=");
    const name = part.slice(0, separator).trim();
    if (separator < 1 || !/^[!#$%&'*+\-.^_`|~0-9a-zA-Z]+$/.test(name)) {
      throw new Error("Cookie 格式错误，请使用 name=value; name=value 格式");
    }
    const content = part.slice(separator + 1).trim();
    if (cookie[name] !== undefined && cookie[name] !== content) {
      throw new Error("Cookie 中存在冲突的同名字段，请重新复制");
    }
    cookie[name] = content;
  }
  if (!cookie.SESSDATA || !cookie.bili_jct || !cookie.DedeUserID) {
    throw new Error("Cookie 必须包含 SESSDATA、bili_jct 和 DedeUserID");
  }
  const uid = Number(cookie.DedeUserID);
  if (!Number.isSafeInteger(uid) || uid <= 0) throw new Error("Cookie 中的 DedeUserID 无效");
  return cookie as BiliUser["cookie"];
}

export function isBiliUser(value: unknown): value is BiliUser {
  if (!value || typeof value !== "object") return false;
  const user = value as BiliUser;
  return (
    Number.isSafeInteger(user.mid) &&
    user.mid > 0 &&
    !!user.cookie &&
    ["SESSDATA", "bili_jct", "DedeUserID"].every(
      (key) => typeof user.cookie[key] === "string" && user.cookie[key].length > 0,
    ) &&
    Number(user.cookie.DedeUserID) === user.mid &&
    (user.platform === "Web" ||
      ((user.platform === "TV" || user.platform === undefined) &&
        typeof user.accessToken === "string" &&
        !!user.accessToken &&
        typeof user.refreshToken === "string" &&
        !!user.refreshToken))
  );
}
