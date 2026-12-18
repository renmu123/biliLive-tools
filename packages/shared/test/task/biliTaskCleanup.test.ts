import EventEmitter from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { BiliupConfig } from "@biliLive-tools/types";
import type { WebVideoUploader } from "@renmu/bili-api";

const mocks = vi.hoisted(() => ({
  addMediaApi: vi.fn(),
  editMediaApi: vi.fn(),
  findValidPartByHash: vi.fn(),
  removeByCids: vi.fn(),
  addOrUpdateStatistics: vi.fn(),
}));

vi.mock("../../src/task/bili.js", () => ({
  addMediaApi: mocks.addMediaApi,
  editMediaApi: mocks.editMediaApi,
}));

vi.mock("../../src/config.js", () => ({
  appConfig: {
    get: vi.fn(() => ({
      minUploadInterval: 0,
      useUploadPartPersistence: false,
    })),
    getAll: vi.fn(() => ({
      task: { maxNum: 2, biliUploadMaxNum: 0 },
      biliUpload: {
        minUploadInterval: 0,
      },
    })),
  },
}));

vi.mock("../../src/db/index.js", () => ({
  uploadPartService: {
    addOrUpdate: vi.fn(),
    findValidPartByHash: mocks.findValidPartByHash,
    removeByCids: mocks.removeByCids,
  },
  statisticsService: {
    query: vi.fn(),
    addOrUpdate: mocks.addOrUpdateStatistics,
  },
}));

import { appConfig } from "../../src/config.js";
import {
  BiliAddVideoTask,
  BiliEditVideoTask,
  BiliPartVideoTask,
  TaskQueue,
} from "../../src/task/task.js";

const mediaOptions = {} as BiliupConfig;

function createCompletedPartTask() {
  const emitter = new EventEmitter();
  const command = {
    emitter,
    filePath: "C:/videos/part.mp4",
    title: "part",
  } as unknown as WebVideoUploader;
  const task = new BiliPartVideoTask(
    command,
    {
      name: "上传视频：part",
      pid: "parent-task",
      limitTime: [],
      uid: 1,
    },
    {},
  );
  task.status = "completed";
  task.completedPart = {
    cid: 100,
    filename: "uploaded-part",
    title: "part",
    filePath: command.filePath,
  };
  return { task, emitter };
}

function createUploadingPartTask(pid = "parent-task") {
  const emitter = new EventEmitter();
  const command = {
    emitter,
    filePath: import.meta.filename,
    title: "part",
    upload: vi.fn(),
    pause: vi.fn(),
    start: vi.fn(),
    cancel: vi.fn(),
  };
  const task = new BiliPartVideoTask(
    command as unknown as WebVideoUploader,
    {
      name: "上传视频：part",
      pid,
      limitTime: [],
      uid: 1,
    },
    {},
  );
  return { task, command, emitter };
}

describe("B站分 P 上传开始事件", () => {
  afterEach(() => {
    mocks.findValidPartByHash.mockReset();
  });

  it.each([
    { name: "未开启缓存", enabled: false, hit: false },
    { name: "缓存未命中", enabled: true, hit: false },
    { name: "缓存命中", enabled: true, hit: true },
  ])("$name 时仅触发一次开始事件", async ({ enabled, hit }) => {
    const { task, command } = createUploadingPartTask();
    task.useUploadPartPersistence = enabled;
    mocks.findValidPartByHash.mockReturnValue(hit ? { cid: 100, filename: "uploaded-part" } : null);
    const events: string[] = [];
    task.on("task-start", () => events.push("start"));
    task.on("task-end", () => events.push("end"));

    await task.exec();
    task.releaseCommand();

    expect(mocks.findValidPartByHash).toHaveBeenCalledTimes(enabled ? 1 : 0);
    expect(events).toEqual(hit ? ["start", "end"] : ["start"]);
    expect(command.upload).toHaveBeenCalledTimes(hit ? 0 : 1);
  });
});

describe("B站投稿任务资源清理", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.addMediaApi.mockResolvedValue({ aid: 1, bvid: "BV1" });
    mocks.editMediaApi.mockResolvedValue({ aid: 1, bvid: "BV1" });
  });

  it.each(["新增", "编辑"])("%s投稿时队列自动清理不会丢失已完成的分 P", async (mode) => {
    const options = { name: mode, uid: 1, mediaOptions };
    const onEnd = vi.fn();
    const parent =
      mode === "新增"
        ? new BiliAddVideoTask(options, { onEnd })
        : new BiliEditVideoTask({ ...options, aid: 1 }, { onEnd });
    const queue = new TaskQueue(appConfig);
    const first = createUploadingPartTask(parent.taskId);
    const second = createUploadingPartTask(parent.taskId);
    second.command.filePath = "second.mp4";
    for (const { task } of [first, second]) {
      queue.addTask(task, false);
      parent.addTask(task);
    }
    first.emitter.emit("completed", { cid: 1, filename: "a", title: "A" });

    // 分 P 先于父任务入队，父任务入队时也可能触发清理。
    queue.addTask(parent);
    expect(queue.list()).toContain(first.task);
    expect(parent.taskList).toEqual([first.task, second.task]);

    const done = new Promise((resolve) => parent.emitter.once("task-end", resolve));
    second.emitter.emit("completed", { cid: 2, filename: "b", title: "B" });
    await done;
    const submit = mode === "新增" ? mocks.addMediaApi : mocks.editMediaApi;
    expect(submit).toHaveBeenCalledOnce();
    expect(submit.mock.calls[0][mode === "新增" ? 1 : 2]).toEqual([
      first.task.completedPart,
      second.task.completedPart,
    ]);
    expect(onEnd).toHaveBeenCalledExactlyOnceWith(
      { aid: 1, bvid: "BV1" },
      new Set([first.command.filePath, second.command.filePath]),
    );
    expect(parent.status).toBe("completed");
  });

  it("新增投稿结束后保留分片任务历史并释放上传器", async () => {
    const { task: partTask, emitter } = createCompletedPartTask();
    const task = new BiliAddVideoTask(
      {
        name: "新增投稿",
        uid: 1,
        mediaOptions,
      },
      {},
    );
    task.taskList.push(partTask);

    await task.submit();

    expect(task.taskList).toHaveLength(0);
    expect(partTask.command).toBeUndefined();
    expect(partTask.status).toBe("completed");
    expect(partTask.completedPart?.cid).toBe(100);
    expect(emitter.eventNames()).toHaveLength(0);
  });

  it("分片上传完成后立即释放上传器", () => {
    const { task, emitter } = createCompletedPartTask();

    emitter.emit("completed", {
      cid: 101,
      filename: "uploaded-part",
      title: "part",
    });

    expect(task.command).toBeUndefined();
    expect(task.status).toBe("completed");
    expect(task.completedPart?.cid).toBe(101);
    expect(emitter.eventNames()).toHaveLength(0);
  });

  it("编辑投稿结束后保留分片任务历史并释放上传器", async () => {
    const { task: partTask } = createCompletedPartTask();
    const task = new BiliEditVideoTask(
      {
        name: "编辑投稿",
        uid: 1,
        aid: 1,
        mediaOptions,
      },
      {},
    );
    task.taskList.push(partTask);

    await task.submit();

    expect(task.taskList).toHaveLength(0);
    expect(partTask.command).toBeUndefined();
    expect(partTask.status).toBe("completed");
    expect(partTask.completedPart?.cid).toBe(100);
  });
});
