import { link, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import ffmpeg from "@renmu/fluent-ffmpeg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { appConfig } from "../../src/config.js";
import { APP_DEFAULT_CONFIG } from "../../src/enum.js";
import { taskQueue } from "../../src/task/task.js";
import { mergeVideos, VideoMergeOutputConflictError } from "../../src/task/video.js";
import * as utils from "../../src/utils/index.js";

describe("视频合并输出路径", () => {
  let dir: string;
  let inputs: string[];
  const options = { saveOriginPath: false, keepFirstVideoMeta: false, removeOrigin: false };

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "video-merge-"));
    inputs = [path.join(dir, "A.mp4"), path.join(dir, "B.mp4")];
    await writeFile(inputs[0], "first");
    await writeFile(inputs[1], "second");
    vi.spyOn(taskQueue, "addTask").mockImplementation(() => {});
    vi.spyOn(utils, "getTempPath").mockReturnValue(dir);
    vi.spyOn(appConfig, "getAll").mockReturnValue({
      ...APP_DEFAULT_CONFIG,
      customExecPath: true,
      ffmpegPath: "ffmpeg",
      ffprobePath: "ffprobe",
    });
    vi.spyOn(ffmpeg, "ffprobe").mockImplementation((...args: any[]) => {
      args.at(-1)(null, { format: { duration: 1 } });
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  it.each(["首个输入", "第二个输入", "相对路径", "file: 路径", "硬链接"])(
    "拒绝覆盖%s",
    async (kind) => {
      let output = inputs[1];
      if (kind === "首个输入") output = inputs[0];
      if (kind === "相对路径") output = path.relative(process.cwd(), inputs[1]);
      if (kind === "file: 路径") output = `file:${inputs[1]}`;
      if (kind === "硬链接") {
        output = path.join(dir, "alias.mp4");
        await link(inputs[1], output);
      }
      const before = await readdir(dir);
      await expect(mergeVideos(inputs, { ...options, output })).rejects.toThrow(
        VideoMergeOutputConflictError,
      );
      expect(taskQueue.addTask).not.toHaveBeenCalled();
      expect(ffmpeg.ffprobe).not.toHaveBeenCalled();
      expect(await readdir(dir)).toEqual(before);
      expect(await readFile(inputs[0], "utf8")).toBe("first");
      expect(await readFile(inputs[1], "utf8")).toBe("second");
    },
  );

  it.each([true, false])("允许另存为不同文件，目标已存在=%s", async (exists) => {
    const output = path.join(dir, "C.mp4");
    if (exists) await writeFile(output, "existing");
    await mergeVideos(inputs, { ...options, output });
    expect(taskQueue.addTask).toHaveBeenCalledWith(expect.objectContaining({ output }), false);
  });

  it("自动命名避开已有的同名输入", async () => {
    const existing = path.join(dir, "A-合并.mp4");
    await writeFile(existing, "existing");
    await mergeVideos([...inputs, existing], { ...options, saveOriginPath: true });
    expect(taskQueue.addTask).toHaveBeenCalledWith(
      expect.objectContaining({ output: path.join(dir, "A-合并(1).mp4") }),
      false,
    );
  });
});
