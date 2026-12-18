import EventEmitter from "node:events";
import { TaskQueue, AbstractTask, BiliDownloadVideoTask } from "../../../src/task/task.js";
import { TaskType } from "../../../src/enum.js";
import { sleep } from "../../../src/utils/index.js";
import { expect, describe, it, beforeEach, vi } from "vitest";

describe("TaskQueue", () => {
  class TestTask extends AbstractTask {
    type: TaskType.biliDownload;
    exec = vi.fn();
    pause = vi.fn();
    resume = vi.fn();
    kill = vi.fn();
  }

  let taskQueue: TaskQueue;

  beforeEach(() => {
    const appConfig = {
      getAll: vi.fn().mockReturnValue({
        task: { ffmpegMaxNum: -1, douyuDownloadMaxNum: -1, biliUploadMaxNum: -1 },
      }),
    };
    // @ts-ignore
    taskQueue = new TaskQueue(appConfig);
  });

  it("should add a task to the queue", () => {
    const task = new TestTask();
    taskQueue.addTask(task);
    expect(taskQueue.list()).toContain(task);
  });

  it("取消运行中的 B 站下载后立即启动下一项，并遵守并发上限", () => {
    taskQueue.appConfig.getAll().task.biliDownloadMaxNum = 1;
    const createDownload = (name: string) => {
      const command = { emitter: new EventEmitter(), start: vi.fn(), cancel: vi.fn() };
      return new BiliDownloadVideoTask(
        command as unknown as BiliDownloadVideoTask["command"],
        { name },
        {},
      );
    };
    const first = createDownload("A");
    const second = createDownload("B");
    const third = createDownload("C");
    const onCancel = vi.fn();
    const onStart = vi.fn();
    taskQueue.on("task-cancel", onCancel);
    second.on("task-start", onStart);
    for (const task of [first, second, third]) taskQueue.addTask(task, false);
    expect(first.status).toBe("running");
    expect(second.status).toBe("pending");

    taskQueue.cancel(first.taskId);

    expect(first.status).toBe("canceled");
    expect(first.command.cancel).toHaveBeenCalledOnce();
    expect(onCancel).toHaveBeenCalledExactlyOnceWith({ taskId: first.taskId, autoStart: true });
    expect(second.status).toBe("running");
    expect(second.command.start).toHaveBeenCalledOnce();
    expect(onStart).toHaveBeenCalledExactlyOnceWith({ taskId: second.taskId });
    expect(third.status).toBe("pending");
  });

  it("should remove the oldest completed task when the maximum task count is reached", () => {
    // @ts-ignore
    taskQueue.appConfig = {
      getAll: vi.fn().mockReturnValue({
        task: { maxNum: 2 },
      }),
    };
    const oldestCompletedTask = new TestTask();
    oldestCompletedTask.status = "completed";
    const latestCompletedTask = new TestTask();
    latestCompletedTask.status = "completed";
    const newTask = new TestTask();

    taskQueue.addTask(oldestCompletedTask);
    taskQueue.addTask(latestCompletedTask);
    taskQueue.addTask(newTask);

    expect(taskQueue.list()).toEqual([latestCompletedTask, newTask]);
  });

  it.each(["pending", "running", "paused"] as const)(
    "父任务为 %s 时跳过已完成的子任务，父任务结束后恢复清理",
    (status) => {
      taskQueue.appConfig.getAll().task.maxNum = 3;
      const parent = new TestTask();
      parent.status = status;
      const part = new TestTask();
      part.pid = parent.taskId;
      part.status = "completed";
      const other = new TestTask();
      other.status = "completed";
      const removed = vi.fn();
      part.on("task-removed-queue", removed);
      for (const task of [part, parent, other]) taskQueue.addTask(task);

      const next = new TestTask();
      taskQueue.addTask(next);
      expect(taskQueue.list()).toEqual([part, parent, next]);
      expect(removed).not.toHaveBeenCalled();

      parent.status = "completed";
      const last = new TestTask();
      taskQueue.addTask(last);
      expect(taskQueue.list()).toEqual([parent, next, last]);
      expect(removed).toHaveBeenCalledOnce();
    },
  );

  it("should not remove unfinished tasks when the maximum task count is reached", () => {
    // @ts-ignore
    taskQueue.appConfig = {
      getAll: vi.fn().mockReturnValue({
        task: { maxNum: 2 },
      }),
    };
    const pendingTask = new TestTask();
    const runningTask = new TestTask();
    runningTask.status = "running";
    const newTask = new TestTask();

    taskQueue.addTask(pendingTask);
    taskQueue.addTask(runningTask);
    taskQueue.addTask(newTask);

    expect(taskQueue.list()).toEqual([pendingTask, runningTask, newTask]);
  });

  it("should start a pending task", () => {
    const task = new TestTask();
    taskQueue.addTask(task, false);
    expect(task.exec).not.toHaveBeenCalled();

    taskQueue.start(task.taskId);
    expect(task.exec).toHaveBeenCalled();
  });

  it("should remove a task from the queue", () => {
    const task = new TestTask();
    taskQueue.addTask(task);
    taskQueue.remove(task.taskId);
    expect(taskQueue.list()).not.toContain(task);
  });

  it("should return a list of tasks", () => {
    const task1 = new TestTask();
    const task2 = new TestTask();
    taskQueue.addTask(task1);
    taskQueue.addTask(task2);
    const tasks = taskQueue.list();
    expect(tasks).toContain(task1);
    expect(tasks).toContain(task2);
  });

  it("should emit task events", async () => {
    // @ts-ignore
    taskQueue.appConfig = {
      getAll: vi.fn().mockReturnValue({
        task: { ffmpegMaxNum: -1, douyuDownloadMaxNum: 2, biliUploadMaxNum: -1 },
      }),
    };
    const callback = vi.fn();
    taskQueue.on("task-end", callback);

    class TestTask extends AbstractTask {
      type: string;
      exec = vi.fn().mockImplementation(() => {
        this.emitter.emit("task-end", { taskId: this.taskId });
        this.status = "completed";
      });
      pause = vi.fn();
      resume = vi.fn();
      kill = vi.fn();
    }
    const task = new TestTask();

    taskQueue.addTask(task, true);
    expect(task.exec).toHaveBeenCalled();
    expect(callback).toHaveBeenCalledWith({ taskId: task.taskId });
    expect(task.status).toBe("completed");
  });
  it("should emit task-removed-queue event", async () => {
    // @ts-ignore
    taskQueue.appConfig = {
      getAll: vi.fn().mockReturnValue({
        task: { ffmpegMaxNum: -1, douyuDownloadMaxNum: 2, biliUploadMaxNum: -1 },
      }),
    };
    const callback = vi.fn();

    class TestTask extends AbstractTask {
      type: string;
      constructor() {
        super();
        this.on("task-removed-queue", callback);
      }
      exec = vi.fn();
      pause = vi.fn();
      resume = vi.fn();
      kill = vi.fn();
    }
    const task = new TestTask();

    taskQueue.addTask(task, true);
    taskQueue.remove(task.taskId);

    // expect(task.exec).toHaveBeenCalled();
    expect(callback).toHaveBeenCalledWith({ taskId: task.taskId });
    // expect(task.status).toBe("completed");
  });
  describe("addTaskForLimit", () => {
    beforeEach(() => {
      const appConfig = {
        getAll: vi.fn().mockReturnValue({
          task: {
            ffmpegMaxNum: 2,
            douyuDownloadMaxNum: 2,
            biliUploadMaxNum: 2,
            biliDownloadMaxNum: 2,
            syncMaxNum: 3,
          },
        }),
      };
      // @ts-ignore
      taskQueue = new TaskQueue(appConfig);
    });
    describe("FFmpegTask", () => {
      class FFmpegTask extends AbstractTask {
        type: string = TaskType.ffmpeg;
        exec = vi.fn().mockImplementation(async () => {
          this.emitter.emit("task-start", { taskId: this.taskId });
          this.status = "running";
          await sleep(50);
          this.status = "completed";
          this.emitter.emit("task-end", { taskId: this.taskId });
        });
        pause = vi.fn();
        resume = vi.fn();
        kill = vi.fn();
      }

      it("should add with limit", async () => {
        const task1 = new FFmpegTask();
        const task2 = new FFmpegTask();
        const task3 = new FFmpegTask();
        const task4 = new FFmpegTask();
        taskQueue.addTask(task1, false);
        taskQueue.addTask(task2, false);
        taskQueue.addTask(task3, false);
        taskQueue.addTask(task4, false);
        expect(task1.exec).toHaveBeenCalled();
        expect(task2.exec).toHaveBeenCalled();
        // expect(task3.exec).not.toHaveBeenCalled();
        expect(task4.exec).not.toHaveBeenCalled();
      });
      it("should add with no limit", async () => {
        // @ts-ignore
        taskQueue.appConfig = {
          getAll: vi.fn().mockReturnValue({
            task: { ffmpegMaxNum: -1, douyuDownloadMaxNum: -1, biliUploadMaxNum: -1 },
          }),
        };

        const task1 = new FFmpegTask();
        const task2 = new FFmpegTask();
        const task3 = new FFmpegTask();
        taskQueue.addTask(task1, false);
        taskQueue.addTask(task2, false);
        taskQueue.addTask(task3, false);
        expect(task1.exec).toHaveBeenCalled();
        expect(task2.exec).toHaveBeenCalled();
        expect(task3.exec).toHaveBeenCalled();
      });
      // it("should auto start after task-end event", async () => {
      //   const task1 = new FFmpegTask();
      //   const task2 = new FFmpegTask();
      //   const task3 = new FFmpegTask();
      //   taskQueue.addTask(task1, false);
      //   taskQueue.addTask(task2, false);
      //   taskQueue.addTask(task3, false);
      //   await sleep(50);
      //   expect(task1.exec).toHaveBeenCalled();
      //   expect(task2.exec).toHaveBeenCalled();
      //   expect(task3.exec).not.toHaveBeenCalled();
      //   await sleep(50);
      //   expect(task3.exec).toHaveBeenCalled();
      //   expect(task1.status).toBe("completed");
      //   expect(task2.status).toBe("completed");
      //   expect(task3.status).toBe("running");

      //   await sleep(50);
      //   expect(task3.status).toBe("completed");
      // });
      // it("should auto start after task-error event", async () => {
      //   class FFmpegTask extends AbstractTask {
      //     type: string = TaskType.ffmpeg;
      //     exec = vi.fn().mockImplementation(async () => {
      //       this.status = "running";
      //       await sleep(50);
      //       this.emitter.emit("task-error", { taskId: this.taskId, error: "test" });
      //       this.status = "error";
      //     });
      //     pause = vi.fn();
      //     resume = vi.fn();
      //     kill = vi.fn();
      //   }

      //   const task1 = new FFmpegTask();
      //   const task2 = new FFmpegTask();
      //   const task3 = new FFmpegTask();
      //   taskQueue.addTask(task1, false);
      //   taskQueue.addTask(task2, false);
      //   taskQueue.addTask(task3, false);
      //   expect(task1.exec).toHaveBeenCalled();
      //   expect(task2.exec).toHaveBeenCalled();
      //   expect(task3.exec).not.toHaveBeenCalled();
      //   await sleep(70);
      //   expect(task3.exec).toHaveBeenCalled();

      //   expect(task1.status).toBe("error");
      //   expect(task2.status).toBe("error");
      //   expect(task3.status).toBe("running");

      //   await sleep(50);
      //   expect(task3.status).toBe("error");
      // });

      it("should auto start after task-pause event", async () => {
        class FFmpegTask extends AbstractTask {
          type: string = TaskType.ffmpeg;
          exec = vi.fn().mockImplementation(async () => {
            this.status = "running";
            await sleep(50);
          });
          pause = vi.fn().mockImplementation(() => {
            this.status = "paused";
            this.emitter.emit("task-pause", { taskId: this.taskId });
          });
          resume = vi.fn();
          kill = vi.fn();
        }

        const task1 = new FFmpegTask();
        const task2 = new FFmpegTask();
        const task3 = new FFmpegTask();
        taskQueue.addTask(task1, false);
        taskQueue.addTask(task2, false);
        taskQueue.addTask(task3, false);
        expect(task1.exec).toHaveBeenCalled();
        expect(task2.exec).toHaveBeenCalled();
        expect(task3.exec).not.toHaveBeenCalled();
        task1.pause();
        await sleep(60);
        expect(task3.exec).toHaveBeenCalled();
      });
    });
    describe("SyncTask", () => {
      class SyncTask extends AbstractTask {
        type: string = TaskType.sync;
        exec = vi.fn().mockImplementation(async () => {
          this.emitter.emit("task-start", { taskId: this.taskId });
          this.status = "running";
          await sleep(50);
          this.status = "completed";
          this.emitter.emit("task-end", { taskId: this.taskId });
        });
        pause = vi.fn();
        resume = vi.fn();
        kill = vi.fn();
      }

      it("should add with limit", async () => {
        const task1 = new SyncTask();
        const task2 = new SyncTask();
        const task3 = new SyncTask();
        const task4 = new SyncTask();
        taskQueue.addTask(task1, false);
        taskQueue.addTask(task2, false);
        taskQueue.addTask(task3, false);
        taskQueue.addTask(task4, false);
        expect(task1.exec).toHaveBeenCalled();
        expect(task2.exec).toHaveBeenCalled();
        expect(task3.exec).toHaveBeenCalled();
        expect(task4.exec).not.toHaveBeenCalled();
      });

      it("should add with no limit", async () => {
        // @ts-ignore
        taskQueue.appConfig = {
          getAll: vi.fn().mockReturnValue({
            task: { syncMaxNum: -1 },
          }),
        };

        const task1 = new SyncTask();
        const task2 = new SyncTask();
        const task3 = new SyncTask();
        const task4 = new SyncTask();
        taskQueue.addTask(task1, false);
        taskQueue.addTask(task2, false);
        taskQueue.addTask(task3, false);
        taskQueue.addTask(task4, false);
        expect(task1.exec).toHaveBeenCalled();
        expect(task2.exec).toHaveBeenCalled();
        expect(task3.exec).toHaveBeenCalled();
        expect(task4.exec).toHaveBeenCalled();
      });

      // it("should auto start after task-end event", async () => {
      //   const task1 = new SyncTask();
      //   const task2 = new SyncTask();
      //   const task3 = new SyncTask();
      //   const task4 = new SyncTask();
      //   taskQueue.addTask(task1, false);
      //   taskQueue.addTask(task2, false);
      //   taskQueue.addTask(task3, false);
      //   taskQueue.addTask(task4, false);
      //   await sleep(10);
      //   expect(task1.exec).toHaveBeenCalled();
      //   expect(task2.exec).toHaveBeenCalled();
      //   expect(task3.exec).toHaveBeenCalled();
      //   expect(task4.exec).not.toHaveBeenCalled();
      //   await sleep(50);
      //   expect(task4.exec).toHaveBeenCalled();
      //   expect(task1.status).toBe("completed");
      //   expect(task2.status).toBe("completed");
      //   expect(task3.status).toBe("completed");
      //   expect(task4.status).toBe("running");

      //   await sleep(50);
      //   expect(task4.status).toBe("completed");
      // });
    });
    // describe("DouyuDownloadTask", () => {
    //   class DouyuDownloadTask extends AbstractTask {
    //     type: string = TaskType.douyuDownload;
    //     exec = vi.fn().mockImplementation(async () => {
    //       this.emitter.emit("task-start", { taskId: this.taskId });
    //       this.status = "running";
    //       await sleep(50);
    //       this.status = "completed";
    //       this.emitter.emit("task-end", { taskId: this.taskId });
    //     });
    //     pause = vi.fn();
    //     resume = vi.fn();
    //     kill = vi.fn();
    //   }

    //   it("should add with limit", async () => {
    //     const task1 = new DouyuDownloadTask();
    //     const task2 = new DouyuDownloadTask();
    //     const task3 = new DouyuDownloadTask();
    //     taskQueue.addTask(task1, false);
    //     taskQueue.addTask(task2, false);
    //     taskQueue.addTask(task3, false);
    //     expect(task1.exec).toHaveBeenCalled();
    //     expect(task2.exec).toHaveBeenCalled();
    //     expect(task3.exec).not.toHaveBeenCalled();
    //   });
    //   it("should add with no limit", async () => {
    //     // @ts-ignore
    //     taskQueue.appConfig = {
    //       getAll: vi.fn().mockReturnValue({
    //         task: { ffmpegMaxNum: -1, douyuDownloadMaxNum: -1, biliUploadMaxNum: -1 },
    //       }),
    //     };

    //     const task1 = new DouyuDownloadTask();
    //     const task2 = new DouyuDownloadTask();
    //     const task3 = new DouyuDownloadTask();
    //     taskQueue.addTask(task1, false);
    //     taskQueue.addTask(task2, false);
    //     taskQueue.addTask(task3, false);
    //     expect(task1.exec).toHaveBeenCalled();
    //     expect(task2.exec).toHaveBeenCalled();
    //     expect(task3.exec).toHaveBeenCalled();
    //   });
    //   it("should auto start after task-end event", async () => {
    //     const task1 = new DouyuDownloadTask();
    //     const task2 = new DouyuDownloadTask();
    //     const task3 = new DouyuDownloadTask();
    //     taskQueue.addTask(task1, false);
    //     taskQueue.addTask(task2, false);
    //     taskQueue.addTask(task3, false);
    //     await sleep(10);
    //     expect(task1.exec).toHaveBeenCalled();
    //     expect(task2.exec).toHaveBeenCalled();
    //     expect(task3.exec).not.toHaveBeenCalled();
    //     await sleep(50);
    //     expect(task3.exec).toHaveBeenCalled();
    //     expect(task1.status).toBe("completed");
    //     expect(task2.status).toBe("completed");
    //     expect(task3.status).toBe("running");

    //     await sleep(50);
    //     expect(task3.status).toBe("completed");
    //   });
    //   it("should auto start after task-error event", async () => {
    //     class DouyuDownloadTask extends AbstractTask {
    //       type: string = TaskType.douyuDownload;
    //       exec = vi.fn().mockImplementation(async () => {
    //         this.status = "running";
    //         await sleep(50);
    //         this.emitter.emit("task-error", { taskId: this.taskId, error: "test" });
    //         this.status = "error";
    //       });
    //       pause = vi.fn();
    //       resume = vi.fn();
    //       kill = vi.fn();
    //     }
    //     const task1 = new DouyuDownloadTask();
    //     const task2 = new DouyuDownloadTask();
    //     const task3 = new DouyuDownloadTask();
    //     taskQueue.addTask(task1, false);
    //     taskQueue.addTask(task2, false);
    //     taskQueue.addTask(task3, false);
    //     expect(task1.exec).toHaveBeenCalled();
    //     expect(task2.exec).toHaveBeenCalled();
    //     expect(task3.exec).not.toHaveBeenCalled();
    //     await sleep(70);
    //     expect(task3.exec).toHaveBeenCalled();

    //     expect(task1.status).toBe("error");
    //     expect(task2.status).toBe("error");
    //     expect(task3.status).toBe("running");

    //     await sleep(50);
    //     expect(task3.status).toBe("error");
    //   });

    //   it("should auto start after task-pause event", async () => {
    //     class DouyuDownloadTask extends AbstractTask {
    //       type: string = TaskType.douyuDownload;
    //       exec = vi.fn().mockImplementation(async () => {
    //         this.status = "running";
    //         await sleep(50);
    //       });
    //       pause = vi.fn().mockImplementation(() => {
    //         this.status = "paused";
    //         this.emitter.emit("task-pause", { taskId: this.taskId });
    //       });
    //       resume = vi.fn();
    //       kill = vi.fn();
    //     }

    //     const task1 = new DouyuDownloadTask();
    //     const task2 = new DouyuDownloadTask();
    //     const task3 = new DouyuDownloadTask();
    //     taskQueue.addTask(task1, false);
    //     taskQueue.addTask(task2, false);
    //     taskQueue.addTask(task3, false);
    //     expect(task1.exec).toHaveBeenCalled();
    //     expect(task2.exec).toHaveBeenCalled();
    //     expect(task3.exec).not.toHaveBeenCalled();
    //     task1.pause();
    //     await sleep(69);
    //     expect(task3.exec).toHaveBeenCalled();
    //   });
    //   it("should auto start after task-cancel event", async () => {
    //     class DouyuDownloadTask extends AbstractTask {
    //       type: string = TaskType.douyuDownload;
    //       exec = vi.fn().mockImplementation(async () => {
    //         this.status = "running";
    //         await sleep(50);
    //       });
    //       pause = vi.fn().mockImplementation(() => {
    //         this.status = "paused";
    //         this.emitter.emit("task-pause", { taskId: this.taskId });
    //       });
    //       resume = vi.fn();
    //       kill = vi.fn();
    //       cancel = vi.fn().mockImplementation(() => {
    //         this.status = "canceled";
    //         this.emitter.emit("task-cancel", { taskId: this.taskId, autoStart: true });
    //       });
    //     }

    //     const task1 = new DouyuDownloadTask();
    //     const task2 = new DouyuDownloadTask();
    //     const task3 = new DouyuDownloadTask();
    //     taskQueue.addTask(task1, false);
    //     taskQueue.addTask(task2, false);
    //     taskQueue.addTask(task3, false);
    //     expect(task1.exec).toHaveBeenCalled();
    //     expect(task2.exec).toHaveBeenCalled();
    //     expect(task3.exec).not.toHaveBeenCalled();
    //     task1.cancel();
    //     expect(task3.exec).toHaveBeenCalled();
    //   });
    // });
    // describe("BiliPartVideoTask", () => {
    //   class BiliPartVideoTask extends AbstractTask {
    //     type: string = TaskType.biliUpload;
    //     exec = vi.fn().mockImplementation(async () => {
    //       this.emitter.emit("task-start", { taskId: this.taskId });
    //       this.status = "running";
    //       await sleep(50);
    //       this.status = "completed";
    //       this.emitter.emit("task-end", { taskId: this.taskId });
    //     });
    //     pause = vi.fn();
    //     resume = vi.fn();
    //     kill = vi.fn();
    //   }

    //   it("should add with limit", async () => {
    //     const task1 = new BiliPartVideoTask();
    //     const task2 = new BiliPartVideoTask();
    //     const task3 = new BiliPartVideoTask();
    //     taskQueue.addTask(task1, false);
    //     taskQueue.addTask(task2, false);
    //     taskQueue.addTask(task3, false);
    //     expect(task1.exec).toHaveBeenCalled();
    //     expect(task2.exec).toHaveBeenCalled();
    //     expect(task3.exec).not.toHaveBeenCalled();
    //   });
    //   it("should add with no limit", async () => {
    //     // @ts-ignore
    //     taskQueue.appConfig = {
    //       getAll: vi.fn().mockReturnValue({
    //         task: { ffmpegMaxNum: -1, douyuDownloadMaxNum: -1, biliUploadMaxNum: -1 },
    //       }),
    //     };

    //     const task1 = new BiliPartVideoTask();
    //     const task2 = new BiliPartVideoTask();
    //     const task3 = new BiliPartVideoTask();
    //     taskQueue.addTask(task1, false);
    //     taskQueue.addTask(task2, false);
    //     taskQueue.addTask(task3, false);
    //     expect(task1.exec).toHaveBeenCalled();
    //     expect(task2.exec).toHaveBeenCalled();
    //     expect(task3.exec).toHaveBeenCalled();
    //   });
    //   it("should auto start after task-end event", async () => {
    //     const task1 = new BiliPartVideoTask();
    //     const task2 = new BiliPartVideoTask();
    //     const task3 = new BiliPartVideoTask();
    //     taskQueue.addTask(task1, false);
    //     taskQueue.addTask(task2, false);
    //     taskQueue.addTask(task3, false);
    //     await sleep(10);
    //     expect(task1.exec).toHaveBeenCalled();
    //     expect(task2.exec).toHaveBeenCalled();
    //     expect(task3.exec).not.toHaveBeenCalled();
    //     await sleep(50);
    //     expect(task3.exec).toHaveBeenCalled();
    //     expect(task1.status).toBe("completed");
    //     expect(task2.status).toBe("completed");
    //     expect(task3.status).toBe("running");

    //     await sleep(50);
    //     expect(task3.status).toBe("completed");
    //   });
    //   it("should auto start after task-error event", async () => {
    //     class BiliPartVideoTask extends AbstractTask {
    //       type: string = TaskType.biliUpload;
    //       exec = vi.fn().mockImplementation(async () => {
    //         this.status = "running";
    //         await sleep(50);
    //         this.emitter.emit("task-error", { taskId: this.taskId, error: "test" });
    //         this.status = "error";
    //       });
    //       pause = vi.fn();
    //       resume = vi.fn();
    //       kill = vi.fn();
    //     }
    //     const task1 = new BiliPartVideoTask();
    //     const task2 = new BiliPartVideoTask();
    //     const task3 = new BiliPartVideoTask();
    //     taskQueue.addTask(task1, false);
    //     taskQueue.addTask(task2, false);
    //     taskQueue.addTask(task3, false);
    //     expect(task1.exec).toHaveBeenCalled();
    //     expect(task2.exec).toHaveBeenCalled();
    //     expect(task3.exec).not.toHaveBeenCalled();
    //     await sleep(70);
    //     expect(task3.exec).toHaveBeenCalled();

    //     expect(task1.status).toBe("error");
    //     expect(task2.status).toBe("error");
    //     expect(task3.status).toBe("running");

    //     await sleep(200);
    //     expect(task3.status).toBe("error");
    //   });

    //   it("should auto start after task-pause event", async () => {
    //     class BiliPartVideoTask extends AbstractTask {
    //       type: string = TaskType.biliUpload;
    //       exec = vi.fn().mockImplementation(async () => {
    //         this.status = "running";
    //         await sleep(50);
    //       });
    //       pause = vi.fn().mockImplementation(() => {
    //         this.status = "paused";
    //         this.emitter.emit("task-pause", { taskId: this.taskId });
    //       });
    //       resume = vi.fn();
    //       kill = vi.fn();
    //     }

    //     const task1 = new BiliPartVideoTask();
    //     const task2 = new BiliPartVideoTask();
    //     const task3 = new BiliPartVideoTask();
    //     taskQueue.addTask(task1, false);
    //     taskQueue.addTask(task2, false);
    //     taskQueue.addTask(task3, false);
    //     expect(task1.exec).toHaveBeenCalled();
    //     expect(task2.exec).toHaveBeenCalled();
    //     expect(task3.exec).not.toHaveBeenCalled();
    //     task1.pause();
    //     await sleep(60);
    //     expect(task3.exec).toHaveBeenCalled();
    //   });
    //   it("should auto start after task-cancel event", async () => {
    //     class BiliPartVideoTask extends AbstractTask {
    //       type: string = TaskType.biliUpload;
    //       exec = vi.fn().mockImplementation(async () => {
    //         this.status = "running";
    //         await sleep(50);
    //       });
    //       pause = vi.fn().mockImplementation(() => {
    //         this.status = "paused";
    //         this.emitter.emit("task-pause", { taskId: this.taskId });
    //       });
    //       resume = vi.fn();
    //       kill = vi.fn();
    //       cancel = vi.fn().mockImplementation(() => {
    //         this.status = "canceled";
    //         this.emitter.emit("task-cancel", { taskId: this.taskId, autoStart: true });
    //       });
    //     }

    //     const task1 = new BiliPartVideoTask();
    //     const task2 = new BiliPartVideoTask();
    //     const task3 = new BiliPartVideoTask();
    //     taskQueue.addTask(task1, false);
    //     taskQueue.addTask(task2, false);
    //     taskQueue.addTask(task3, false);
    //     expect(task1.exec).toHaveBeenCalled();
    //     expect(task2.exec).toHaveBeenCalled();
    //     expect(task3.exec).not.toHaveBeenCalled();
    //     task1.cancel();
    //     expect(task3.exec).toHaveBeenCalled();
    //   });
    // });
    // describe("BiliDownloadVideoTask", () => {
    //   class BiliDownloadVideoTask extends AbstractTask {
    //     type: string = TaskType.biliDownload;
    //     exec = vi.fn().mockImplementation(async () => {
    //       this.emitter.emit("task-start", { taskId: this.taskId });
    //       this.status = "running";
    //       await sleep(50);
    //       this.status = "completed";
    //       this.emitter.emit("task-end", { taskId: this.taskId });
    //     });
    //     pause = vi.fn();
    //     resume = vi.fn();
    //     kill = vi.fn();
    //   }

    //   it("should add with limit", async () => {
    //     const task1 = new BiliDownloadVideoTask();
    //     const task2 = new BiliDownloadVideoTask();
    //     const task3 = new BiliDownloadVideoTask();
    //     taskQueue.addTask(task1, false);
    //     taskQueue.addTask(task2, false);
    //     taskQueue.addTask(task3, false);
    //     expect(task1.exec).toHaveBeenCalled();
    //     expect(task2.exec).toHaveBeenCalled();
    //     expect(task3.exec).not.toHaveBeenCalled();
    //   });
    //   it("should add with no limit", async () => {
    //     // @ts-ignore
    //     taskQueue.appConfig = {
    //       getAll: vi.fn().mockReturnValue({
    //         task: {
    //           ffmpegMaxNum: -1,
    //           douyuDownloadMaxNum: -1,
    //           biliUploadMaxNum: -1,
    //           biliDownloadMaxNum: -1,
    //         },
    //       }),
    //     };

    //     const task1 = new BiliDownloadVideoTask();
    //     const task2 = new BiliDownloadVideoTask();
    //     const task3 = new BiliDownloadVideoTask();
    //     taskQueue.addTask(task1, false);
    //     taskQueue.addTask(task2, false);
    //     taskQueue.addTask(task3, false);
    //     expect(task1.exec).toHaveBeenCalled();
    //     expect(task2.exec).toHaveBeenCalled();
    //     expect(task3.exec).toHaveBeenCalled();
    //   });
    //   it("should auto start after task-end event", async () => {
    //     const task1 = new BiliDownloadVideoTask();
    //     const task2 = new BiliDownloadVideoTask();
    //     const task3 = new BiliDownloadVideoTask();
    //     taskQueue.addTask(task1, false);
    //     taskQueue.addTask(task2, false);
    //     taskQueue.addTask(task3, false);
    //     await sleep(10);
    //     expect(task1.exec).toHaveBeenCalled();
    //     expect(task2.exec).toHaveBeenCalled();
    //     expect(task3.exec).not.toHaveBeenCalled();
    //     await sleep(50);
    //     expect(task3.exec).toHaveBeenCalled();
    //     expect(task1.status).toBe("completed");
    //     expect(task2.status).toBe("completed");
    //     expect(task3.status).toBe("running");

    //     await sleep(50);
    //     expect(task3.status).toBe("completed");
    //   });
    //   it("should auto start after task-error event", async () => {
    //     class BiliDownloadVideoTask extends AbstractTask {
    //       type: string = TaskType.biliDownload;
    //       exec = vi.fn().mockImplementation(async () => {
    //         this.status = "running";
    //         await sleep(50);
    //         this.emitter.emit("task-error", { taskId: this.taskId, error: "test" });
    //         this.status = "error";
    //       });
    //       pause = vi.fn();
    //       resume = vi.fn();
    //       kill = vi.fn();
    //     }
    //     const task1 = new BiliDownloadVideoTask();
    //     const task2 = new BiliDownloadVideoTask();
    //     const task3 = new BiliDownloadVideoTask();
    //     taskQueue.addTask(task1, false);
    //     taskQueue.addTask(task2, false);
    //     taskQueue.addTask(task3, false);
    //     expect(task1.exec).toHaveBeenCalled();
    //     expect(task2.exec).toHaveBeenCalled();
    //     expect(task3.exec).not.toHaveBeenCalled();
    //     await sleep(70);
    //     expect(task3.exec).toHaveBeenCalled();

    //     expect(task1.status).toBe("error");
    //     expect(task2.status).toBe("error");
    //     expect(task3.status).toBe("running");

    //     await sleep(200);
    //     expect(task3.status).toBe("error");
    //   });

    //   it("should auto start after task-pause event", async () => {
    //     class BiliDownloadVideoTask extends AbstractTask {
    //       type: string = TaskType.biliDownload;
    //       exec = vi.fn().mockImplementation(async () => {
    //         this.status = "running";
    //         await sleep(50);
    //       });
    //       pause = vi.fn().mockImplementation(() => {
    //         this.status = "paused";
    //         this.emitter.emit("task-pause", { taskId: this.taskId });
    //       });
    //       resume = vi.fn();
    //       kill = vi.fn();
    //     }

    //     const task1 = new BiliDownloadVideoTask();
    //     const task2 = new BiliDownloadVideoTask();
    //     const task3 = new BiliDownloadVideoTask();
    //     taskQueue.addTask(task1, false);
    //     taskQueue.addTask(task2, false);
    //     taskQueue.addTask(task3, false);
    //     expect(task1.exec).toHaveBeenCalled();
    //     expect(task2.exec).toHaveBeenCalled();
    //     expect(task3.exec).not.toHaveBeenCalled();
    //     task1.pause();
    //     await sleep(60);
    //     expect(task3.exec).toHaveBeenCalled();
    //   });
    //   it("should auto start after task-cancel event", async () => {
    //     class BiliDownloadVideoTask extends AbstractTask {
    //       type: string = TaskType.biliDownload;
    //       exec = vi.fn().mockImplementation(async () => {
    //         this.status = "running";
    //         await sleep(50);
    //       });
    //       pause = vi.fn().mockImplementation(() => {
    //         this.status = "paused";
    //         this.emitter.emit("task-pause", { taskId: this.taskId });
    //       });
    //       resume = vi.fn();
    //       kill = vi.fn();
    //       cancel = vi.fn().mockImplementation(() => {
    //         this.status = "canceled";
    //         this.emitter.emit("task-cancel", { taskId: this.taskId, autoStart: true });
    //       });
    //     }

    //     const task1 = new BiliDownloadVideoTask();
    //     const task2 = new BiliDownloadVideoTask();
    //     const task3 = new BiliDownloadVideoTask();
    //     taskQueue.addTask(task1, false);
    //     taskQueue.addTask(task2, false);
    //     taskQueue.addTask(task3, false);
    //     expect(task1.exec).toHaveBeenCalled();
    //     expect(task2.exec).toHaveBeenCalled();
    //     expect(task3.exec).not.toHaveBeenCalled();
    //     task1.cancel();
    //     expect(task3.exec).toHaveBeenCalled();
    //   });
    // });
  });
});
