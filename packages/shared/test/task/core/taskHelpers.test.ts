import { afterEach, describe, expect, it, vi } from "vitest";
import { appConfig } from "../../../src/config.js";
import { APP_DEFAULT_CONFIG, TaskType } from "../../../src/enum.js";
import { sendNotify } from "../../../src/notify.js";
import { sendTaskNotify, taskQueue } from "../../../src/task/core/taskHelpers.js";

import type { AbstractTask } from "../../../src/task/core/AbstractTask.js";

vi.mock("../../../src/notify.js", () => ({ sendNotify: vi.fn() }));

describe("下载任务通知", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
  });

  it.each([
    [TaskType.douyuDownload, "success", 1],
    [TaskType.douyuDownload, "failure", 0],
    [TaskType.biliDownload, "success", 0],
    [TaskType.biliDownload, "failure", 1],
  ] as const)("%s 的 %s 通知只读取对应平台的设置", (type, event, count) => {
    const config = structuredClone(APP_DEFAULT_CONFIG);
    config.notification.task.douyuDownload = ["success"];
    config.notification.task.download = ["failure"];
    vi.spyOn(appConfig, "getAll").mockReturnValue(config);
    vi.spyOn(taskQueue, "queryTask").mockReturnValue({
      taskId: "test",
      name: "下载测试",
      type,
      startTime: 0,
      getDuration: () => 0,
    } as AbstractTask);

    sendTaskNotify(event, "test");

    expect(sendNotify).toHaveBeenCalledTimes(count);
  });
});
