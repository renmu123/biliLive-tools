import { describe, it, expect, vi, beforeEach } from "vitest";
import BiliCheckQueue from "../../src/task/BiliCheckQueue.js";
import biliApi from "../../src/task/bili.js";

import type { AppConfig } from "../../src/config.js";

vi.mock("./bili.js");

describe("BiliCheckQueue", () => {
  let appConfig: AppConfig;
  let queue: BiliCheckQueue;

  beforeEach(() => {
    appConfig = { data: { biliUpload: { checkInterval: 600 } } } as AppConfig;
    queue = new BiliCheckQueue({ appConfig });
  });

  it("should add a new item to the list", () => {
    queue.add({ aid: 1, uid: 123 });
    expect(queue.list).toHaveLength(1);
    expect(queue.list[0]).toMatchObject({ aid: 1, uid: 123, status: "pending" });
  });

  it("should not add duplicate items to the list", () => {
    queue.add({ aid: 1, uid: 123 });
    queue.add({ aid: 1, uid: 123 });
    expect(queue.list).toHaveLength(1);
  });

  it("should filter out items older than 24 hours", async () => {
    const oldItem = {
      aid: 1,
      uid: 123,
      startTime: Date.now() - 1000 * 60 * 60 * 25,
      status: "pending",
    } as const;
    queue.list.push(oldItem);
    const expired = vi.fn();
    queue.once("update:1", expired);
    await queue.check();
    expect(queue.list).toHaveLength(0);
    expect(expired).not.toHaveBeenCalled();
    expect(queue.listenerCount("update:1")).toBe(0);
  });

  it("should update item status to completed if state is 0", async () => {
    queue.add({ aid: 1, uid: 123 });
    const media = {
      Archive: { aid: 1, state: 0, title: "测试", state_desc: "通过" },
      stat: { aid: 1 },
    };
    // @ts-ignore
    vi.spyOn(biliApi, "getArchives").mockResolvedValue({ arc_audits: [media] });
    const onUpdate = vi.fn();
    queue.once("update:1", onUpdate);
    await queue.check();
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith("completed", media.Archive);
  });

  it("同一轮查询中，拒审和通过的稿件分别收到自己的审核结果", async () => {
    queue.add({ aid: 1, uid: 123 });
    queue.add({ aid: 2, uid: 123 });
    const rejected = { aid: 1, state: -2, title: "A", state_desc: "未通过" };
    const approved = { aid: 2, state: 0, title: "B", state_desc: "通过" };
    vi.spyOn(biliApi, "getArchives").mockResolvedValue({
      arc_audits: [{ Archive: approved }, { Archive: rejected }],
    } as Awaited<ReturnType<typeof biliApi.getArchives>>);
    const first = vi.fn();
    const second = vi.fn();
    queue.once("update:1", first);
    queue.once("update:2", second);

    await queue.check();
    expect(first).toHaveBeenCalledExactlyOnceWith("error", rejected);
    expect(second).toHaveBeenCalledExactlyOnceWith("completed", approved);
    expect(queue.eventNames()).toHaveLength(0);
  });

  it("查询期间追加分 P 时，旧结果不能触发当前稿件的回调", async () => {
    const media = { aid: 1, state: 0, title: "A", state_desc: "通过" };
    vi.spyOn(biliApi, "getArchives").mockResolvedValue({
      arc_audits: [{ Archive: media }],
    } as Awaited<ReturnType<typeof biliApi.getArchives>>);
    const first = vi.fn();
    const appended = vi.fn();
    queue.add({ aid: 1, uid: 123 });
    queue.once("update:1", first);
    const checking = queue.check();
    queue.add({ aid: 1, uid: 123 });
    queue.once("update:1", appended);

    await checking;
    expect(first).not.toHaveBeenCalled();
    expect(appended).not.toHaveBeenCalled();
    expect(queue.list).toHaveLength(1);
    await queue.check();
    expect(first).toHaveBeenCalledExactlyOnceWith("completed", media);
    expect(appended).toHaveBeenCalledExactlyOnceWith("completed", media);
    expect(queue.eventNames()).toHaveLength(0);
  });

  it("should not update item status if state is -30 or -6", async () => {
    queue.add({ aid: 1, uid: 123 });
    const media = {
      Archive: { aid: 1, state: -30, title: "测试", state_desc: "未通过" },
      stat: { aid: 1 },
    };
    // @ts-ignore
    vi.spyOn(biliApi, "getArchives").mockResolvedValue({ arc_audits: [media] });

    await queue.check();

    expect(queue.list[0].status).toBe("pending");
  });

  it("should remove items with pending status after check", async () => {
    queue.add({ aid: 1, uid: 123 });
    const media = { Archive: { aid: 1, state: 0 }, stat: { aid: 1 } };
    // @ts-ignore
    vi.spyOn(biliApi, "getArchives").mockResolvedValue({ arc_audits: [media] });

    await queue.check();

    expect(queue.list).toHaveLength(0);
  });
  it("should first use getArchives", async () => {
    queue.add({ aid: 1, uid: 123 });
    const media = { Archive: { aid: 1, state: 0 }, stat: { aid: 1 } };

    const getArchivesSpy = vi
      .spyOn(biliApi, "getArchives")
      // @ts-ignore
      .mockResolvedValue({ arc_audits: [media] });
    const getPlatformArchiveDetailSpy = vi.spyOn(biliApi, "getPlatformArchiveDetail");

    await queue.check();

    expect(getArchivesSpy).toHaveBeenCalled();
    expect(getPlatformArchiveDetailSpy).not.toHaveBeenCalled();
  });
  it("should use getPlatformArchiveDetail if getArchives can not get", async () => {
    queue.add({ aid: 1, uid: 123 });
    const media = { Archive: { aid: 2, state: 0 }, stat: { aid: 2 } };

    const getArchivesSpy = vi
      .spyOn(biliApi, "getArchives")
      // @ts-ignore
      .mockResolvedValue({ arc_audits: [media] });
    const getPlatformArchiveDetailSpy = vi
      .spyOn(biliApi, "getPlatformArchiveDetail")
      // @ts-ignore
      .mockResolvedValue({ archive: { aid: 1, state: 0 } });

    const onUpdate = vi.fn();
    queue.once("update:1", onUpdate);
    await queue.check();

    expect(onUpdate).toHaveBeenCalledExactlyOnceWith(
      "completed",
      expect.objectContaining({ aid: 1 }),
    );
    expect(getArchivesSpy).toHaveBeenCalled();
    expect(getPlatformArchiveDetailSpy).toHaveBeenCalled();
  });
  it("should just remove if not be found by getArchives or getPlatformArchiveDetail", async () => {
    queue.add({ aid: 1, uid: 123 });
    const media = { Archive: { aid: 2, state: 0 }, stat: { aid: 2 } };

    const getArchivesSpy = vi
      .spyOn(biliApi, "getArchives")
      // @ts-ignore
      .mockResolvedValue({ arc_audits: [media] });
    const getPlatformArchiveDetailSpy = vi
      .spyOn(biliApi, "getPlatformArchiveDetail")
      .mockRejectedValue(new Error("not found"));
    const onUpdate = vi.fn();
    queue.once("update:1", onUpdate);
    queue.once("update:2", vi.fn());

    await queue.check();

    expect(getArchivesSpy).toHaveBeenCalled();
    expect(getPlatformArchiveDetailSpy).toHaveBeenCalled();
    expect(queue.list).toHaveLength(0);
    expect(onUpdate).not.toHaveBeenCalled();
    expect(queue.listenerCount("update:1")).toBe(0);
    expect(queue.listenerCount("update:2")).toBe(1);
  });

  it("should call checkLoop at specified intervals", async () => {
    const checkSpy = vi.spyOn(queue, "check");
    const setTimeoutSpy = vi.spyOn(global, "setTimeout");

    await queue.checkLoop();

    expect(checkSpy).toHaveBeenCalled();
    expect(setTimeoutSpy).toHaveBeenCalledWith(queue.checkLoop, 600 * 1000);
  });
});
