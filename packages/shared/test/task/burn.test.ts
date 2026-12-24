import { setImmediate } from "node:timers/promises";
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import ffmpeg from "@renmu/fluent-ffmpeg";
import { appConfig } from "../../src/config.js";
import { APP_DEFAULT_CONFIG } from "../../src/enum.js";
import { DANMU_DEAFULT_CONFIG } from "../../src/presets/danmuPreset.js";
import { burn } from "../../src/task/video.js";
import { DanmuTask, taskQueue } from "../../src/task/task.js";
import * as danmu from "../../src/task/danmu.js";
import * as utils from "../../src/utils/index.js";

describe("burn", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(appConfig, "getAll").mockReturnValue({
      ...APP_DEFAULT_CONFIG,
      customExecPath: true,
      ffmpegPath: "ffmpeg",
      ffprobePath: "ffprobe",
    });
    vi.spyOn(ffmpeg, "ffprobe").mockImplementation((...args: any[]) => {
      args.at(-1)(null, {
        streams: [{ codec_type: "video", width: 1920, height: 1080 }],
        format: { duration: 60 },
      });
    });
    vi.spyOn(utils, "pathExists").mockResolvedValue(true);
  });

  describe("弹幕压制文件清理", () => {
    const files = { videoFilePath: "input.mp4", subtitleFilePath: "input.xml" };
    const options: Parameters<typeof burn>[2] = {
      danmaOptions: DANMU_DEAFULT_CONFIG,
      ffmpegOptions: { encoder: "libx264", audioCodec: "copy" },
      hasHotProgress: false,
      hotProgressOptions: { interval: 30, height: 60, color: "#fff", fillColor: "#000" },
      removeOrigin: true,
      override: true,
      saveType: 1,
    };

    beforeEach(() => {
      vi.useRealTimers();
      vi.spyOn(utils, "trashItem").mockResolvedValue(undefined);
      vi.spyOn(utils, "deleteFile").mockResolvedValue(undefined);
      vi.spyOn(utils, "getTempPath").mockReturnValue("temp");
      vi.spyOn(utils, "parseSavePath").mockResolvedValue("temp");
      vi.spyOn(utils, "pathExists").mockImplementation(
        async (file) => file === "input.ass" || !file.endsWith(".ass"),
      );
      vi.spyOn(utils, "iterateFileLines").mockImplementation(async function* () {
        yield "<d>弹幕</d>";
      });
      vi.spyOn(taskQueue, "addTask").mockImplementation((task) => {
        if (task instanceof DanmuTask) {
          vi.spyOn(task.danmu!, "convertXml2Ass").mockImplementation(() => setImmediate());
          task.exec();
        }
      });
    });

    it.each([false, true])(
      "压制成功后清理 XML 转换出的临时 ASS，按设置移除源文件 removeOrigin=%s",
      async (removeOrigin) => {
        const task = await burn(files, "output.mp4", { ...options, removeOrigin });
        const tempAss = vi.mocked(taskQueue.addTask).mock.calls[0][0].output;
        expect(tempAss).toMatch(/\.ass$/);
        expect(utils.deleteFile).not.toHaveBeenCalled();
        expect(utils.trashItem).not.toHaveBeenCalled();
        task.command!.emit("end");
        await setImmediate();
        expect(utils.deleteFile).toHaveBeenCalledExactlyOnceWith(tempAss);
        expect(utils.trashItem).toHaveBeenCalledTimes(removeOrigin ? 2 : 0);
        if (removeOrigin) {
          expect(utils.trashItem).toHaveBeenCalledWith("input.xml");
          expect(utils.trashItem).toHaveBeenCalledWith("input.mp4");
        }
      },
    );

    it.each([false, true])("直接传入的 ASS 按源文件处理 removeOrigin=%s", async (removeOrigin) => {
      const task = await burn({ ...files, subtitleFilePath: "input.ass" }, "output.mp4", {
        ...options,
        removeOrigin,
      });
      task.command!.emit("end");
      await setImmediate();
      expect(utils.deleteFile).not.toHaveBeenCalled();
      expect(utils.trashItem).toHaveBeenCalledTimes(removeOrigin ? 2 : 0);
      if (removeOrigin) {
        expect(utils.trashItem).toHaveBeenCalledWith("input.ass");
        expect(utils.trashItem).toHaveBeenCalledWith("input.mp4");
      }
    });

    it("目标视频已存在时保留源文件", async () => {
      await expect(burn(files, "output.mp4", { ...options, override: false })).rejects.toThrow(
        "文件已存在",
      );
      expect(utils.trashItem).not.toHaveBeenCalled();
    });

    it("高能进度条生成失败时保留源文件", async () => {
      vi.spyOn(danmu, "genHotProgress").mockRejectedValue(new Error("生成失败"));
      await expect(burn(files, "output.mp4", { ...options, hasHotProgress: true })).rejects.toThrow(
        "生成失败",
      );
      expect(utils.trashItem).not.toHaveBeenCalled();
    });

    it.each([
      ["before", 1280, 720, 1280],
      ["before", -2, 720, 1280],
      ["before", 1920, 720, 1280],
      ["after", 1280, 720, 1920],
    ] as const)(
      "高能进度条跟随画面宽度 %s %i×%i",
      async (scaleMethod, resolutionWidth, resolutionHeight, width) => {
        const gen = vi.spyOn(danmu, "genHotProgress").mockResolvedValue({
          filePath: "progress.png",
          duration: 60,
          steps: 60,
        });
        const task = await burn({ ...files, subtitleFilePath: "input.ass" }, "output.mp4", {
          ...options,
          hasHotProgress: true,
          ffmpegOptions: {
            ...options.ffmpegOptions,
            resetResolution: true,
            scaleMethod,
            resolutionWidth,
            resolutionHeight,
            forceOriginalAspectRatio: "decrease",
          },
        });
        expect(gen).toHaveBeenCalledWith(
          "input.ass",
          expect.objectContaining({ width, duration: 60 }),
        );
        expect(taskQueue.addTask).toHaveBeenCalledExactlyOnceWith(task, false);
        const args = task.command!._getArguments().join(" ");
        expect(args).toContain("-framerate 60 -i progress.png");
        expect(args).toContain("xfade=transition=wiperight");
        expect(args).not.toContain("colorkey");
        task.command!.emit("end");
        await setImmediate();
        expect(utils.deleteFile).toHaveBeenCalledExactlyOnceWith("progress.png");
      },
    );

    it.each(["目标文件已存在", "压制失败", "取消排队", "移除排队任务"])(
      "%s 时清理进度条并保留源文件",
      async (reason) => {
        vi.spyOn(danmu, "genHotProgress").mockResolvedValue({
          filePath: "progress.png",
          duration: 60,
          steps: 60,
        });
        const pending = burn(files, "output.mp4", {
          ...options,
          hasHotProgress: true,
          override: reason !== "目标文件已存在",
        });
        if (reason === "目标文件已存在") {
          await expect(pending).rejects.toThrow("文件已存在");
        } else {
          const task = await pending;
          if (reason === "取消排队") task.kill();
          else if (reason === "移除排队任务")
            task.emit("task-removed-queue", { taskId: task.taskId });
          else task.command!.emit("error", new Error("FFmpeg error"));
        }
        await setImmediate();
        expect(utils.deleteFile).toHaveBeenCalledExactlyOnceWith("progress.png");
        expect(utils.trashItem).not.toHaveBeenCalled();
      },
    );

    it.each(["压制失败", "取消排队"])("%s 时保留源文件", async (reason) => {
      const task = await burn(files, "output.mp4", options);
      if (reason === "压制失败") task.command!.emit("error", new Error("FFmpeg error"));
      else task.kill();
      await setImmediate();
      expect(utils.trashItem).not.toHaveBeenCalled();
    });

    it("忽略弹幕时保留 XML，仅移除源视频", async () => {
      const task = await burn(files, "output.mp4", { ...options, ignoreDanmu: true });
      task.command!.emit("end");
      await setImmediate();
      expect(utils.deleteFile).not.toHaveBeenCalled();
      expect(utils.trashItem).toHaveBeenCalledExactlyOnceWith("input.mp4");
    });
  });

  it.each(["empty.xml", "missing.xml", "missing.ass"])(
    "忽略弹幕时仍创建压制任务，并保留空 XML 的录制时间戳: %s",
    async (subtitleFilePath) => {
      vi.spyOn(utils, "pathExists").mockImplementation(
        async (filePath) => !filePath.startsWith("missing."),
      );
      const timestamp = "2024-08-20T09:48:07.7164935+08:00";
      const readLinesSpy = vi
        .spyOn(utils, "readLines")
        .mockResolvedValue([`<video_start_time>${timestamp}</video_start_time>`]);
      const addTaskSpy = vi.spyOn(taskQueue, "addTask").mockImplementation(() => {});
      const emptySpy = vi.spyOn(danmu, "isEmptyDanmu");
      const convertSpy = vi.spyOn(danmu, "convertXml2Ass");
      const hotProgressSpy = vi.spyOn(danmu, "genHotProgress");

      const task = await burn({ videoFilePath: "input.mp4", subtitleFilePath }, "output.mp4", {
        danmaOptions: DANMU_DEAFULT_CONFIG,
        ffmpegOptions: {
          encoder: "libx264",
          audioCodec: "copy",
          fps: 30,
          addTimestamp: true,
          timestampFollowDanmu: true,
        },
        hasHotProgress: true,
        ignoreDanmu: true,
        hotProgressOptions: { interval: 30, height: 60, color: "#fff", fillColor: "#000" },
        override: true,
        saveType: 2,
        savePath: "output",
        limitTime: ["01:00:00", "05:00:00"],
      });

      expect(addTaskSpy).toHaveBeenCalledWith(task, false);
      expect(task.limitTime).toEqual(["01:00:00", "05:00:00"]);
      const command = task.command._getArguments().join(" ");
      expect(command).toContain("-c:v libx264");
      expect(command).toContain("fps=30");
      expect(command).not.toContain("subtitles=");
      expect(emptySpy).not.toHaveBeenCalled();
      expect(convertSpy).not.toHaveBeenCalled();
      expect(hotProgressSpy).not.toHaveBeenCalled();
      if (subtitleFilePath === "empty.xml") {
        expect(readLinesSpy).toHaveBeenCalledWith(subtitleFilePath, 0, 30);
        expect(command).toContain("drawtext=");
        expect(command).toContain(String(Math.floor(new Date(timestamp).getTime() / 1000)));
        expect(command).toContain(`:font=${DANMU_DEAFULT_CONFIG.fontname}`);
      } else {
        expect(readLinesSpy).not.toHaveBeenCalled();
        expect(command).not.toContain("drawtext=");
      }
    },
  );

  it("未传入忽略参数时仍拒绝空弹幕", async () => {
    vi.spyOn(danmu, "isEmptyDanmu").mockResolvedValue(true);
    await expect(
      burn({ videoFilePath: "input.mp4", subtitleFilePath: "empty.xml" }, "output.mp4", {
        danmaOptions: DANMU_DEAFULT_CONFIG,
        ffmpegOptions: { encoder: "libx264", audioCodec: "copy" },
        hasHotProgress: false,
        hotProgressOptions: { interval: 30, height: 60, color: "#fff", fillColor: "#000" },
      }),
    ).rejects.toThrow("弹幕文件为空，无需压制");
  });
});
