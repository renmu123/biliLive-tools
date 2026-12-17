import EventEmitter from "node:events";
import { describe, expect, it, vi } from "vitest";

import type ffmpeg from "@renmu/fluent-ffmpeg";

import type { DanmakuFactory } from "../../src/danmu/danmakuFactory.js";
import type { SyncClient } from "../../src/sync/index.js";
import { DanmuTask, FFmpegTask, SyncTask } from "../../src/task/task.js";
import { Quark } from "../../src/sync/quark.js";
import * as utils from "../../src/utils/index.js";

function createDanmuTask(convertXml2Ass: DanmakuFactory["convertXml2Ass"]) {
  const danmu = {
    convertXml2Ass,
  } as DanmakuFactory;
  const task = new DanmuTask(danmu, {
    input: "input.xml",
    output: "output.ass",
    options: {},
    name: "弹幕转换",
  });
  return task;
}

function createFFmpegTask() {
  const command = Object.assign(new EventEmitter(), {
    _getArguments: () => [],
    run: vi.fn(),
    kill: vi.fn(),
    ffmpegProc: { stdin: { write: vi.fn() } },
  });

  const task = new FFmpegTask(
    command as unknown as ffmpeg.FfmpegCommand,
    {
      output: "output.mp4",
      name: "视频处理",
    },
    {},
  );
  return { task, command };
}

function createSyncTask(uploadFile: () => Promise<void>) {
  const instance = new EventEmitter() as EventEmitter & {
    uploadFile: () => Promise<void>;
    cancelUpload: () => void;
  };
  instance.uploadFile = uploadFile;
  instance.cancelUpload = vi.fn();

  const task = new SyncTask(
    instance as unknown as SyncClient,
    {
      input: "input.mp4",
      output: "remote/path",
      name: "文件同步",
    },
    {},
  );
  return { task, instance };
}

describe("媒体任务资源清理", () => {
  it("弹幕转换完成后释放 DanmakuFactory", async () => {
    const task = createDanmuTask(vi.fn().mockResolvedValue(""));

    task.exec();

    await vi.waitFor(() => expect(task.status).toBe("completed"));
    expect(task.danmu).toBeUndefined();
  });

  it("弹幕转换失败后释放 DanmakuFactory", async () => {
    const task = createDanmuTask(vi.fn().mockRejectedValue("转换失败"));

    task.exec();

    await vi.waitFor(() => expect(task.status).toBe("error"));
    expect(task.danmu).toBeUndefined();
  });

  it("FFmpeg 完成后释放 FfmpegCommand 及其监听器", () => {
    const { task, command } = createFFmpegTask();

    command.emit("end");

    expect(task.command).toBeUndefined();
    expect(task.status).toBe("completed");
    expect(command.eventNames()).toHaveLength(0);
  });

  it("FFmpeg 失败后释放 FfmpegCommand 及其监听器", () => {
    const { task, command } = createFFmpegTask();

    command.emit("error", new Error("处理失败"));

    expect(task.command).toBeUndefined();
    expect(task.status).toBe("error");
    expect(command.eventNames()).toHaveLength(0);
  });

  it.each(["正常退出", "强制取消"])("非 Windows 中止暂停的 FFmpeg，等待进程%s", (mode) => {
    const platform = vi.spyOn(utils, "isWin32", "get").mockReturnValue(false);
    try {
      const { task, command } = createFFmpegTask();
      const failed = vi.fn();
      task.on("task-error", failed);
      task.exec();
      command.emit("start", "ffmpeg");
      task.pause();
      task.interrupt();

      const write = command.ffmpegProc.stdin.write;
      expect(command.kill.mock.calls).toEqual([["SIGSTOP"], ["SIGCONT"]]);
      expect(command.kill.mock.invocationCallOrder[1]).toBeLessThan(
        write.mock.invocationCallOrder[0],
      );
      expect(write).toHaveBeenCalledExactlyOnceWith("q");
      expect(task.status).toBe("running");
      expect(task.endTime).toBeUndefined();
      expect(failed).not.toHaveBeenCalled();

      task.pause();
      task.interrupt();
      expect(command.kill).toHaveBeenCalledTimes(2);
      expect(write).toHaveBeenCalledOnce();
      if (mode === "强制取消") {
        task.kill();
        expect(command.kill).toHaveBeenLastCalledWith("SIGKILL");
        command.emit("error", new Error("SIGKILL"));
      } else {
        command.emit("end");
      }
      expect(failed).toHaveBeenCalledOnce();
      expect(task.status).toBe("error");
      expect(task.endTime).toBeDefined();
      expect(task.command).toBeUndefined();
    } finally {
      platform.mockRestore();
    }
  });
});

