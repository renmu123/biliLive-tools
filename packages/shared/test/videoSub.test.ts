import { DatabaseSync } from "node:sqlite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "better-sqlite3";
import VideoSubModel from "../src/db/model/videoSub.js";
import VideoSubDataModel from "../src/db/model/videoSubData.js";
import VideoSubService from "../src/db/service/videoSubService.js";
import VideoSubDataService from "../src/db/service/videoSubDataService.js";
import videoSub from "../src/video/videoSub.js";

let db: DatabaseSync;
let subscriptions: VideoSubService;
let records: VideoSubDataService;
vi.mock("../src/db/index.js", () => ({
  get videoSubService() {
    return subscriptions;
  },
  get videoSubDataService() {
    return records;
  },
}));

const mocks = vi.hoisted(() => ({
  config: { subSavePath: "" },
  pathExists: vi.fn(),
  bili: {
    getUserInfo: vi.fn(),
    getSeriesInfo: vi.fn(),
    getSeriesVideos: vi.fn(),
    getSeasons: vi.fn(),
    getArchiveDetail: vi.fn(),
    getVideoSubtitles: vi.fn(),
    download: vi.fn(),
  },
  huya: { parseReplayList: vi.fn(), parseVideo: vi.fn(), download: vi.fn() },
  douyu: { getReplayList: vi.fn(), getVideos: vi.fn(), parseVideo: vi.fn() },
}));
vi.mock("../src/config.js", () => ({ appConfig: { data: { video: mocks.config } } }));
vi.mock("../src/task/bili.js", () => ({ default: mocks.bili }));
vi.mock("../src/video/huya.js", () => ({ default: mocks.huya }));
vi.mock("../src/video/douyu.js", () => ({ default: { download: vi.fn() } }));
vi.mock("douyu-api", () => ({ video: mocks.douyu }));
vi.mock("@bililive-tools/douyu-recorder", () => ({ provider: {} }));
vi.mock("../src/utils/index.js", () => ({ sleep: vi.fn() }));
vi.mock("../src/utils/log.js", () => ({ default: { error: vi.fn(), warn: vi.fn() } }));
vi.mock("fs-extra", () => ({ default: { ensureDir: vi.fn(), pathExists: mocks.pathExists } }));

const item = {
  name: "主播",
  platform: "huya" as const,
  subId: "123",
  roomId: "456",
  enable: true,
  options: { danma: false, sendWebhook: false, quality: "highest" },
};

beforeEach(() => {
  vi.resetAllMocks();
  db = new DatabaseSync(":memory:");
  const options = { db: db as unknown as Database };
  subscriptions = new VideoSubService({ videoSubModel: new VideoSubModel(options) });
  records = new VideoSubDataService({ videoSubDataModel: new VideoSubDataModel(options) });
  mocks.config.subSavePath = "";
  mocks.huya.parseVideo.mockResolvedValue({
    moment: { title: "录播", videoInfo: { definitions: [{ m3u8: "replay.m3u8" }] } },
  });
  mocks.huya.download.mockResolvedValue({
    on(event: string, callback: () => void) {
      if (event === "task-end") callback();
    },
  });
});

afterEach(() => db.close());

