import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client, Common, TvQrcodeLogin, WebQrcodeLogin } from "@renmu/bili-api";
import { appConfig } from "../../src/config.js";
import { statisticsService } from "../../src/db/index.js";
import { biliApi, checkBiliAccountLoop } from "../../src/task/bili.js";
import { taskQueue } from "../../src/task/task.js";
import { parseWebLogin } from "../../src/biliLogin.js";
import type { BiliUser } from "@biliLive-tools/types";

vi.mock("../../src/db/index.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/db/index.js")>()),
  statisticsService: { query: vi.fn(), addOrUpdate: vi.fn(), delete: vi.fn() },
}));

const webUser = (days = 1): BiliUser => ({
  ...parseWebLogin({
    DedeUserID: "123",
    SESSDATA: "session",
    bili_jct: "csrf",
  }),
  expires: Date.now() + days * 86400000,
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
    vi.spyOn(Common.prototype, "getBiliTicket").mockResolvedValue({
      ticket: "ticket",
      created_at: Math.floor(Date.now() / 1000),
      ttl: 3600,
      context: {},
      nav: { img: "", sub: "" },
    });
    vi.spyOn(Object.getPrototypeOf(api.user), "getMyInfo").mockResolvedValue({
      profile: { mid: 123, name: "测试账号", face: "avatar" },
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

  it("Web 账号缺少 refresh_token 时提示重新扫码，自动检查跳过刷新接口", async () => {
    const tvRefresh = vi.spyOn(TvQrcodeLogin.prototype, "refresh");
    const webRefresh = vi.spyOn(WebQrcodeLogin.prototype, "refresh");
    await biliApi.writeUser(webUser());
    await expect(biliApi.updateAuth(123)).rejects.toThrow("重新扫码");
    checkBiliAccountLoop();
    expect(tvRefresh).not.toHaveBeenCalled();
    expect(webRefresh).not.toHaveBeenCalled();
  });

  it("Web 账号剩余 120 天时仍可手动刷新授权并保存新凭证", async () => {
    await biliApi.writeUser({ ...webUser(120), refreshToken: "old-refresh" });
    const refresh = vi.spyOn(WebQrcodeLogin.prototype, "refresh").mockResolvedValue({
      DedeUserID: "123",
      SESSDATA: "new-session",
      bili_jct: "new-csrf",
      expires: String(Math.floor(Date.now() / 1000) + 86400),
      refresh_token: "new-refresh",
    } as any);

    await biliApi.updateAuth(123);

    expect(refresh).toHaveBeenCalledWith({
      SESSDATA: "session",
      bili_jct: "csrf",
      DedeUserID: "123",
      refresh_token: "old-refresh",
      buvid3: undefined,
      buvid4: undefined,
    });
    expect(biliApi.readUser(123)).toMatchObject({
      platform: "Web",
      refreshToken: "new-refresh",
      cookie: { SESSDATA: "new-session", bili_jct: "new-csrf", DedeUserID: "123" },
    });
    expect(biliApi.readUser(123)?.expires).toBeGreaterThan(Date.now());
    expect(statisticsService.delete).toHaveBeenCalledWith("bili_ticket_123");
  });

  it.each([
    { label: "剩余 120 天", days: 120 },
    { label: "恰好剩余 10 天", days: 10 },
    { label: "有效期未知", days: null },
  ])("Web 账号$label时跳过自动检查和刷新", async ({ days }) => {
    const user = days === null ? { ...webUser(), expires: 0 } : webUser(days);
    await biliApi.writeUser({ ...user, refreshToken: "old-refresh" });
    const checkRefresh = vi.spyOn(WebQrcodeLogin.prototype, "checkRefresh").mockResolvedValue(true);
    const refresh = vi.spyOn(WebQrcodeLogin.prototype, "refresh").mockRejectedValue(new Error());

    checkBiliAccountLoop();
    await vi.advanceTimersByTimeAsync(0);

    expect(checkRefresh).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("Web 账号剩余不足 10 天时跳过 checkRefresh 直接刷新授权", async () => {
    await biliApi.writeUser({ ...webUser(), refreshToken: "old-refresh" });
    const checkRefresh = vi
      .spyOn(WebQrcodeLogin.prototype, "checkRefresh")
      .mockResolvedValue(false);
    const refresh = vi.spyOn(WebQrcodeLogin.prototype, "refresh").mockResolvedValue({
      DedeUserID: "123",
      SESSDATA: "new-session",
      bili_jct: "new-csrf",
      refresh_token: "new-refresh",
    } as any);

    checkBiliAccountLoop();
    await vi.advanceTimersByTimeAsync(0);

    expect(checkRefresh).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalledTimes(1);
    expect(biliApi.readUser(123)?.refreshToken).toBe("new-refresh");
  });

  it("关闭账号自动检查后，即将到期的 Web 账号也不自动刷新", async () => {
    await biliApi.writeUser({ ...webUser(), refreshToken: "old-refresh" });
    vi.mocked(appConfig.get).mockReturnValue({ accountAutoCheck: false } as any);
    const refresh = vi.spyOn(WebQrcodeLogin.prototype, "refresh").mockRejectedValue(new Error());

    checkBiliAccountLoop();
    await vi.advanceTimersByTimeAsync(0);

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

  it("导入 Cookie 校验成功后更新原账号，清除旧 token 和未知有效期", async () => {
    await biliApi.writeUser({
      ...webUser(),
      platform: "TV",
      accessToken: "old",
      refreshToken: "old",
    });
    await biliApi.importUserCookie(
      123,
      "SESSDATA=new%2Csession; bili_jct=newcsrf; DedeUserID=123; buvid3=device",
    );
    expect(biliApi.readUser(123)).toEqual({
      mid: 123,
      name: "测试账号",
      avatar: "avatar",
      cookie: {
        SESSDATA: "new%2Csession",
        bili_jct: "newcsrf",
        DedeUserID: "123",
        buvid3: "device",
      },
      platform: "Web",
      expires: 0,
      rawAuth: "{}",
    });
    expect(biliApi.readUserList()).toHaveLength(1);
  });

  it("拒绝导入到不存在的账号", async () => {
    await expect(
      biliApi.importUserCookie(123, "SESSDATA=new; bili_jct=csrf; DedeUserID=123"),
    ).rejects.toThrow("用户不存在");
    expect(api.user.getMyInfo).not.toHaveBeenCalled();
    expect(appConfig.set).not.toHaveBeenCalled();
  });

  it("Cookie 声明的 UID 不匹配时不发请求、不覆盖原账号", async () => {
    const original = webUser();
    await biliApi.writeUser(original);
    await expect(
      biliApi.importUserCookie(123, "SESSDATA=new; bili_jct=csrf; DedeUserID=456"),
    ).rejects.toThrow("所属账号");
    expect(api.user.getMyInfo).not.toHaveBeenCalled();
    expect(biliApi.readUser(123)).toEqual(original);
  });

  it("实际登录 UID 不匹配时拒绝保存，不能只信任 Cookie 中的 UID", async () => {
    const original = webUser();
    await biliApi.writeUser(original);
    vi.mocked(Object.getPrototypeOf(api.user).getMyInfo).mockResolvedValue({
      profile: { mid: 456 },
    });
    await expect(
      biliApi.importUserCookie(123, "SESSDATA=other; bili_jct=csrf; DedeUserID=123"),
    ).rejects.toThrow("实际登录账号");
    expect(biliApi.readUser(123)).toEqual(original);
  });

  it("Cookie 失效或校验请求失败时保留原授权，不泄露原始请求错误", async () => {
    const original = webUser();
    await biliApi.writeUser(original);
    vi.mocked(Object.getPrototypeOf(api.user).getMyInfo).mockRejectedValue(
      new Error("sensitive-cookie"),
    );
    await expect(
      biliApi.importUserCookie(123, "SESSDATA=new; bili_jct=csrf; DedeUserID=123"),
    ).rejects.toThrow("Cookie 校验失败，请确认 Cookie 有效或稍后重试");
    expect(biliApi.readUser(123)).toEqual(original);
  });

  it("校验期间被删除的账号不会被重新创建", async () => {
    await biliApi.writeUser(webUser());
    vi.mocked(Object.getPrototypeOf(api.user).getMyInfo).mockImplementation(async () => {
      await biliApi.deleteUser(123);
      return { profile: { mid: 123, name: "name", face: "avatar" } };
    });
    await expect(
      biliApi.importUserCookie(123, "SESSDATA=new; bili_jct=csrf; DedeUserID=123"),
    ).rejects.toThrow("用户不存在");
    expect(biliApi.readUser(123)).toBeUndefined();
  });
});
