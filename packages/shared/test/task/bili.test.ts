import EventEmitter from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Reply } from "@renmu/bili-api";

vi.mock("@renmu/bili-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@renmu/bili-api")>()),
  WebVideoUploader: class {
    emitter = new EventEmitter();
  },
}));

vi.mock("../../src/task/video.js", () => ({
  getBinPath: vi.fn(),
  pasrseMetadata: vi.fn(),
}));

import { appConfig, container } from "../../src/index.js";
import { APP_DEFAULT_CONFIG } from "../../src/enum.js";
import { biliApi, preFormatOptions } from "../../src/task/bili.js";
import BiliCheckQueue from "../../src/task/BiliCheckQueue.js";
import { taskQueue } from "../../src/task/task.js";
import { pasrseMetadata } from "../../src/task/video.js";
import * as utils from "../../src/utils/index.js";

import type { BiliupConfig } from "@biliLive-tools/types";

const createConfig = (overrides: Partial<BiliupConfig> = {}): BiliupConfig => ({
  title: "{{title}}",
  partTitleTemplate: "P{{index}}-{{title}}-{{filename}}",
  desc: "{{user}}-{{roomId}}-{{filename}}",
  dolby: 0,
  hires: 0,
  copyright: 2,
  tag: ["test"],
  tid: 171,
  ...overrides,
});

