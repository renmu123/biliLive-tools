import { basename } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { WebVideoUploader } from "@renmu/bili-api";
import { appConfig } from "@biliLive-tools/shared/config.js";
import { BiliPartVideoTask, handleListTask, taskQueue } from "@biliLive-tools/shared/task/task.js";
import router from "../src/routes/task.js";

const edit = router.stack.find((route) => route.path === "/task/editVideoPartName")!.stack[0];

async function rename(taskId: string, partName: string) {
  const ctx = { request: { body: { taskId, partName } } } as any;
  await edit(ctx, async () => {});
  return ctx.body;
}

describe("队列编辑分 P 标题", () => {
  afterEach(() => vi.restoreAllMocks());

  it("任务不存在时返回修改失败的原因", async () => {
    await expect(rename("missing", "renamed")).rejects.toThrow("任务不存在");
  });

  it("连续修改后队列和上传器均使用最新标题，并保留文件大小", async () => {
    vi.spyOn(appConfig, "get").mockReturnValue(undefined);
    const uploader = new WebVideoUploader({ path: import.meta.filename, title: "part" });
    const task = new BiliPartVideoTask(
      uploader,
      { name: "上传视频：part", pid: "parent", limitTime: [], uid: 1 },
      {},
    );
    task.extra = { ...task.extra, fileSize: 1024 };
    taskQueue.queue.push(task);
    try {
      for (const title of ["renamed", "第二次修改"]) {
        expect(await rename(task.taskId, title)).toEqual({ code: 0 });
        expect(uploader.title).toBe(title);
        const item = handleListTask().find((item) => item.taskId === task.taskId);
        expect(item?.name).toBe(`上传视频：${title}(${basename(uploader.filePath)})`);
        expect(item?.extra).toMatchObject({ title, fileSize: 1024 });
      }
    } finally {
      taskQueue.remove(task.taskId);
    }
  });
});
