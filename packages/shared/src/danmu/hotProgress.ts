import fs from "fs-extra";
import path from "node:path";
import { compile } from "ass-compiler";
import { parseXmlFile } from "./index.js";
import { createCanvas, Path2D } from "@napi-rs/canvas";

import type { HotProgressOptions } from "@biliLive-tools/types";

export const genTimeData = async (input: string): Promise<number[]> => {
  const ext = path.extname(input);
  if (ext === ".xml") {
    const { danmuku } = await parseXmlFile(input);
    return danmuku.map((item) => {
      const p = item["@_p"] as string;
      return Math.floor(Number(p.split(",")[0]));
    });
  } else if (ext === ".ass") {
    const content = await fs.readFile(input, "utf-8");
    const assData = compile(content, {});
    return assData["dialogues"].map((item) => Math.floor(item.start));
  } else {
    throw new Error("not support file");
  }
};

// 上下两层共用一条路径，分别表示未播放和已播放的颜色，保留抗锯齿边缘的透明度。
export const generateDanmakuImage = async (
  input: string,
  {
    width,
    duration,
    height = 60,
    interval = 30,
    color = "#f9f5f3",
    fillColor = "#333333",
  }: HotProgressOptions & { width: number; duration: number },
) => {
  if (!Number.isInteger(width) || width <= 0 || !Number.isInteger(height) || height <= 0) {
    throw new Error("高能进度条宽高必须为正整数");
  }
  if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(interval) || interval <= 0) {
    throw new Error("视频时长和高能进度条采样间隔必须为正数");
  }

  // 按时间直接分桶，无需排序。采样点比像素还密时，按列合并。
  const step = Math.max(interval, duration / width);
  const counts = new Uint32Array(Math.ceil(duration / step));
  let peak = 0;
  for (const time of await genTimeData(input)) {
    if (time >= 0 && time < duration) {
      const index = Math.floor(time / step);
      peak = Math.max(peak, ++counts[index]);
    }
  }

  const canvas = createCanvas(width, height * 2);
  if (peak > 0) {
    const ctx = canvas.getContext("2d");
    const curve = new Path2D();
    // 预留半个像素，避免峰顶、基线和上下两层之间的笔画被裁剪。
    const y = (i: number) => height - 0.5 - (counts[i] / peak) * (height - 1);
    const dx = (step / duration) * width;
    curve.moveTo(0, y(0));
    for (let i = 0; i < counts.length - 1; i++) {
      curve.quadraticCurveTo(i * dx, y(i), (i + 0.5) * dx, (y(i) + y(i + 1)) / 2);
    }
    curve.lineTo((counts.length - 1) * dx, y(counts.length - 1));
    curve.lineTo(width, y(counts.length - 1));

    ctx.strokeStyle = color;
    ctx.stroke(curve);
    ctx.translate(0, height);
    ctx.strokeStyle = fillColor;
    ctx.stroke(curve);
  }
  return canvas.encode("png");
};
