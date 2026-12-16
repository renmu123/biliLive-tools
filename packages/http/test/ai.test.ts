import { EventEmitter } from "node:events";
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  songRecognize: vi.fn(),
  subtitleRecognize: vi.fn(),
  addExtractAudioTask: vi.fn(),
  remove: vi.fn(),
}));

vi.mock("@biliLive-tools/shared/musicDetector/index.js", () => ({
  songRecognize: mocks.songRecognize,
}));
vi.mock("@biliLive-tools/shared/musicDetector/subtitle.js", () => ({
  subtitleRecognize: mocks.subtitleRecognize,
}));
vi.mock("@biliLive-tools/shared/utils/log.js", () => ({ default: { warn: vi.fn() } }));
vi.mock("@biliLive-tools/shared/utils/index.js", () => ({
  getTempPath: () => "temp",
  uuid: () => "audio",
}));
vi.mock("@biliLive-tools/shared/task/video.js", () => ({
  addExtractAudioTask: mocks.addExtractAudioTask,
}));
vi.mock("@biliLive-tools/shared/config.js", () => ({ appConfig: {} }));
vi.mock("fs-extra", () => ({ default: { remove: mocks.remove } }));

import router from "../src/routes/ai.js";

const handler = router.stack.find((route) => route.path === "/ai/song-recognize")!.stack[0];

beforeEach(() => {
  vi.resetAllMocks();
  mocks.addExtractAudioTask.mockImplementation(async () => {
    const task = Object.assign(new EventEmitter(), { output: "temp/audio.mp3" });
    setTimeout(() => task.emit("task-end"), 0);
    return task;
  });
  mocks.songRecognize.mockResolvedValue({ name: "歌曲" });
  mocks.remove.mockResolvedValue(undefined);
});

function createContext(mode?: string) {
  return {
    request: { body: { file: "video.mp4", startTime: 30, endTime: 75, mode } },
    body: undefined,
    status: 200,
  } as any;
}

describe("POST /ai/song-recognize", () => {
  it.each(["name", "lyrics", undefined])("转发识别模式 %s 并清理临时音频", async (mode) => {
    const ctx = createContext(mode);

    await handler(ctx, async () => {});

    expect(mocks.songRecognize).toHaveBeenCalledWith("temp/audio.mp3", 30, mode ?? "name");
    expect(mocks.remove).toHaveBeenCalledWith("temp/audio.mp3");
    expect(ctx.body).toEqual({ name: "歌曲" });
  });

  it("拒绝无效模式，不提取音频", async () => {
    const ctx = createContext("invalid");

    await handler(ctx, async () => {});

    expect(ctx.status).toBe(400);
    expect(mocks.addExtractAudioTask).not.toHaveBeenCalled();
    expect(mocks.songRecognize).not.toHaveBeenCalled();
  });

  it("识别抛出异常时仍清理临时音频", async () => {
    mocks.songRecognize.mockRejectedValue(new Error("识别失败"));

    await expect(handler(createContext("lyrics"), async () => {})).rejects.toThrow("识别失败");

    expect(mocks.remove).toHaveBeenCalledWith("temp/audio.mp3");
  });

  it("没有识别结果时返回空对象", async () => {
    mocks.songRecognize.mockResolvedValue(undefined);
    const ctx = createContext("lyrics");

    await handler(ctx, async () => {});

    expect(ctx.body).toEqual({});
  });
});

describe("POST /ai/subtitle", () => {
  const subtitle = router.stack.find((route) => route.path === "/ai/subtitle")!.stack[0];

  async function recognize(segment = true) {
    const body = {
      file: "video.mp4",
      modelId: "test-model",
      ...(segment ? { startTime: 2, endTime: 9 } : {}),
    };
    const ctx = { request: { body }, status: 200, body: undefined };
    await subtitle(ctx as any, async () => {});
    return ctx;
  }

  it.each([true, false])("片段识别结束后清理提取的 MP3，成功=%s", async (success) => {
    if (success) mocks.subtitleRecognize.mockResolvedValue("字幕");
    else mocks.subtitleRecognize.mockRejectedValue(new Error("识别超时"));
    const ctx = await recognize();
    expect(mocks.subtitleRecognize).toHaveBeenCalledWith(
      "temp/audio.mp3",
      "test-model",
      expect.anything(),
    );
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith("temp/audio.mp3");
    expect(ctx.status).toBe(success ? 200 : 500);
    expect(ctx.body).toEqual(success ? { srt: "字幕" } : { error: "识别超时" });
  });

  it.each([true, false])("直接识别时保留原文件，成功=%s", async (success) => {
    if (success) mocks.subtitleRecognize.mockResolvedValue("字幕");
    else mocks.subtitleRecognize.mockRejectedValue(new Error("识别超时"));
    const ctx = await recognize(false);
    expect(ctx.status).toBe(success ? 200 : 500);
    expect(mocks.addExtractAudioTask).not.toHaveBeenCalled();
    expect(mocks.subtitleRecognize).toHaveBeenCalledWith(
      "video.mp4",
      "test-model",
      expect.anything(),
    );
    expect(mocks.remove).not.toHaveBeenCalled();
  });

  it.each(["task-error", "task-cancel"])("提取中断时清理残留文件（%s）", async (event) => {
    mocks.addExtractAudioTask.mockImplementationOnce(async () => {
      const task = Object.assign(new EventEmitter(), { output: "temp/partial.mp3" });
      setTimeout(() => task.emit(event, { error: "提取失败" }), 0);
      return task;
    });
    const ctx = await recognize();
    expect(ctx.status).toBe(500);
    expect(mocks.subtitleRecognize).not.toHaveBeenCalled();
    expect(mocks.remove).toHaveBeenCalledExactlyOnceWith("temp/partial.mp3");
  });

  it("清理失败时保留原始识别错误", async () => {
    mocks.subtitleRecognize.mockRejectedValue(new Error("识别超时"));
    mocks.remove.mockRejectedValue(new Error("文件被占用"));
    const ctx = await recognize();
    expect(ctx.body).toEqual({ error: "识别超时" });
  });
});
