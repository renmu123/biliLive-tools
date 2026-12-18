import fs from "fs-extra";
import { parseSync } from "subtitle";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as video from "@biliLive-tools/shared/task/video.js";
import * as utils from "@biliLive-tools/shared/utils/index.js";
import router from "../src/routes/task.js";

const srtContent = `1
00:00:08,000 --> 00:00:10,000
仅接触起点

2
00:00:09,000 --> 00:00:11,000
跨起点

3
00:00:09,500 --> 00:00:22,000
覆盖整个切片

4
00:00:12,345 --> 00:00:13,678
切片内

5
00:00:19,000 --> 00:00:21,000
跨终点

6
00:00:20,000 --> 00:00:21,000
仅接触终点
`;

function cues(content: string) {
  return parseSync(content).flatMap((node) =>
    node.type === "cue" ? [[node.data.start, node.data.end, node.data.text]] : [],
  );
}

async function post(path: string, body: unknown) {
  const handler = router.stack.find((route) => route.path === path)!.stack[0];
  await handler({ request: { body } } as any, async () => {});
}

describe("视频切片字幕", () => {
  afterEach(() => vi.restoreAllMocks());

  it("独立 SRT 按每段起点归零，相邻切片复用原始字幕，无交集时不写文件", async () => {
    const write = vi.spyOn(fs, "writeFile").mockResolvedValue(undefined);
    await post("/task/cutSubtitle", {
      srtContent,
      videoPath: "video.mp4",
      saveType: 1,
      segments: [
        { start: 10, end: 20, name: "first" },
        { start: 20, end: 21.125, name: "second" },
        { start: 22, end: 23, name: "empty" },
      ],
    });
    expect(write).toHaveBeenCalledTimes(2);
    expect(cues(String(write.mock.calls[0][1]))).toEqual([
      [0, 1000, "跨起点"],
      [0, 10000, "覆盖整个切片"],
      [2345, 3678, "切片内"],
      [9000, 10000, "跨终点"],
    ]);
    expect(cues(String(write.mock.calls[1][1]))).toEqual([
      [0, 1125, "覆盖整个切片"],
      [0, 1000, "跨终点"],
      [0, 1000, "仅接触终点"],
    ]);
  });

  it("压制用的临时字幕裁剪到切片边界，保留原视频时间戳", async () => {
    vi.spyOn(utils, "getTempPath").mockReturnValue("temp");
    const write = vi.spyOn(fs, "writeFile").mockResolvedValue(undefined);
    const cut = vi.spyOn(video, "cut").mockResolvedValue({ taskId: "id" } as any);
    await post("/task/cut", {
      files: { videoFilePath: "video.mp4", srtContent },
      ffmpegOptions: { ss: 10, to: 20 },
      output: "first.mp4",
    });
    expect(write).toHaveBeenCalledOnce();
    expect(cut.mock.calls[0][0].subtitlePath).toBe(write.mock.calls[0][0]);
    expect(cues(String(write.mock.calls[0][1]))).toEqual([
      [10000, 11000, "跨起点"],
      [10000, 20000, "覆盖整个切片"],
      [12345, 13678, "切片内"],
      [19000, 20000, "跨终点"],
    ]);
  });
});
