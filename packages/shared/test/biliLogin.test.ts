import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import axios from "axios";
import { isBiliUser, parseBiliCookie, parseWebLogin, WebQrcodeLogin } from "../src/biliLogin.js";

vi.mock("axios", () => ({ default: { get: vi.fn() } }));

const loginData = {
  code: 0,
  url: "https://www.bilibili.com/?DedeUserID=123&SESSDATA=url%252Cvalue&bili_jct=csrf",
  refresh_token: "web-refresh",
};
const cookies = [
  "SESSDATA=header%2Cvalue; Path=/; Expires=Wed, 01 Jan 2031 00:00:00 GMT; HttpOnly",
  "DedeUserID=123; Path=/",
  "bili_jct=csrf; Path=/",
];

describe("手动导入 Cookie", () => {
  it("解析 Cookie 请求头，保留编码、等号和额外字段", () => {
    const cookie = parseBiliCookie(
      " Cookie: SESSDATA=session%2Cvalue==; bili_jct=csrf; DedeUserID=123; buvid3=device; ",
    );
    expect(cookie).toEqual({
      SESSDATA: "session%2Cvalue==",
      bili_jct: "csrf",
      DedeUserID: "123",
      buvid3: "device",
    });
  });

  it.each([
    "",
    "SESSDATA=session",
    "SESSDATA=session; bili_jct=csrf; DedeUserID=abc",
    "SESSDATA=session; bili_jct=csrf; DedeUserID=0",
    "SESSDATA=session; bili_jct=csrf; DedeUserID=123; malformed",
    "SESSDATA=session; bili_jct=csrf; DedeUserID=123; SESSDATA=other",
    "SESSDATA=session\r\nInjected: value; bili_jct=csrf; DedeUserID=123",
  ])("拒绝无效的 Cookie：%s", (value) => {
    expect(() => parseBiliCookie(value)).toThrow();
  });
});

describe("Web 登录 Cookie", () => {
  it("优先读取 Set-Cookie，保留编码和 Cookie 到期时间，不伪造 access token", () => {
    const user = parseWebLogin(loginData, cookies);
    expect(user).toMatchObject({
      platform: "Web",
      mid: 123,
      cookie: { SESSDATA: "header%2Cvalue", bili_jct: "csrf", DedeUserID: "123" },
      expires: Date.parse("2031-01-01T00:00:00Z"),
      refreshToken: "web-refresh",
    });
    expect(user.accessToken).toBeUndefined();
    expect(isBiliUser(user)).toBe(true);
  });

  it("兼容从回调 URL 提取 Cookie，有效期未知时为 0", () => {
    expect(parseWebLogin(loginData)).toMatchObject({
      cookie: { SESSDATA: "url%2Cvalue" },
      expires: 0,
    });
  });

  it("Max-Age 优先于 Expires，Cookie 值可包含等号", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2030-01-01T00:00:00Z"));
    const user = parseWebLogin(loginData, [
      "SESSDATA=value==; Expires=Wed, 01 Jan 2031 00:00:00 GMT; Max-Age=120",
    ]);
    expect(user.cookie.SESSDATA).toBe("value==");
    expect(user.expires).toBe(Date.now() + 120000);
    vi.useRealTimers();
  });

  it("拒绝 Cookie 缺失或 UID 非法的成功响应", () => {
    expect(() => parseWebLogin({ url: "https://www.bilibili.com/?DedeUserID=123" })).toThrow(
      "完整 Cookie",
    );
    expect(() => parseWebLogin(loginData, ["DedeUserID=invalid"])).toThrow("完整 Cookie");
  });

  it("Web 导入无需 token，TV 导入仍要求 token，拒绝账号和 Cookie 的 UID 不一致", () => {
    const user = parseWebLogin(loginData);
    expect(isBiliUser({ ...user, refreshToken: undefined })).toBe(true);
    expect(isBiliUser({ ...user, platform: "TV" })).toBe(false);
    expect(isBiliUser({ ...user, platform: "TV", accessToken: "access" })).toBe(true);
    expect(isBiliUser({ ...user, platform: undefined, accessToken: "access" })).toBe(true);
    expect(isBiliUser({ ...user, mid: 456 })).toBe(false);
    expect(isBiliUser({ ...user, cookie: {} })).toBe(false);
  });
});

