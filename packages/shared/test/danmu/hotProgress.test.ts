import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import ffmpeg from "@renmu/fluent-ffmpeg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateDanmakuImage } from "../../src/danmu/hotProgress.js";
import { genHotProgress } from "../../src/task/danmu.js";
import { ComplexFilter } from "../../src/task/video.js";
import * as utils from "../../src/utils/index.js";

describe("高能进度条", () => {
  let dir: string;
  let input: string;
  const options = {
    width: 64,
    height: 10,
    duration: 4,
    interval: 1,
    color: "#fff",
    fillColor: "#000",
  };

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "hot-progress-"));
    input = join(dir, "test.xml");
    vi.spyOn(utils, "getTempPath").mockReturnValue(dir);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await rm(dir, { recursive: true, force: true });
  });

  async function writeDanmu(times: number[]) {
    await writeFile(input, `<i>${times.map((t) => `<d p="${t},1">测试</d>`).join("")}</i>`);
  }

  async function pixels(png: Buffer) {
    const image = await loadImage(png);
    const ctx = createCanvas(image.width, image.height).getContext("2d");
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, image.width, image.height);
  }

  it("两层曲线保留透明背景、半透明边缘和黑色覆盖色", async () => {
    await writeDanmu([3, 1, 1.2, 0]);
    const image = await pixels(await generateDanmakuImage(input, options));
    expect([image.width, image.height]).toEqual([64, 20]);
    const alpha = Array.from(image.data.filter((_, i) => i % 4 === 3));
    expect(alpha.slice(0, 640)).toEqual(alpha.slice(640));
    expect(alpha).toContain(0);
    expect(alpha.some((a) => a > 0 && a < 255)).toBe(true);
    const i = alpha.findIndex((a) => a > 128);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(image.data[i * 4]).toBe(255);
    expect(image.data[(i + 640) * 4]).toBe(0);
  });

  it("时长不足一个采样间隔时曲线仍然完整", async () => {
    await writeDanmu([1]);
    const image = await pixels(await generateDanmakuImage(input, { ...options, interval: 30 }));
    expect(image.data[3]).toBe(255);
    expect(image.data[64 * 4 - 1]).toBe(255);
  });

  it("没有有效弹幕时不改变视频背景", async () => {
    await writeDanmu([-1, 4, 10]);
    const image = await pixels(await generateDanmakuImage(input, options));
    expect(image.data.every((value) => value === 0)).toBe(true);
  });

  it("拒绝无效采样间隔", async () => {
    await expect(generateDanmakuImage(input, { ...options, interval: 0 })).rejects.toThrow(
      "采样间隔",
    );
  });

  it("长视频的进度帧数受采样间隔和宽度限制", async () => {
    await writeDanmu([0, 30]);
    const long = { duration: 10800, interval: 30, width: 1920 };
    expect((await genHotProgress(input, long)).steps).toBe(360);
    expect((await genHotProgress(input, { ...long, interval: 1 })).steps).toBe(1920);
  });

  const hasFFmpeg = spawnSync("ffmpeg", ["-version"], { windowsHide: true }).status === 0;
  it.skipIf(!hasFFmpeg)("实际合成时进度从左向右推进，不改变背景或主视频帧数", async () => {
    await writeDanmu([0, 1, 2, 3]);
    const progress = await genHotProgress(input, options);
    const filters = new ComplexFilter();
    const output = filters.addHotProgressFilter("0:v", progress);
    const command = ffmpeg()
      .input("color=gray:s=64x32:r=2:d=4")
      .inputFormat("lavfi")
      .input(progress.filePath)
      .inputOptions("-framerate", String(progress.steps))
      .complexFilter(filters.getFilters(), output)
      .outputOptions("-pix_fmt yuv420p")
      .format("rawvideo")
      .output("pipe:1");
    const frames = execFileSync("ffmpeg", ["-v", "error", ...command._getArguments()], {
      windowsHide: true,
      timeout: 5000,
    });
    const frameSize = 64 * 32 * 1.5;
    expect(frames.length).toBe(8 * frameSize);
    const line = 64 * (32 - options.height);
    expect(frames[line + 16]).toBeGreaterThan(220);
    expect(frames[4 * frameSize + line + 16]).toBeLessThan(30);
    expect(frames[4 * frameSize + line + 48]).toBeGreaterThan(220);
    expect(frames[4 * frameSize + line + 64]).toBe(frames[0]);
  });
});
