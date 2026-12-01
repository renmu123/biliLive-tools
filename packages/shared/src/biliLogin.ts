import axios from "axios";
import { TypedEmitter } from "tiny-typed-emitter";
import type { BiliUser } from "@biliLive-tools/types";

const passport = "https://passport.bilibili.com/x/passport-login/web/qrcode";
const headers = {
  "User-Agent": "Mozilla/5.0",
  Referer: "https://www.bilibili.com/",
};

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

/** Web 登录不返回 access_token；Cookie 的值保持原始编码。 */
export function parseWebLogin(
  data: { url: string; refresh_token?: string },
  setCookies: string[] = [],
): BiliUser {
  const cookie: Record<string, string> = {};
  const params = new URL(data.url).searchParams;
  for (const name of ["SESSDATA", "bili_jct", "DedeUserID", "DedeUserID__ckMd5", "sid"]) {
    const value = params.get(name);
    if (value) cookie[name] = value;
  }
  let expires = 0;
  for (const header of setCookies) {
    const [pair, ...attributes] = header.split(";");
    const separator = pair.indexOf("=");
    if (separator < 1) continue;
    const name = pair.slice(0, separator).trim();
    cookie[name] = pair.slice(separator + 1).trim();
    if (name === "SESSDATA") {
      const expiry = attributes.find((item) => /^\s*expires=/i.test(item));
      const maxAge = attributes.find((item) => /^\s*max-age=/i.test(item));
      if (expiry) expires = Date.parse(expiry.slice(expiry.indexOf("=") + 1)) || 0;
      if (maxAge) {
        const seconds = Number(maxAge.slice(maxAge.indexOf("=") + 1));
        if (Number.isFinite(seconds)) expires = Date.now() + seconds * 1000;
      }
    }
  }
  const mid = Number(cookie.DedeUserID);
  if (!Number.isSafeInteger(mid) || mid <= 0 || !cookie.SESSDATA || !cookie.bili_jct) {
    throw new Error("扫码登录未返回完整 Cookie，请重新扫码");
  }
  return {
    mid,
    cookie: cookie as BiliUser["cookie"],
    expires,
    rawAuth: JSON.stringify(data),
    refreshToken: data.refresh_token,
    platform: "Web",
  };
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

/** 串行轮询，取消后丢弃在途响应，避免扫码完成后仍保存账号。 */
export class WebQrcodeLogin extends TypedEmitter<{
  scan: (message: string) => void;
  completed: (user: BiliUser) => void;
  error: (error: Error) => void;
}> {
  private controller = new AbortController();
  private timer?: ReturnType<typeof setTimeout>;
  private deadline = 0;

  async login(): Promise<string> {
    const { data: response } = await axios.get(`${passport}/generate`, {
      headers,
      timeout: 15000,
      signal: this.controller.signal,
    });
    if (response.code !== 0 || !response.data?.qrcode_key || !response.data?.url) {
      throw new Error(response.message || "获取登录二维码失败");
    }
    this.deadline = Date.now() + 180000;
    this.timer = setTimeout(() => void this.poll(response.data.qrcode_key), 2000);
    return response.data.url;
  }

  private async poll(key: string) {
    try {
      if (Date.now() >= this.deadline) throw new Error("二维码已失效，请重新登录");
      const { data: response, headers: responseHeaders } = await axios.get(`${passport}/poll`, {
        params: { qrcode_key: key },
        headers,
        timeout: 15000,
        signal: this.controller.signal,
      });
      if (this.controller.signal.aborted) return;
      if (response.code !== 0 || !response.data) {
        throw new Error(response.message || "查询扫码状态失败");
      }
      const data = response.data;
      if (data.code === 0) {
        this.emit("completed", parseWebLogin(data, responseHeaders["set-cookie"]));
        return;
      }
      if (data.code !== 86101 && data.code !== 86090) {
        throw new Error(data.message || "二维码已失效，请重新登录");
      }
      this.emit("scan", data.code === 86090 ? "已扫码，请在手机上确认" : "等待扫码");
      this.timer = setTimeout(() => void this.poll(key), 2000);
    } catch (error) {
      if (!this.controller.signal.aborted) {
        // 不把包含请求配置、响应头的 axios 错误传给日志或前端。
        this.emit("error", new Error(error instanceof Error ? error.message : "扫码登录失败"));
      }
    }
  }

  interrupt() {
    this.controller.abort();
    clearTimeout(this.timer);
  }
}