describe("Web 扫码轮询", () => {
  let client: WebQrcodeLogin;
  let completed: ReturnType<typeof vi.fn>;
  let error: ReturnType<typeof vi.fn>;
  let scan: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.mocked(axios.get).mockReset();
    vi.mocked(axios.get).mockResolvedValueOnce({
      data: { code: 0, data: { url: "https://example.com/qr", qrcode_key: "key" } },
    });
    client = new WebQrcodeLogin();
    completed = vi.fn();
    error = vi.fn();
    scan = vi.fn();
    client.on("completed", completed);
    client.on("error", error);
    client.on("scan", scan);
  });

  afterEach(() => {
    client.interrupt();
    vi.useRealTimers();
  });

  it("生成 Web 二维码，等待扫码、确认后完成，只触发一次完成事件", async () => {
    for (const code of [86101, 86090, 0]) {
      vi.mocked(axios.get).mockResolvedValueOnce({
        data: { code: 0, data: { ...loginData, code } },
        headers: { "set-cookie": cookies },
      });
    }
    await expect(client.login()).resolves.toBe("https://example.com/qr");
    expect(axios.get).toHaveBeenCalledWith(
      "https://passport.bilibili.com/x/passport-login/web/qrcode/generate",
      expect.any(Object),
    );
    await vi.advanceTimersByTimeAsync(10000);
    expect(scan.mock.calls).toEqual([["等待扫码"], ["已扫码，请在手机上确认"]]);
    expect(completed).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ mid: 123 }));
    expect(error).not.toHaveBeenCalled();
    expect(axios.get).toHaveBeenCalledTimes(4);
  });

  it.each([
    { code: 0, data: { code: 86038, message: "二维码已失效" } },
    { code: -400, message: "请求错误" },
  ])("接口错误或二维码过期时停止轮询", async (response) => {
    vi.mocked(axios.get).mockResolvedValueOnce({ data: response, headers: {} });
    await client.login();
    await vi.advanceTimersByTimeAsync(10000);
    expect(error).toHaveBeenCalledTimes(1);
    expect(completed).not.toHaveBeenCalled();
    expect(axios.get).toHaveBeenCalledTimes(2);
  });

  it("处理网络错误，不产生未处理的 rejection", async () => {
    vi.mocked(axios.get).mockRejectedValueOnce(new Error("network failure"));
    await client.login();
    await vi.advanceTimersByTimeAsync(10000);
    expect(error).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ message: "network failure" }),
    );
  });

  it("取消期间到达的成功响应不保存账号", async () => {
    let resolvePoll!: (value: unknown) => void;
    vi.mocked(axios.get).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolvePoll = resolve;
        }),
    );
    await client.login();
    await vi.advanceTimersByTimeAsync(2000);
    client.interrupt();
    resolvePoll({ data: { code: 0, data: loginData }, headers: {} });
    await vi.advanceTimersByTimeAsync(10000);
    expect(completed).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    expect(axios.get).toHaveBeenCalledTimes(2);
  });

  it("未扫码的会话在三分钟后超时", async () => {
    vi.mocked(axios.get).mockResolvedValue({
      data: { code: 0, data: { code: 86101 } },
      headers: {},
    });
    await client.login();
    await vi.advanceTimersByTimeAsync(182000);
    expect(error).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ message: "二维码已失效，请重新登录" }),
    );
    expect(completed).not.toHaveBeenCalled();
  });

  it("生成二维码失败时不给前端返回无效 URL", async () => {
    vi.mocked(axios.get)
      .mockReset()
      .mockResolvedValue({ data: { code: -400, message: "获取失败" } });
    await expect(client.login()).rejects.toThrow("获取失败");
    expect(vi.getTimerCount()).toBe(0);
  });
});