describe("同步任务资源清理", () => {
  it("夸克任务暂停和继续复用同一次上传，取消后的 rejection 不覆盖取消状态", async () => {
    const client = new Quark({
      auth: {
        accessToken: "access",
        refreshToken: "refresh",
        userId: "user",
        deviceId: "device",
        clientDeviceId: "client",
      },
    });
    let reject!: (reason: Error) => void;
    const upload = vi.spyOn(client, "uploadFile").mockImplementation(
      () =>
        new Promise<void>((_, fail) => {
          reject = fail;
        }),
    );
    vi.spyOn(client, "pauseUpload").mockReturnValue(true);
    vi.spyOn(client, "resumeUpload").mockReturnValue(true);
    vi.spyOn(client, "cancelUpload").mockImplementation(() => reject(new Error("canceled")));
    const onEnd = vi.fn();
    const onError = vi.fn();
    const task = new SyncTask(
      client,
      { input: "input.mp4", output: "/", name: "夸克同步" },
      { onEnd, onError },
    );
    const paused = vi.fn(),
      resumed = vi.fn(),
      canceled = vi.fn();
    task.on("task-pause", paused);
    task.on("task-resume", resumed);
    task.on("task-cancel", canceled);
    expect(task.action).toContain("pause");
    expect(task.pause()).toBe(false);
    task.exec();
    expect(task.pause()).toBe(true);
    expect(task.status).toBe("paused");
    task.exec();
    expect(task.resume()).toBe(true);
    expect(task.status).toBe("running");
    expect(upload).toHaveBeenCalledTimes(1);
    expect(paused).toHaveBeenCalledTimes(1);
    expect(resumed).toHaveBeenCalledTimes(1);
    task.pause();
    task.kill();
    await vi.waitFor(() => expect(task.instance).toBeUndefined());
    expect(task.status).toBe("canceled");
    expect(canceled).toHaveBeenCalledTimes(1);
    expect(onEnd).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();
  });

  it("同步完成后释放 instance 及其监听器", async () => {
    const { task, instance } = createSyncTask(vi.fn().mockResolvedValue(undefined));

    task.exec();

    await vi.waitFor(() => expect(task.status).toBe("completed"));
    expect(task.instance).toBeUndefined();
    expect(instance.eventNames()).toHaveLength(0);
  });

  it("同步失败时保留 instance 以支持重试，重试成功后释放", async () => {
    const uploadFile = vi.fn().mockRejectedValueOnce("同步失败").mockResolvedValueOnce(undefined);
    const { task, instance } = createSyncTask(uploadFile);

    task.exec();
    await vi.waitFor(() => expect(task.status).toBe("error"));
    expect(task.instance).toBe(instance);

    task.restart();
    await vi.waitFor(() => expect(task.status).toBe("completed"));
    expect(uploadFile).toHaveBeenCalledTimes(2);
    expect(task.instance).toBeUndefined();
  });

  it.each(["手动重试", "失败事件中立即重试"])("同步任务%s时只计算本次耗时", async (mode) => {
    vi.useFakeTimers({ now: 1000 });
    try {
      const uploadFile = vi
        .fn()
        .mockRejectedValueOnce("同步失败")
        .mockImplementationOnce(() => new Promise<void>((resolve) => setTimeout(resolve, 3000)));
      const { task } = createSyncTask(uploadFile);
      if (mode === "失败事件中立即重试") {
        task.on("task-error", () => task.restart());
      }

      task.exec();
      if (mode === "手动重试") {
        await vi.advanceTimersByTimeAsync(5000);
        expect(task.status).toBe("error");
        expect(task.endTime).toBe(1000);
        task.restart();
      }

      await vi.advanceTimersByTimeAsync(1000);
      expect(task.status).toBe("running");
      expect(task.endTime).toBeUndefined();
      expect(task.getDuration()).toBe(1000);

      await vi.advanceTimersByTimeAsync(4000);
      expect(task.status).toBe("completed");
      expect(task.getDuration()).toBe(3000);
    } finally {
      vi.useRealTimers();
    }
  });
});
