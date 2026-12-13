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
  huya: { parseReplayList: vi.fn(), parseVideo: vi.fn(), download: vi.fn() },
  douyu: { getReplayList: vi.fn(), getVideos: vi.fn(), parseVideo: vi.fn() },
}));
vi.mock("../src/config.js", () => ({ appConfig: { data: { video: mocks.config } } }));
vi.mock("../src/video/huya.js", () => ({ default: mocks.huya }));
vi.mock("../src/video/douyu.js", () => ({ default: { download: vi.fn() } }));
vi.mock("douyu-api", () => ({ video: mocks.douyu }));
vi.mock("@bililive-tools/douyu-recorder", () => ({ provider: {} }));
vi.mock("../src/utils/index.js", () => ({ sleep: vi.fn() }));
vi.mock("../src/utils/log.js", () => ({ default: { error: vi.fn() } }));
vi.mock("fs-extra", () => ({ default: { ensureDir: vi.fn() } }));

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
