import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import { biliApi } from "@biliLive-tools/shared/task/bili.js";
import * as video from "@biliLive-tools/shared/task/video.js";
import router from "../src/routes/task.js";

const config = { title: "压制投稿", tag: ["测试"] };

async function startBurn(uploadOptions: {
  upload: boolean;
  aid?: number;
  removeOriginAfterUploadCheck?: boolean;
}) {
  const task = Object.assign(new EventEmitter(), { taskId: "burn", output: "out/burned.mp4" });
  vi.spyOn(video, "burn").mockResolvedValue(task as any);
  const add = vi.spyOn(biliApi, "addMedia").mockResolvedValue({} as any);
  const edit = vi.spyOn(biliApi, "editMedia").mockResolvedValue({} as any);
  const handler = router.stack.find((route) => route.path === "/task/burn")!.stack[0];
  const body = {
    files: { videoFilePath: "source.mp4", subtitleFilePath: "danmu.xml" },
    output: "burned.mp4",
    options: {
      savePath: "out",
      uploadOptions: { uid: 42, config, filePath: "source.mp4", ...uploadOptions },
    },
  };
  await handler({ request: { body } } as any, async () => {});
  return { task, add, edit };
}

describe("压制完成后自动投稿", () => {
  afterEach(() => vi.restoreAllMocks());

  it.each([
    { aid: undefined, enabled: true, action: "deleteAfterCheck" },
    { aid: 123, enabled: true, action: "deleteAfterCheck" },
    { aid: undefined, enabled: false, action: "none" },
    { aid: 123, enabled: undefined, action: "none" },
  ])("只上传压制成片，aid=$aid，审核后清理=$enabled", async ({ aid, enabled, action }) => {
    const { task, add, edit } = await startBurn({
      upload: true,
      aid,
      removeOriginAfterUploadCheck: enabled,
    });
    expect(add).not.toHaveBeenCalled();
    expect(edit).not.toHaveBeenCalled();

    task.emit("task-end");
    const options = { afterUploadDeletAction: action };
    if (aid) {
      expect(edit).toHaveBeenCalledExactlyOnceWith(aid, [task.output], config, 42, options);
      expect(add).not.toHaveBeenCalled();
    } else {
      expect(add).toHaveBeenCalledExactlyOnceWith([task.output], config, 42, options);
      expect(edit).not.toHaveBeenCalled();
    }
  });

  it.each([
    { upload: false, event: "task-end" },
    { upload: true, event: "task-error" },
    { upload: true, event: "task-cancel" },
  ])("自动上传=$upload，收到 $event 时不创建投稿任务", async ({ upload, event }) => {
    const { task, add, edit } = await startBurn({ upload, removeOriginAfterUploadCheck: true });
    task.emit(event);
    expect(add).not.toHaveBeenCalled();
    expect(edit).not.toHaveBeenCalled();
  });
});
