import { afterEach, describe, expect, it, vi } from "vitest";
import { HttpClient } from "../../src/http.js";
import { BilibiliParser } from "../../src/bilibili/parser.js";

describe("BilibiliParser", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    { live_status: 1, encrypted: false, living: true },
    { live_status: 0, encrypted: false, living: false },
    { live_status: 2, encrypted: false, living: false },
    { live_status: 1, encrypted: true, living: false },
  ])("解析房间详情：%j", async ({ live_status, encrypted, living }) => {
    const get = vi.spyOn(HttpClient.prototype, "get").mockImplementation(async (url, opts) => {
      expect(opts?.headers).toMatchObject({
        Referer: "https://live.bilibili.com/",
        Origin: "https://live.bilibili.com",
      });
      const { pathname, searchParams } = new URL(url);
      if (pathname.endsWith("/room_init")) {
        expect(searchParams.get("id")).toBe("14");
        return {
          code: 0,
          data: { room_id: 46937, uid: 12345, live_status, encrypted, live_time: 1704067200 },
        };
      }
      if (pathname.endsWith("/get_info")) {
        expect(searchParams.get("id")).toBe("46937");
        return {
          code: 0,
          data: {
            title: "直播标题",
            user_cover: "cover_url",
            live_time: "2024-01-01 08:00:00",
          },
        };
      }
      if (pathname.endsWith("/Master/info")) {
        expect(searchParams.get("uid")).toBe("12345");
        return { code: 0, data: { info: { uname: "主播", face: "avatar_url" } } };
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    const info = await new BilibiliParser().getRoomInfo("14");

    expect(info).toEqual({
      platform: "bilibili",
      roomId: "14",
      living,
      title: "直播标题",
      owner: "主播",
      avatar: "avatar_url",
      cover: "cover_url",
      liveStartTime: new Date(1704067200000),
      area: "",
    });
    expect(get).toHaveBeenCalledTimes(3);
  });

  it("取流时保留直播站点请求头、自定义请求头和 Cookie", async () => {
    const get = vi.spyOn(HttpClient.prototype, "get").mockResolvedValue({
      code: 0,
      data: { playurl_info: { playurl: { stream: [] } } },
    });
    const parser = new BilibiliParser({ headers: { "User-Agent": "test" } });

    await parser.getStreams("14", { cookie: "SESSDATA=test" });

    expect(get.mock.calls[0][1]?.headers).toMatchObject({
      Referer: "https://live.bilibili.com/",
      Origin: "https://live.bilibili.com",
      "User-Agent": "test",
      Cookie: "SESSDATA=test",
    });
  });
});