describe("B 站系列和合集订阅", () => {
  const url = "https://space.bilibili.com/1891335475/lists/5157111?type=series";
  const series = {
    ...item,
    name: "直播回放（小松绿Viridis）",
    platform: "bilibili_series" as const,
    roomId: "1891335475",
    subId: "5157111",
  };
  const page = (bvids: string[], total = bvids.length) => ({
    archives: bvids.map((bvid) => ({ bvid })),
    page: { total },
  });

  it("从系列链接解析 UP 主、系列 ID 和名称，忽略额外查询参数", async () => {
    mocks.bili.getSeriesInfo.mockResolvedValue({
      meta: { mid: 1891335475, series_id: 5157111, name: "直播回放" },
    });
    mocks.bili.getUserInfo.mockResolvedValue({ name: "小松绿Viridis" });
    expect(await videoSub.parse(url)).toEqual(series);
    expect(mocks.bili.getUserInfo).toHaveBeenCalledWith(1891335475);
    expect(mocks.bili.getSeriesInfo).toHaveBeenCalledWith(5157111);
    expect(await videoSub.parse(url.replace("?", "?spm_id_from=123&"))).toMatchObject({
      subId: "5157111",
    });
    await expect(videoSub.parse(url.replace("1891335475", "123"))).rejects.toThrow("不匹配");
    await expect(videoSub.parse(url.replace("series", "unknown"))).rejects.toThrow(
      "系列或合集链接",
    );
    await expect(videoSub.parse(url.replace("5157111", "abc"))).rejects.toThrow("系列或合集链接");
  });

  const seasonUrl = "https://space.bilibili.com/2132180406/lists/576913?type=season";
  const meta = { mid: 2132180406, season_id: 576913, name: "合集·翻唱" };
  const seasonParams = {
    mid: meta.mid,
    season_id: meta.season_id,
    sort_reverse: true,
    page_num: 1,
    page_size: 30,
  };

  it("解析合集名称及 UP 主，拒绝不匹配的 UID 或合集 ID", async () => {
    mocks.bili.getSeasons.mockResolvedValue({ meta, ...page([]) });
    mocks.bili.getUserInfo.mockResolvedValue({ name: "明前奶绿" });
    const result = await videoSub.parse(seasonUrl);
    expect(result).toEqual({
      ...item,
      platform: "bilibili_season",
      subId: "576913",
      roomId: "2132180406",
      name: "合集·翻唱（明前奶绿）",
    });
    expect(mocks.bili.getSeasons).toHaveBeenCalledExactlyOnceWith(seasonParams);
    expect(mocks.bili.getUserInfo).toHaveBeenCalledWith(meta.mid);
    const escapedUrl = seasonUrl.replace("https:", "https\\:") + "\u00a0";
    expect(await videoSub.parse(escapedUrl)).toEqual(result);
    await expect(videoSub.parse(seasonUrl.replace("2132180406", "123"))).rejects.toThrow("不匹配");
    await expect(videoSub.parse(seasonUrl.replace("576913", "123"))).rejects.toThrow("不匹配");
    expect(mocks.bili.getSeriesInfo).not.toHaveBeenCalled();
  });

  it("合集仅检查第一页，首次只记录，后续下载新投稿且与同 ID 系列独立去重", async () => {
    mocks.bili.getSeasons
      .mockResolvedValueOnce({ meta, ...page(["BV2", "BV1"], 60) })
      .mockResolvedValue({ meta, ...page(["BV3", "BV3", "BV2"], 61) });
    const season = {
      ...item,
      platform: "bilibili_season" as const,
      roomId: "2132180406",
      subId: "576913",
    };
    subscriptions.add({ ...series, subId: season.subId, enable: false });
    records.addBaseline({ platform: series.platform, subId: season.subId }, ["BV3"]);
    const id = videoSub.add(season);
    await videoSub.check(id);
    expect(mocks.bili.getSeasons).toHaveBeenCalledExactlyOnceWith(seasonParams);
    expect(mocks.bili.getArchiveDetail).not.toHaveBeenCalled();
    expect(mocks.bili.download).not.toHaveBeenCalled();
    expect(videoSub.getStatus().items.find((sub) => sub.id === id)).toMatchObject({
      recordedCount: 2,
      latestVideoId: "BV2",
    });
    mocks.config.subSavePath = "downloads";
    mocks.bili.getArchiveDetail.mockResolvedValue({
      View: { title: "新投稿", owner: { name: "明前奶绿" }, pages: [{ cid: 123 }] },
    });
    await videoSub.checkAll();
    await videoSub.check(id);
    expect(mocks.bili.getSeasons.mock.calls).toEqual([
      [seasonParams],
      [seasonParams],
      [seasonParams],
    ]);
    expect(mocks.bili.getSeriesVideos).not.toHaveBeenCalled();
    expect(mocks.bili.getUserInfo).not.toHaveBeenCalled();
    expect(mocks.bili.getArchiveDetail).toHaveBeenCalledExactlyOnceWith("BV3");
    expect(mocks.bili.getVideoSubtitles).not.toHaveBeenCalled();
    expect(mocks.bili.download).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ bvid: "BV3", cid: 123 }),
    );
    expect(videoSub.getStatus().items.find((sub) => sub.id === id)).toMatchObject({
      recordedCount: 3,
      latestVideoId: "BV3",
    });
  });

  it("系列按分 P 自动选择字幕，优先中文，没有字幕时仍下载视频", async () => {
    mocks.bili.getSeriesVideos
      .mockResolvedValueOnce(page(["BV1"]))
      .mockResolvedValue(page(["BV2", "BV1"]));
    const id = videoSub.add({ ...series, options: { ...series.options, subtitleLang: "auto" } });
    await videoSub.check(id);
    expect(mocks.bili.getVideoSubtitles).not.toHaveBeenCalled();
    mocks.config.subSavePath = "downloads";
    const cids = [11, 12, 13, 14, 15];
    mocks.bili.getArchiveDetail.mockResolvedValue({
      View: { title: "回放", pages: cids.map((cid) => ({ cid })) },
    });
    mocks.bili.getVideoSubtitles.mockResolvedValue(
      new Map([
        [11, [{ value: "en" }, { value: "ai-zh" }, { value: "zh-CN" }]],
        [12, [{ value: "en" }, { value: "ai-zh" }]],
        [13, [{ value: "ja" }]],
        [14, []],
      ]),
    );
    await videoSub.checkAll();
    expect(mocks.bili.getVideoSubtitles).toHaveBeenCalledExactlyOnceWith("BV2", cids);
    expect(mocks.bili.download.mock.calls.map(([options]) => options.subtitleLang)).toEqual([
      "zh-CN",
      "ai-zh",
      "ja",
      undefined,
      undefined,
    ]);
  });

  it("合集编辑后仅为匹配指定语言的分 P 下载字幕，保留弹幕设置", async () => {
    mocks.bili.getSeasons.mockResolvedValueOnce(page([])).mockResolvedValue(page(["BV1"]));
    const id = videoSub.add({ ...series, platform: "bilibili_season" });
    await videoSub.check(id);
    const saved = videoSub.list()[0];
    videoSub.update({ ...saved, options: { ...saved.options, danma: true, subtitleLang: "en" } });
    mocks.config.subSavePath = "downloads";
    mocks.bili.getArchiveDetail.mockResolvedValue({
      View: { title: "投稿", pages: [{ cid: 1 }, { cid: 2 }, { cid: 3 }] },
    });
    mocks.pathExists.mockResolvedValueOnce(true);
    mocks.bili.getVideoSubtitles.mockResolvedValue(
      new Map([
        [2, [{ value: "zh-CN" }, { value: "en" }]],
        [3, [{ value: "zh-CN" }]],
      ]),
    );
    await videoSub.check(id);
    expect(mocks.bili.getVideoSubtitles).toHaveBeenCalledExactlyOnceWith("BV1", [2, 3]);
    expect(
      mocks.bili.download.mock.calls.map(([options]) => [
        options.cid,
        options.danmu,
        options.subtitleLang,
      ]),
    ).toEqual([
      [2, "xml", "en"],
      [3, "xml", undefined],
    ]);
  });

  it("获取字幕列表失败时继续下载视频", async () => {
    mocks.bili.getSeriesVideos.mockResolvedValueOnce(page([])).mockResolvedValue(page(["BV1"]));
    const id = videoSub.add({ ...series, options: { ...series.options, subtitleLang: "auto" } });
    await videoSub.check(id);
    mocks.config.subSavePath = "downloads";
    mocks.bili.getArchiveDetail.mockResolvedValue({ View: { title: "回放", pages: [{ cid: 1 }] } });
    mocks.bili.getVideoSubtitles.mockRejectedValue(new Error("字幕不可用"));
    await videoSub.check(id);
    expect(mocks.bili.download).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ cid: 1, subtitleLang: undefined }),
    );
  });

  it("解析时查不到昵称则使用 UID，后续检查不再查询昵称", async () => {
    mocks.bili.getSeriesInfo.mockResolvedValue({
      meta: { mid: 1891335475, series_id: 5157111, name: "直播回放" },
    });
    mocks.bili.getUserInfo.mockRejectedValueOnce(new Error("网络错误"));
    const parsed = await videoSub.parse(url);
    expect(parsed.name).toBe("直播回放（UID 1891335475）");
    mocks.bili.getSeriesVideos.mockResolvedValue(page([]));
    const id = videoSub.add(parsed);
    await videoSub.check(id);
    mocks.config.subSavePath = "downloads";
    await videoSub.checkAll();
    expect(videoSub.list()[0].name).toBe(parsed.name);
    expect(mocks.bili.getUserInfo).toHaveBeenCalledTimes(1);
  });

  it("手动检查旧订阅时保留原名称，不查询昵称", async () => {
    mocks.bili.getSeriesVideos.mockResolvedValue(page([]));
    const id = Number(subscriptions.add({ ...series, name: "直播回放", enable: false }));
    await videoSub.check(id);
    expect(videoSub.list()[0].name).toBe("直播回放");
    expect(mocks.bili.getUserInfo).not.toHaveBeenCalled();
  });

  it("首次和后续检查都只请求第一页，按 BV 号去重并下载新投稿的所有分 P", async () => {
    const first = Array.from({ length: 30 }, (_, i) => `BV${31 - i}`);
    mocks.bili.getSeriesVideos
      .mockResolvedValueOnce(page(first, 119))
      .mockResolvedValue(page(["BV32", "BV32", ...first.slice(0, 28)], 120));
    const id = videoSub.add({
      ...series,
      options: { ...series.options, quality: "80", danma: true },
    });
    await videoSub.check(id);
    expect(mocks.bili.getSeriesVideos).toHaveBeenCalledExactlyOnceWith({
      mid: 1891335475,
      series_id: 5157111,
      pn: 1,
      ps: 30,
      sort: "desc",
      only_normal: true,
    });
    expect(videoSub.getStatus().items[0]).toMatchObject({
      recordedCount: 30,
      latestVideoId: "BV31",
    });
    expect(mocks.bili.getArchiveDetail).not.toHaveBeenCalled();
    expect(mocks.bili.download).not.toHaveBeenCalled();

    mocks.config.subSavePath = "downloads";
    mocks.bili.getArchiveDetail.mockResolvedValue({
      View: { title: "回放", owner: { name: "主播" }, pages: [{ cid: 12 }, { cid: 13 }] },
    });
    await videoSub.checkAll();
    await videoSub.check(id);
    expect(mocks.bili.getSeriesVideos.mock.calls.map(([params]) => params.pn)).toEqual([1, 1, 1]);
    expect(mocks.bili.getArchiveDetail).toHaveBeenCalledExactlyOnceWith("BV32");
    expect(mocks.bili.download).toHaveBeenCalledTimes(2);
    for (const [index, cid] of [12, 13].entries()) {
      expect(mocks.bili.download).toHaveBeenNthCalledWith(index + 1, {
        bvid: "BV32",
        cid,
        output: expect.stringContaining(`回放 [BV32]-P${index + 1}.mp4`),
        qn: 80,
        danmu: "xml",
        override: false,
        waitForCompletion: true,
      });
    }
    expect(videoSub.getStatus().items[0]).toMatchObject({
      recordedCount: 31,
      latestVideoId: "BV32",
    });
  });

  it("首页请求失败不写入基线，重试仍然只记录", async () => {
    mocks.bili.getSeriesVideos
      .mockRejectedValueOnce(new Error("首页请求失败"))
      .mockResolvedValueOnce(page(["BV2", "BV1"]));
    const id = videoSub.add(series);
    await expect(videoSub.check(id)).rejects.toThrow("首页请求失败");
    expect(videoSub.list()[0].lastRunTime).toBe(0);
    expect(videoSub.getStatus().items[0].recordedCount).toBe(0);
    await videoSub.check(id);
    expect(videoSub.getStatus().items[0].recordedCount).toBe(2);
    expect(mocks.bili.download).not.toHaveBeenCalled();
  });

  it("一条投稿无法解析时仍处理其他新增投稿", async () => {
    mocks.bili.getSeriesVideos
      .mockResolvedValueOnce(page([]))
      .mockResolvedValue(page(["BV2", "BV1"]));
    const id = videoSub.add(series);
    await videoSub.check(id);
    mocks.config.subSavePath = "downloads";
    mocks.bili.getArchiveDetail.mockRejectedValueOnce(new Error("不可用")).mockResolvedValue({
      View: { title: "回放", owner: { name: "主播" }, pages: [{ cid: 2 }] },
    });
    await expect(videoSub.check(id)).rejects.toThrow("BV1 不可用");
    expect(videoSub.getStatus().items[0]).toMatchObject({
      recordedCount: 1,
      latestVideoId: "BV2",
      lastResult: "error",
    });
    expect(mocks.bili.download).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ bvid: "BV2" }),
    );
  });

  it("下载失败保留重试机会并跳过已保存的分 P", async () => {
    mocks.bili.getSeriesVideos.mockResolvedValueOnce(page([])).mockResolvedValue(page(["BV1"]));
    const id = videoSub.add(series);
    await videoSub.check(id);
    mocks.config.subSavePath = "downloads";
    mocks.bili.getArchiveDetail.mockResolvedValue({
      View: { title: "回放", owner: { name: "主播" }, pages: [{ cid: 1 }, { cid: 2 }] },
    });
    mocks.bili.download.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("下载失败"));
    await expect(videoSub.check(id)).rejects.toThrow("下载失败");
    expect(videoSub.getStatus().items[0].recordedCount).toBe(0);
    mocks.pathExists.mockResolvedValueOnce(true);
    await videoSub.check(id);
    expect(mocks.bili.download).toHaveBeenCalledTimes(3);
    expect(mocks.bili.download).toHaveBeenLastCalledWith(
      expect.objectContaining({ cid: 2, qn: undefined, danmu: "none" }),
    );
    expect(videoSub.getStatus().items[0].recordedCount).toBe(1);
  });
});