describe("稿件审核回调", () => {
  let queue: BiliCheckQueue;

  beforeEach(() => {
    queue = new BiliCheckQueue({ appConfig });
    vi.spyOn(container, "resolve").mockReturnValue(queue);
    vi.spyOn(appConfig, "getAll").mockReturnValue(APP_DEFAULT_CONFIG);
    vi.spyOn(appConfig, "get").mockReturnValue(undefined);
    vi.spyOn(taskQueue, "addTask").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("新稿件通过时，不删除其他稿件的追加分 P 或提前触发其 Webhook 回调", async () => {
    const trash = vi.spyOn(utils, "trashItem").mockResolvedValue(undefined);
    const config = createConfig({ title: "测试", copyright: 1, desc: "", partTitleTemplate: "" });
    const options = { afterUploadDeletAction: "deleteAfterCheck" } as const;
    const first = await biliApi.addMedia(["a.mp4"], config, 0, options);
    const second = await biliApi.editMedia(2, ["b.mp4"], config, 0, options);
    const checkCallback = vi.fn();
    const webhook = await biliApi.editMedia(2, ["c.mp4"], config, 0, {
      forceCheck: true,
      checkCallback,
    });
    await first.callback.onEnd?.({ aid: 1, bvid: "BV1" }, new Set(["a.mp4"]));
    await second.callback.onEnd?.({ aid: 2, bvid: "BV2" }, new Set(["b.mp4"]));
    await webhook.callback.onEnd?.({ aid: 2, bvid: "BV2" }, new Set(["c.mp4"]));

    const archives = (state: number) =>
      ({
        arc_audits: [
          { Archive: { aid: 1, state: 0, title: "A" } },
          { Archive: { aid: 2, state, title: "B" } },
        ],
      }) as Awaited<ReturnType<typeof biliApi.getArchives>>;
    vi.spyOn(biliApi, "getArchives")
      .mockResolvedValueOnce(archives(-30))
      .mockResolvedValue(archives(0));

    await queue.check();
    expect(trash).toHaveBeenCalledExactlyOnceWith("a.mp4");
    expect(checkCallback).not.toHaveBeenCalled();
    await queue.check();
    expect(trash.mock.calls).toEqual([["a.mp4"], ["b.mp4"]]);
    expect(checkCallback).toHaveBeenCalledExactlyOnceWith("completed");
    expect(queue.eventNames()).toHaveLength(0);
  });

  it.each(["新投稿", "续传"])("%s审核通过后保留已取消的成片和后来追加的文件", async (mode) => {
    const trash = vi.spyOn(utils, "trashItem").mockResolvedValue(undefined);
    const config = createConfig({ title: "测试", copyright: 1, desc: "", partTitleTemplate: "" });
    const options = { afterUploadDeletAction: "deleteAfterCheck" } as const;
    const task =
      mode === "新投稿"
        ? await biliApi.addMedia(["burned.mp4"], config, 0, options)
        : await biliApi.editMedia(1, ["burned.mp4"], config, 0, options);

    await task.callback.onEnd?.({ aid: 1, bvid: "BV1" }, new Set(["extra.mp4"]));
    queue.emit("update:1", "completed", { aid: 1, title: "测试", state: 0, state_desc: "通过" });
    expect(trash).not.toHaveBeenCalled();
  });

  it("成片提交后等待审核，审核未通过时保留文件", async () => {
    const trash = vi.spyOn(utils, "trashItem").mockResolvedValue(undefined);
    const task = await biliApi.addMedia(["burned.mp4"], createConfig(), 0, {
      afterUploadDeletAction: "deleteAfterCheck",
    });
    await task.callback.onEnd?.({ aid: 1, bvid: "BV1" }, new Set(["burned.mp4"]));
    expect(trash).not.toHaveBeenCalled();
    expect(
      queue.emit("update:1", "error", { aid: 1, title: "测试", state: -2, state_desc: "退回" }),
    ).toBe(true);
    expect(trash).not.toHaveBeenCalled();
  });

  it.each([false, undefined, true])("仅在开启置顶时置顶评论，commentTop=%s", async (commentTop) => {
    vi.useFakeTimers();
    const add = vi.spyOn(Reply.prototype, "add").mockResolvedValue({
      rpid: 456,
    } as Awaited<ReturnType<Reply["add"]>>);
    const top = vi.spyOn(Reply.prototype, "top").mockResolvedValue({});

    const config = createConfig({ autoComment: true, comment: "测试评论", commentTop });
    const task = await biliApi.addMedia([], config, 0);
    await task.callback.onEnd?.({ aid: 123, bvid: "BV123" }, new Set());
    queue.emit("update:123", "completed", {
      aid: 123,
      title: "测试",
      state: 0,
      state_desc: "通过",
    });

    await vi.advanceTimersByTimeAsync(4999);
    expect(add).toHaveBeenCalledWith({ oid: 123, type: 1, message: "测试评论", plat: 1 });
    expect(top).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(top).toHaveBeenCalledTimes(commentTop ? 1 : 0);
    if (commentTop) {
      expect(top).toHaveBeenCalledWith({ oid: 123, type: 1, action: 1, rpid: 456 });
    }
  });
});

describe("preFormatOptions", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it.each([undefined, "", "   ", "{{mediaTitle}}"])(
    "合集标题模板为 %s 时，无元数据也使用视频标题",
    async (seasonTitleTemplate) => {
      const config = createConfig({
        title: "手动视频标题",
        copyright: 1,
        desc: "",
        partTitleTemplate: "",
        seasonId: 123,
        seasonTitleTemplate,
      });
      const result = await preFormatOptions(config, ["C:/videos/part.mp4"]);
      expect(result.options.seasonTitleTemplate).toBe("手动视频标题");
      expect(pasrseMetadata).not.toHaveBeenCalled();
      expect(config.seasonTitleTemplate).toBe(seasonTitleTemplate);
    },
  );

  it.each([
    ["{{mediaTitle}}", "主播A-直播标题"],
    ["{{user}}-{{mediaTitle}}-{{filename}}", "主播A-主播A-直播标题-part"],
    ["<%= user %>-<%= mediaTitle %>-<%= roomId %>", "主播A-主播A-直播标题-1000"],
  ])("合集标题模板 %s 使用最终视频标题和直播元数据", async (template, expected) => {
    const result = await preFormatOptions(
      createConfig({ title: "{{user}}-{{title}}", seasonId: 123, seasonTitleTemplate: template }),
      [
        {
          path: "C:/videos/part.mp4",
          meta: {
            title: "直播标题",
            username: "主播A",
            roomId: "1000",
            startTimestamp: 1710000000,
            platform: "bilibili",
          },
        },
      ],
    );
    expect(result.options.title).toBe("主播A-直播标题");
    expect(result.options.seasonTitleTemplate).toBe(expected);
    expect(pasrseMetadata).not.toHaveBeenCalled();
  });

  it("只有合集标题需要元数据时仍解析首个文件", async () => {
    vi.mocked(pasrseMetadata).mockResolvedValue({
      title: "直播标题",
      username: "主播A",
      roomId: "1000",
      startTimestamp: 1710000000,
      platform: "bilibili",
    });
    const result = await preFormatOptions(
      createConfig({
        title: "固定标题",
        copyright: 1,
        desc: "",
        partTitleTemplate: "",
        seasonId: 123,
        seasonTitleTemplate: "{{user}}-{{mediaTitle}}",
      }),
      ["C:/videos/part.mp4"],
    );
    expect(result.options.seasonTitleTemplate).toBe("主播A-固定标题");
    expect(pasrseMetadata).toHaveBeenCalledTimes(1);
  });

  it("没有选择合集时不为合集标题解析元数据", async () => {
    await preFormatOptions(
      createConfig({
        title: "固定标题",
        copyright: 1,
        desc: "",
        partTitleTemplate: "",
        seasonTitleTemplate: "{{user}}-{{mediaTitle}}",
      }),
      ["C:/videos/part.mp4"],
    );
    expect(pasrseMetadata).not.toHaveBeenCalled();
  });

  it("存在 meta 时不再调用 pasrseMetadata", async () => {
    const result = await preFormatOptions(createConfig(), [
      {
        path: "C:/videos/part-1.mp4",
        meta: {
          title: "直播标题",
          username: "主播A",
          roomId: "1000",
          startTimestamp: 1710000000,
          platform: "bilibili",
        },
      },
      {
        path: "C:/videos/part-2.mp4",
        meta: {
          title: "直播标题2",
          username: "主播B",
          roomId: "2000",
          startTimestamp: 1710003600,
          platform: "douyu",
        },
      },
    ]);

    expect(pasrseMetadata).not.toHaveBeenCalled();
    expect(result.options.title).toBe("直播标题");
    expect(result.options.desc).toBe("主播A-1000-part-1");
    expect(result.options.source).toBe("https://live.bilibili.com/1000");
    expect(result.videos).toEqual([
      { path: "C:/videos/part-1.mp4", title: "P1-直播标题-part-1" },
      { path: "C:/videos/part-2.mp4", title: "P2-直播标题2-part-2" },
    ]);
  });

  it("缺少 meta 时仍会调用 pasrseMetadata", async () => {
    vi.mocked(pasrseMetadata).mockResolvedValue({
      title: "解析标题",
      username: "解析主播",
      roomId: "3000",
      startTimestamp: 1710007200,
      platform: "douyin",
    });

    const result = await preFormatOptions(createConfig(), ["C:/videos/only-part.mp4"]);

    expect(pasrseMetadata).toHaveBeenCalledWith({
      videoFilePath: "C:/videos/only-part.mp4",
    });
    expect(result.options.title).toBe("解析标题");
    expect(result.options.desc).toBe("解析主播-3000-only-part");
    expect(result.options.source).toBe("https://live.douyin.com/3000");
    expect(result.videos).toEqual([
      { path: "C:/videos/only-part.mp4", title: "P1-解析标题-only-part" },
    ]);
  });

  it("纯 ejs 模板缺少 meta 时仍会调用 pasrseMetadata", async () => {
    vi.mocked(pasrseMetadata).mockResolvedValue({
      title: "解析标题",
      username: "解析主播",
      roomId: "3000",
      startTimestamp: 1710007200,
      platform: "douyin",
    });

    const result = await preFormatOptions(
      createConfig({
        title: "<%= title %>",
        desc: "<%= user %>-<%= roomId %>-<%= filename %>",
        partTitleTemplate: "P<%= index %>-<%= title %>-<%= filename %>",
      }),
      ["C:/videos/only-part.mp4"],
    );

    expect(pasrseMetadata).toHaveBeenCalledWith({
      videoFilePath: "C:/videos/only-part.mp4",
    });
    expect(result.options.title).toBe("解析标题");
    expect(result.options.desc).toBe("解析主播-3000-only-part");
    expect(result.options.source).toBe("https://live.douyin.com/3000");
    expect(result.videos).toEqual([
      { path: "C:/videos/only-part.mp4", title: "P1-解析标题-only-part" },
    ]);
  });

  it("只有缺少 meta 的文件才会继续解析", async () => {
    vi.mocked(pasrseMetadata).mockResolvedValueOnce({
      title: "第二段标题",
      username: "主播C",
      roomId: "4000",
      startTimestamp: 1710010800,
      platform: "huya",
    });

    const result = await preFormatOptions(createConfig({ title: "固定标题" }), [
      {
        path: "C:/videos/part-1.mp4",
        meta: {
          title: "第一段标题",
          username: "主播A",
          roomId: "1000",
          startTimestamp: 1710000000,
          platform: "bilibili",
        },
      },
      {
        path: "C:/videos/part-2.mp4",
      },
    ]);

    expect(pasrseMetadata).toHaveBeenCalledWith({
      videoFilePath: "C:/videos/part-2.mp4",
    });
    expect(result.options.title).toBe("固定标题");
    expect(result.videos).toEqual([
      { path: "C:/videos/part-1.mp4", title: "P1-第一段标题-part-1" },
      { path: "C:/videos/part-2.mp4", title: "P2-第二段标题-part-2" },
    ]);
  });

  it("存在 meta.index 时优先使用该索引格式化分P标题", async () => {
    const result = await preFormatOptions(createConfig({ title: "固定标题" }), [
      {
        path: "C:/videos/part-1.mp4",
        meta: {
          index: 5,
          title: "第一段标题",
          username: "主播A",
          roomId: "1000",
          startTimestamp: 1710000000,
          platform: "bilibili",
        },
      },
    ]);

    expect(pasrseMetadata).not.toHaveBeenCalled();
    expect(result.videos).toEqual([
      { path: "C:/videos/part-1.mp4", title: "P5-第一段标题-part-1" },
    ]);
  });

  it("支持纯 ejs 模板格式化标题、简介和分P标题", async () => {
    const result = await preFormatOptions(
      createConfig({
        title: "<%= user %>-<%= title %>-<%= roomId %>",
        desc: "<%= filename %>-<%= time.getFullYear() %>",
        partTitleTemplate: "P<%= index %>-<%= hasDanmaStr %>-<%= filename %>",
      }),
      [
        {
          path: "C:/videos/part-1-弹幕版.mp4",
          meta: {
            index: 9,
            title: "直播标题",
            username: "主播A",
            roomId: "1000",
            startTimestamp: 1710000000,
            platform: "bilibili",
          },
        },
      ],
    );

    expect(pasrseMetadata).not.toHaveBeenCalled();
    expect(result.options.title).toBe("主播A-直播标题-1000");
    expect(result.options.desc).toBe("part-1-弹幕版-2024");
    expect(result.videos).toEqual([
      { path: "C:/videos/part-1-弹幕版.mp4", title: "P9-弹幕版-part-1-弹幕版" },
    ]);
  });
});
