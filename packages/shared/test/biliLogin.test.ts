import { describe, expect, it } from "vitest";
import { isBiliUser, parseBiliCookie, parseWebLogin } from "../src/biliLogin.js";

const loginData = {
  DedeUserID: "123",
  DedeUserID__ckMd5: "checksum",
  SESSDATA: "session%2Cvalue==",
  bili_jct: "csrf",
  buvid3: "device3",
  buvid4: "device4",
  expires: "1924992000",
  refresh_token: "web-refresh",
};

describe("biliAPI Web 登录结果适配", () => {
  it("保存完整 Cookie 和设备字段，将秒级有效期转成毫秒", () => {
    const user = parseWebLogin(loginData);
    expect(user).toMatchObject({
      mid: 123,
      platform: "Web",
      expires: 1924992000000,
      refreshToken: "web-refresh",
      cookie: {
        SESSDATA: "session%2Cvalue==",
        buvid3: "device3",
        buvid4: "device4",
        DedeUserID__ckMd5: "checksum",
      },
    });
    expect(user.cookie).not.toHaveProperty("expires");
    expect(user.cookie).not.toHaveProperty("refresh_token");
    expect(user.accessToken).toBeUndefined();
    expect(JSON.parse(user.rawAuth)).toEqual(loginData);
  });

  it.each([undefined, "", "invalid", "Infinity", "-1", "0"])("有效期 %s 记为未知", (expires) => {
    expect(parseWebLogin({ ...loginData, expires }).expires).toBe(0);
  });

  it.each([{ DedeUserID: "invalid" }, { DedeUserID: "0" }, { SESSDATA: "" }, { bili_jct: "" }])(
    "拒绝不完整的登录结果 %j",
    (invalid) => {
      expect(() => parseWebLogin({ ...loginData, ...invalid })).toThrow("完整 Cookie");
    },
  );

  it("Web 账号导入无需 token，TV 账号仍需 token，UID 必须匹配", () => {
    const user = parseWebLogin(loginData);
    expect(isBiliUser({ ...user, refreshToken: undefined })).toBe(true);
    expect(isBiliUser({ ...user, platform: "TV" })).toBe(false);
    expect(isBiliUser({ ...user, platform: "TV", accessToken: "access" })).toBe(true);
    expect(isBiliUser({ ...user, mid: 456 })).toBe(false);
  });
});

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
