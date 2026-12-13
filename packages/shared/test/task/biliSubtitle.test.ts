import EventEmitter, { once } from "node:events";
import os from "node:os";
import path from "node:path";
import fs from "fs-extra";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Client } from "@renmu/bili-api";
import { appConfig } from "../../src/config.js";
import { biliApi } from "../../src/task/bili.js";
import { taskQueue } from "../../src/task/task.js";

const auth = vi.hoisted(() => ({ loggedIn: true }));
vi.mock("@renmu/bili-api", async (importOriginal) => {
  const api = await importOriginal<typeof import("@renmu/bili-api")>();
  return {
    ...api,
    Client: class extends api.Client {
      constructor() {
        super();
        if (auth.loggedIn) this.auth.setAuth({ SESSDATA: "session", bili_jct: "csrf" }, 123);
      }
    },
  };
});

describe("B 站视频字幕", () => {
  const video = Object.getPrototypeOf(new Client().video);
  const bvid = "BV1xx411c7mD";
  const tracks = [
    { lan: "en", lan_doc: "英语", subtitle_url: "//example.com/en" },
    { lan: "zh-CN", lan_doc: "中文", subtitle_url: "//example.com/zh", id: 9007199254740993n },
  ];
  let dir: string;
  let output: string;
  let srt: string;

  beforeEach(async () => {
    auth.loggedIn = true;
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "bili-subtitle-"));
    output = path.join(dir, "视频.01.mp4");
    srt = path.join(dir, "视频.01.srt");
    vi.spyOn(appConfig, "get").mockImplementation((key) =>
      key === "cacheFolder" ? dir : undefined,
    );
    vi.spyOn(appConfig, "getAll").mockReturnValue({ customExecPath: true } as any);
    vi.spyOn(video, "playerInfo").mockResolvedValue({ subtitle: { subtitles: tracks } });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({
          body: [{ from: 0, to: 1, content: "测试字幕" }],
        }),
      ),
    );
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    await fs.remove(dir);
  });

  it("按 cid 解析字幕，单个分 P 失败或没有字幕不影响其他分 P", async () => {
    video.playerInfo
      .mockRejectedValueOnce(new Error("解析失败"))
      .mockResolvedValueOnce({ subtitle: null });
    const result = await biliApi.getVideoSubtitles(bvid, [1, 2, 3]);
    expect(video.playerInfo).toHaveBeenCalledWith({ bvid, cid: 3 });
    expect(result.has(1)).toBe(false);
    expect(result.get(2)).toEqual([]);
    expect(result.get(3)).toEqual([
      { value: "en", label: "英语" },
      { value: "zh-CN", label: "中文" },
    ]);
  });

  it("未登录时跳过字幕查询", async () => {
    auth.loggedIn = false;
    expect((await biliApi.getVideoSubtitles(bvid, [1])).size).toBe(0);
    expect(video.playerInfo).not.toHaveBeenCalled();
  });

  async function queueDownload(
    subtitleLang?: string,
    override = false,
    danmu: "none" | "xml" = "none",
  ) {
    const emitter = new EventEmitter();
    vi.spyOn(video, "dashDownload").mockResolvedValue({ emitter, start: vi.fn() });
    const add = vi.spyOn(taskQueue, "addTask").mockImplementation(() => {});
    await biliApi.download({ bvid, cid: 3, output, subtitleLang, override, danmu });
    const task = add.mock.calls[0][0];
    task.exec();
    return { task, emitter };
  }

  it.each(["completed", "error", "cancel"])("订阅下载等待任务结果：%s", async (event) => {
    const emitter = new EventEmitter();
    vi.spyOn(video, "dashDownload").mockResolvedValue({ emitter, start: vi.fn(), cancel: vi.fn() });
    const add = vi.spyOn(taskQueue, "addTask").mockImplementation((task) => task.exec());
    const result = biliApi.download({ bvid, cid: 3, output, waitForCompletion: true });
    const settled = vi.fn();
    void result.then(settled, settled);
    await vi.waitFor(() => expect(add).toHaveBeenCalledOnce());
    expect(settled).not.toHaveBeenCalled();
    const task = add.mock.calls[0][0];
    if (event === "completed") {
      emitter.emit("completed", output);
      await expect(result).resolves.toEqual({ taskId: task.taskId });
    } else if (event === "error") {
      emitter.emit("error", "下载失败");
      await expect(result).rejects.toThrow("下载失败");
    } else {
      task.kill();
      await expect(result).rejects.toThrow("任务取消");
    }
  });

  it("下载指定语言并在同名 SRT 写入后完成任务", async () => {
    const { task, emitter } = await queueDownload("zh-CN", true);
    await fs.writeFile(srt, "旧字幕");
    const completed = once(task.emitter, "task-end");
    emitter.emit("completed", output);
    expect(task.status).toBe("running");
    await completed;
    expect(video.playerInfo).toHaveBeenCalledWith(expect.objectContaining({ bvid, cid: 3 }));
    expect(fetch).toHaveBeenCalledWith("https://example.com/zh", expect.anything());
    expect(await fs.readFile(srt, "utf8")).toContain("测试字幕");
  });

  it.each([undefined, "zh-CN"])("未选择字幕或跳过已存在的文件时不请求字幕（%s）", async (lang) => {
    if (lang) await fs.writeFile(srt, "旧字幕");
    const { task, emitter } = await queueDownload(lang);
    const completed = once(task.emitter, "task-end");
    emitter.emit("completed", output);
    await completed;
    expect(video.playerInfo).not.toHaveBeenCalled();
    if (lang) expect(await fs.readFile(srt, "utf8")).toBe("旧字幕");
  });

  it("字幕失败时保留视频路径并报告任务错误", async () => {
    vi.mocked(fetch).mockRejectedValueOnce(new Error("网络错误"));
    const { task, emitter } = await queueDownload("zh-CN");
    const failed = once(task.emitter, "task-error");
    emitter.emit("completed", output);
    await failed;
    expect(task.output).toBe(output);
    expect(task.error).toContain("视频已保存，字幕下载失败");
  });

  it("弹幕下载失败不影响字幕写入", async () => {
    vi.spyOn(video, "getAllDm").mockRejectedValue(new Error("网络错误"));
    const { task, emitter } = await queueDownload("zh-CN", false, "xml");
    const failed = once(task.emitter, "task-error");
    emitter.emit("completed", output);
    await failed;
    expect(task.error).toContain("弹幕下载失败");
    expect(await fs.readFile(srt, "utf8")).toContain("测试字幕");
  });
});
