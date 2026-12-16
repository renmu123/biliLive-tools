import axios from "axios";
import { Client } from "@renmu/bili-api";
import { afterEach, describe, expect, it, vi } from "vitest";
import biliApi from "@biliLive-tools/shared/task/bili.js";
import { appConfig } from "@biliLive-tools/shared/config.js";
import router from "../src/routes/video.js";

const handler = router.stack.find((route) => route.path === "/video/parse")!.stack[0];

async function parse(url: string) {
  const ctx = { request: { body: { url } }, body: undefined } as any;
  await handler(ctx, async () => {});
  return ctx.body;
}

describe("POST /video/parse B 站短链接", () => {
  afterEach(() => vi.restoreAllMocks());

  const bvid = "BV1V8C9zeEZ8";
  it.each([
    [bvid, { bvid }, "https://bili2233.cn/id7bDn3"],
    ["av170001", { aid: 170001 }, "https://b23.tv/abc"],
  ] as const)("解析 %s 并使用 BV 号获取清晰度和字幕", async (id, params, shortURL) => {
    vi.spyOn(axios, "get").mockResolvedValue({
      headers: { location: `https://www.bilibili.com/video/${id}/?p=2` },
    });
    vi.spyOn(appConfig, "get").mockReturnValue(undefined);
    const detail = vi.spyOn(Object.getPrototypeOf(new Client().video), "detail").mockResolvedValue({
      View: {
        bvid,
        title: "视频",
        pages: [
          { cid: 1, part: "上" },
          { cid: 2, part: "下" },
        ],
      },
    });
    vi.spyOn(biliApi, "getPlayUrl").mockResolvedValue({ support_formats: [] } as any);
    vi.spyOn(biliApi, "getVideoSubtitles").mockResolvedValue(new Map());

    const result = await parse(`【视频-哔哩哔哩】 ${shortURL}`);
    expect(axios.get).toHaveBeenCalledWith(shortURL, expect.any(Object));
    expect(detail).toHaveBeenCalledWith(params);
    expect(biliApi.getPlayUrl).toHaveBeenCalledWith(bvid, 1);
    expect(biliApi.getVideoSubtitles).toHaveBeenCalledWith(bvid, [1, 2]);
    expect(result).toMatchObject({
      platform: "bilibili",
      videoId: bvid,
      parts: [
        { partId: "1", extra: { bvid } },
        { partId: "2", extra: { bvid } },
      ],
    });
  });

  it("直播间短链接走直播录像下载流程", async () => {
    vi.spyOn(axios, "get").mockResolvedValue({
      headers: { location: "https://live.bilibili.com/42?foo=1" },
    });
    vi.spyOn(biliApi, "getRoomInfo").mockResolvedValue({ uid: 123 } as any);
    vi.spyOn(biliApi, "getSliceList").mockResolvedValue({ replay_info: [] } as any);
    expect(await parse("https://b23.tv/abc")).toMatchObject({
      platform: "bilibiliLive",
      videoId: "42",
    });
    expect(biliApi.getRoomInfo).toHaveBeenCalledWith(42);
    expect(biliApi.getSliceList).toHaveBeenCalledWith(123);
  });
});