describe("录播订阅基线", () => {
  it("关闭自动监听且未设置目录时，添加后仍立即记录虎牙最新录播，后续只下载新增录播", async () => {
    mocks.huya.parseReplayList.mockResolvedValue([{ vid: 2 }, { vid: 1 }]);
    const id = videoSub.add({ ...item, enable: false });
    await vi.waitFor(() => expect(videoSub.list()[0].lastRunTime).toBeGreaterThan(0));
    expect(videoSub.getStatus().items[0]).toMatchObject({
      lastResult: "success",
      recordedCount: 1,
      latestVideoId: "2",
    });
    expect(mocks.huya.parseVideo).not.toHaveBeenCalled();
    expect(mocks.huya.download).not.toHaveBeenCalled();

    mocks.config.subSavePath = "downloads";
    await videoSub.check(id);
    mocks.huya.parseReplayList.mockResolvedValue([{ vid: 3 }, { vid: 2 }]);
    await videoSub.check(id);
    await videoSub.check(id);
    expect(mocks.huya.parseVideo).toHaveBeenCalledExactlyOnceWith("3");
    expect(mocks.huya.download).toHaveBeenCalledTimes(1);
  });

  it("斗鱼首次检查记录去重后的全部分段，并与同时触发的手动检查共用一次请求", async () => {
    mocks.config.subSavePath = "downloads";
    mocks.douyu.getReplayList.mockResolvedValue({ list: [{ video_list: [{ hash_id: "a" }] }] });
    mocks.douyu.getVideos.mockResolvedValue({
      list: [{ hash_id: "a" }, { hash_id: "b" }, { hash_id: "a" }],
    });
    const id = videoSub.add({ ...item, platform: "douyu" });
    expect(videoSub.getStatus().items[0].running).toBe(true);
    await videoSub.check(id);
    expect(mocks.douyu.getReplayList).toHaveBeenCalledTimes(1);
    expect(videoSub.getStatus().items[0].recordedCount).toBe(2);
    await videoSub.checkAll();
    expect(mocks.douyu.parseVideo).not.toHaveBeenCalled();
  });

  it("首次列表为空也完成初始化，下次扫描下载第一条录播", async () => {
    mocks.huya.parseReplayList.mockResolvedValueOnce([]).mockResolvedValue([{ vid: 1 }]);
    const id = videoSub.add(item);
    await videoSub.check(id);
    expect(videoSub.list()[0].lastRunTime).toBeGreaterThan(0);
    mocks.config.subSavePath = "downloads";
    await videoSub.checkAll();
    expect(mocks.huya.parseVideo).toHaveBeenCalledExactlyOnceWith("1");
    expect(mocks.huya.download).toHaveBeenCalledTimes(1);
  });

  it("首次请求失败时保留订阅，下次扫描重试基线且不下载", async () => {
    mocks.huya.parseReplayList
      .mockRejectedValueOnce(new Error("网络错误"))
      .mockResolvedValue([{ vid: 1 }]);
    videoSub.add(item);
    await vi.waitFor(() => expect(videoSub.getStatus().items[0].lastResult).toBe("error"));
    expect(videoSub.list()[0].lastRunTime).toBe(0);
    await videoSub.checkAll();
    expect(videoSub.getStatus().items[0]).toMatchObject({
      lastResult: "success",
      lastError: null,
      recordedCount: 1,
    });
    expect(mocks.huya.parseVideo).not.toHaveBeenCalled();
  });

  it("没有下载目录时，全局扫描仍能为其他订阅建立基线", async () => {
    mocks.huya.parseReplayList.mockResolvedValue([{ vid: 1 }]);
    const id = videoSub.add(item);
    await videoSub.check(id);
    subscriptions.add({ ...item, subId: "789" });
    await videoSub.checkAll();
    expect(mocks.huya.parseReplayList).toHaveBeenCalledTimes(2);
    expect(mocks.huya.parseReplayList).toHaveBeenLastCalledWith("789");
    expect(videoSub.list().every((sub) => sub.lastRunTime > 0)).toBe(true);
    expect(mocks.huya.download).not.toHaveBeenCalled();
    expect(() => videoSub.startCheckAll()).toThrow("请先设置下载路径");
  });
});
