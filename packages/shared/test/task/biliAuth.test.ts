import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client, TvQrcodeLogin } from "@renmu/bili-api";
import { appConfig } from "../../src/config.js";
import { biliApi, checkBiliAccountLoop } from "../../src/task/bili.js";
import { taskQueue } from "../../src/task/task.js";
import { parseWebLogin } from "../../src/biliLogin.js";
import type { BiliUser } from "@biliLive-tools/types";

const webUser = (): BiliUser => ({
  ...parseWebLogin({
    url: "https://www.bilibili.com/?DedeUserID=123&SESSDATA=session&bili_jct=csrf",
  }),
  expires: Date.now() + 86400000,
});
const tvData = () => ({
  mid: 456,
  access_token: "access",
  refresh_token: "refresh",
  expires_in: 86400,
  cookie_info: {
    cookies: [
      { name: "SESSDATA", value: "tv-session", expires: Math.floor(Date.now() / 1000) + 86400 },
      { name: "bili_jct", value: "csrf" },
      { name: "DedeUserID", value: "456" },
    ],
  },
});

describe("Web / TV 账号授权兼容", () => {
  let stored: Record<string, unknown>;
  const api = new Client();

  beforeEach(() => {
    vi.useFakeTimers();
    stored = { bilibiliUser: {} };
    vi.spyOn(appConfig, "getAll").mockImplementation(() => stored as any);
    vi.spyOn(appConfig, "set").mockImplementation((key, value) => {
      stored[key] = value;
    });
    vi.spyOn(appConfig, "get").mockReturnValue({ accountAutoCheck: true } as any);
    vi.spyOn(taskQueue, "list").mockReturnValue([]);
    vi.spyOn(Object.getPrototypeOf(api.user), "getMyInfo").mockResolvedValue({
      profile: { name: "测试账号", face: "avatar" },
    });
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("保存无 access token 的 Web 账号，读取后有效期和 Cookie 保持不变", async () => {
    const user = webUser();
    await biliApi.addWebUser(user);
    expect(biliApi.readUser(123)).toEqual({ ...user, name: "测试账号", avatar: "avatar" });
    expect(biliApi.getCookie(123)).toEqual(user.cookie);
    expect(typeof (stored.bilibiliUser as Record<number, unknown>)[123]).toBe("string");
  });

  it("读取新账号资料失败时不覆盖已有授权", async () => {
    const original = webUser();
    await biliApi.writeUser(original);
    vi.mocked(Object.getPrototypeOf(api.user).getMyInfo).mockRejectedValue(new Error("network"));
    await expect(
      biliApi.addWebUser({ ...original, cookie: { ...original.cookie, SESSDATA: "new" } }),
    ).rejects.toThrow("network");
    expect(biliApi.getCookie(123).SESSDATA).toBe(original.cookie.SESSDATA);
  });

  it("Web 账号手动刷新提示重新扫码，自动检查跳过 TV 刷新接口", async () => {
    const refresh = vi.spyOn(TvQrcodeLogin.prototype, "refresh");
    await biliApi.writeUser(webUser());
    await expect(biliApi.updateAuth(123)).rejects.toThrow("重新扫码");
    checkBiliAccountLoop();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("旧 TV 账号仍可通过两个 token 自动刷新", async () => {
    await biliApi.addUser(tvData());
    const refresh = vi.spyOn(TvQrcodeLogin.prototype, "refresh").mockResolvedValue({
      ...tvData(),
      token_info: { access_token: "new-access", refresh_token: "new-refresh" },
    } as any);
    checkBiliAccountLoop();
    await Promise.resolve();
    expect(refresh).toHaveBeenCalledWith("access", "refresh");
    expect(biliApi.readUser(456)).toMatchObject({
      platform: "TV",
      accessToken: "new-access",
      refreshToken: "new-refresh",
    });
  });

  it("Web 账号重新登录按 UID 更新原账号", async () => {
    const original = webUser();
    await biliApi.writeUser({
      ...original,
      platform: "TV",
      accessToken: "old",
      refreshToken: "old",
    });
    await biliApi.addWebUser(original);
    expect(biliApi.readUserList()).toHaveLength(1);
    expect(biliApi.readUser(123)?.platform).toBe("Web");
    expect(biliApi.readUser(123)?.accessToken).toBeUndefined();
  });
});
