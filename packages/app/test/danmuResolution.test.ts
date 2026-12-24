import { describe, expect, it } from "vitest";
import { shouldWarnDanmuResolution } from "../src/renderer/src/pages/Home/danmuResolution";

describe("压制页弹幕分辨率提示", () => {
  it.each([
    { width: 1920, height: 800, expected: true },
    { width: 1440, height: 1080, expected: true },
    { width: 1280, height: 720, expected: true },
    { width: 1920, height: 1080, expected: false },
    { width: undefined, height: 800, expected: false },
    { width: 1440, height: undefined, expected: false },
  ])("固定 1920×1080，视频为 $width×$height 时提示为 $expected", ({ width, height, expected }) => {
    expect(
      shouldWarnDanmuResolution(
        { resolution: [1920, 1080], resolutionResponsive: false },
        width,
        height,
      ),
    ).toBe(expected);
  });

  it("自适应视频分辨率时不提示", () => {
    expect(
      shouldWarnDanmuResolution(
        { resolution: [1920, 1080], resolutionResponsive: true },
        1280,
        720,
      ),
    ).toBe(false);
  });
});
