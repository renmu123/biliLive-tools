import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client, Common, Live } from "@renmu/bili-api";
import { appConfig } from "../../src/config.js";
import { statisticsService } from "../../src/db/index.js";
import { biliApi, getRoomInfo } from "../../src/task/bili.js";
import { parseWebLogin } from "../../src/biliLogin.js";

vi.mock("../../src/db/index.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/db/index.js")>()),
  statisticsService: { query: vi.fn(), addOrUpdate: vi.fn() },
}));

describe("bili_ticket 缓存", () => {
  let stored: Record<string, unknown>;
  let cache: Map<string, string>;
  const now = 1800000000;
  const cookie = { DedeUserID: "123", SESSDATA: "session", bili_jct: "csrf" };
  const ticketCookie = { bili_ticket: "ticket", bili_ticket_expires: now + 3600 };

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(now * 1000);
    stored = { uid: 123, bilibiliUser: {} };
    cache = new Map();
    vi.spyOn(appConfig, "getAll").mockImplementation(() => stored as any);
    vi.spyOn(appConfig, "get").mockImplementation((key) => stored[key] as any);
    vi.spyOn(appConfig, "set").mockImplementation((key, value) => {
      stored[key] = value;
    });
    vi.mocked(statisticsService.query).mockImplementation((key) => {
      const value = cache.get(key);
      return value === undefined ? undefined : { stat_key: key, value };
    });
    vi.mocked(statisticsService.addOrUpdate).mockImplementation(({ create }) => {
      cache.set(create.stat_key, create.value);
    });
    vi.spyOn(Common.prototype, "getBiliTicket").mockImplementation(async function () {
      expect(this.auth.cookieObj).toMatchObject({ bili_jct: "csrf" });
      return {
        ticket: "ticket",
        created_at: now,
        ttl: 3600,
        context: {},
        nav: { img: "", sub: "" },
      };
    });
    vi.spyOn(Client.prototype, "setAuth");
    vi.spyOn(Live.prototype, "getRoomInfo").mockResolvedValue({} as any);
    await biliApi.writeUser({ ...parseWebLogin(cookie), accessToken: "access" });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it("先设置原认证，携带 Cookie 获取 ticket，再合并认证并持久化", async () => {
    await getRoomInfo(1);
    expect(Common.prototype.getBiliTicket).toHaveBeenCalledWith(true);
    expect(Client.prototype.setAuth).toHaveBeenNthCalledWith(1, cookie, 123, "access");
    expect(Client.prototype.setAuth).toHaveBeenLastCalledWith(
      { ...cookie, ...ticketCookie },
      123,
      "access",
    );
    expect(JSON.parse(cache.get("bili_ticket_123")!)).toEqual(ticketCookie);
    expect(biliApi.readUser(123)?.cookie).toEqual(cookie);
  });

  it("有效缓存直接复用，不请求或重写 ticket", async () => {
    cache.set("bili_ticket_123", JSON.stringify(ticketCookie));
    await getRoomInfo(1, 123);
    expect(Common.prototype.getBiliTicket).not.toHaveBeenCalled();
    expect(statisticsService.addOrUpdate).not.toHaveBeenCalled();
    expect(Client.prototype.setAuth).toHaveBeenLastCalledWith(
      { ...cookie, ...ticketCookie },
      123,
      "access",
    );
  });

  it.each([
    JSON.stringify({ bili_ticket: "expired", bili_ticket_expires: now }),
    "invalid-json",
    "null",
    JSON.stringify({ bili_ticket: "", bili_ticket_expires: now + 3600 }),
  ])("过期或无效缓存刷新：%s", async (cached) => {
    cache.set("bili_ticket_123", cached);
    await getRoomInfo(1, 123);
    expect(Common.prototype.getBiliTicket).toHaveBeenCalledOnce();
    expect(JSON.parse(cache.get("bili_ticket_123")!)).toEqual(ticketCookie);
  });

  it("不同 UID 的缓存互不影响，同一 UID 重复请求复用缓存", async () => {
    cache.set("bili_ticket_123", JSON.stringify({ ...ticketCookie, bili_ticket: "first" }));
    await biliApi.writeUser(parseWebLogin({ ...cookie, DedeUserID: "456" }));
    await getRoomInfo(1, 456);
    await getRoomInfo(1, 456);
    await getRoomInfo(1, 123);
    expect(Common.prototype.getBiliTicket).toHaveBeenCalledOnce();
    expect(JSON.parse(cache.get("bili_ticket_123")!).bili_ticket).toBe("first");
    expect(JSON.parse(cache.get("bili_ticket_456")!)).toEqual(ticketCookie);
  });

  it("获取失败不写入缓存，下次请求可重试", async () => {
    vi.mocked(Common.prototype.getBiliTicket).mockRejectedValueOnce(new Error("network"));
    await expect(getRoomInfo(1, 123)).rejects.toThrow("network");
    expect(cache.size).toBe(0);
    expect(Live.prototype.getRoomInfo).not.toHaveBeenCalled();
    await getRoomInfo(1, 123);
    expect(cache.has("bili_ticket_123")).toBe(true);
  });

  it("没有默认账号或账号不存在时不获取 ticket", async () => {
    stored.uid = undefined;
    await getRoomInfo(1);
    await getRoomInfo(1, 999);
    expect(Client.prototype.setAuth).not.toHaveBeenCalled();
    expect(Common.prototype.getBiliTicket).not.toHaveBeenCalled();
    expect(statisticsService.query).not.toHaveBeenCalled();
  });
});
