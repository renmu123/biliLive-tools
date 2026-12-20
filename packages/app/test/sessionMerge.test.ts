// @vitest-environment node
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { commonApi, recordHistoryApi } from "@renderer/apis";
import {
  prepareSessionMergeFiles,
  type MergeSession,
} from "../src/renderer/src/pages/streamerDetail/sessionMerge";

vi.mock("@renderer/apis", () => ({
  commonApi: { fileExists: vi.fn() },
  recordHistoryApi: { getFileInfo: vi.fn() },
}));
vi.mock("@renderer/utils", () => vi.importActual("../src/renderer/src/utils"));
vi.mock("../src/renderer/src/utils/security", () => ({ verifyBiliKey: vi.fn() }));

const clip = (id: number, start = id * 1000): MergeSession["clips"][number] => ({
  id,
  title: `片段${id}`,
  record_start_time: start,
  record_end_time: start + 1000,
  video_file: `C:\\recordings\\${id}.flv`,
});

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("window", { path: path.win32 });
  vi.mocked(commonApi.fileExists).mockResolvedValue(true);
  vi.mocked(recordHistoryApi.getFileInfo).mockImplementation(async (id) => ({
    videoFilePath: `C:\\recordings\\${id}.mp4`,
    videoFileId: String(id),
    videoFileExt: "",
    danmaFileId: String(id),
    danmaFileExt: "ass",
    danmaFilePath: `C:\\recordings\\${id}.ass`,
  }));
});

afterEach(() => vi.unstubAllGlobals());

describe("场次合并文件准备", () => {
  it("按录制时间排序，使用实际视频路径及 XML，不使用优先返回的 ASS", async () => {
    const clips = [clip(3, 1000), clip(2, 2000), clip(1, 1000)];
    const files = await prepareSessionMergeFiles(clips, true);
    expect(files).toEqual(
      [1, 3, 2].map((id) => ({
        videoPath: `C:\\recordings\\${id}.mp4`,
        danmakuPath: `C:\\recordings\\${id}.xml`,
      })),
    );
    expect(clips.map((item) => item.id)).toEqual([3, 2, 1]);
    expect(commonApi.fileExists).toHaveBeenCalledTimes(3);
  });

  it("只有一个视频时提示无需合并，空场次也不会请求文件", async () => {
    await expect(prepareSessionMergeFiles([clip(1)], true)).rejects.toThrow(
      "只有一个视频，无需合并",
    );
    await expect(prepareSessionMergeFiles([], true)).rejects.toThrow("暂无视频可合并");
    expect(recordHistoryApi.getFileInfo).not.toHaveBeenCalled();
  });

  it("缺少视频时终止，避免悄悄漏掉片段", async () => {
    vi.mocked(recordHistoryApi.getFileInfo).mockRejectedValueOnce("视频文件不存在");
    await expect(prepareSessionMergeFiles([clip(1), clip(2)], true)).rejects.toThrow(
      "请检查视频文件是否存在",
    );
  });

  it("弹幕缺失时提示补齐 XML 或关闭弹幕合并", async () => {
    vi.mocked(commonApi.fileExists).mockResolvedValueOnce(false);
    await expect(prepareSessionMergeFiles([clip(1), clip(2)], true)).rejects.toThrow(
      "取消勾选「合并弹幕」",
    );
  });

  it("关闭弹幕合并后不要求 XML 存在", async () => {
    vi.mocked(commonApi.fileExists).mockResolvedValue(false);
    expect(await prepareSessionMergeFiles([clip(1), clip(2)], false)).toHaveLength(2);
    expect(commonApi.fileExists).not.toHaveBeenCalled();
  });

  it("未记录结束时间的片段在视频可读取时也参与合并", async () => {
    const files = await prepareSessionMergeFiles(
      [{ ...clip(1), record_end_time: undefined }, clip(2)],
      false,
    );
    expect(files.map((file) => file.videoPath)).toEqual([
      "C:\\recordings\\1.mp4",
      "C:\\recordings\\2.mp4",
    ]);
  });

  it("重复文件只合并一次，去重后只有一个视频时不提交", async () => {
    expect(await prepareSessionMergeFiles([clip(1), clip(1), clip(2)], false)).toHaveLength(2);
    await expect(prepareSessionMergeFiles([clip(1), clip(1)], false)).rejects.toThrow(
      "只有一个视频，无需合并",
    );
  });
});
