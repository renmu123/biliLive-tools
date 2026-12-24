import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

import { expect, describe, it, vi } from "vitest";
import {
  escaped,
  getHardwareAcceleration,
  countByIntervalInSeconds,
  normalizePoints,
  isBetweenTime,
  parseSavePath,
  isBetweenTimeRange,
  buildRoomLink,
  RGB2BGR,
} from "../../src/utils/index";

export const __dirname = dirname(fileURLToPath(import.meta.url));

describe("escaped", () => {
  it("should escape special characters in the string", () => {
    const input = "C:\\path\\to\\file.txt";
    const output = escaped(input);
    expect(output).toEqual("C\\\\:/path/to/file.txt");
  });

  it("should escape colons in the string", () => {
    const input = "file:with:colons.txt";
    const output = escaped(input);
    expect(output).toEqual("file\\\\:with\\\\:colons.txt");
  });

  it.each([
    ["[live]clip.ass", String.raw`\[live\]clip.ass`],
    ["it's.ass", String.raw`it\\\'s.ass`],
    ["a;b.ass", String.raw`a\;b.ass`],
    ["a,b.ass", String.raw`a\,b.ass`],
    ["a=b.ass", String.raw`a\\=b.ass`],
    [" leading.ass", String.raw`\\ leading.ass`],
  ])("转义 FFmpeg 滤镜中的字幕文件名 %s", (file, expected) => {
    expect(escaped(file)).toBe(expected);
  });
});

describe("RGB2BGR", () => {
  it.each([
    ["#112233", "#332211"],
    ["112233", "#332211"],
    ["#11223344", "#bb332211"],
    ["#11223300", "#ff332211"],
    ["#112233FF", "#00332211"],
  ])("should convert %s to %s", (input, expected) => {
    expect(RGB2BGR(input)).toBe(expected);
  });

  it("should preserve alpha when reverseAlpha is false", () => {
    expect(RGB2BGR("aAbBcCdD", false)).toBe("#dDcCbBaA");
  });

  it.each(["#12345", "#1234567", "#123456789", "#GGHHII", "rgba(1, 2, 3, 4)"])(
    "should reject invalid color %s",
    (input) => {
      expect(() => RGB2BGR(input)).toThrow(
        "Invalid color format. Expected hex string like '#RRGGBB' or '#RRGGBBAA'.",
      );
    },
  );
});

describe.concurrent("getHardwareAcceleration", () => {
  it("should return 'nvenc' for NVIDIA encoder", () => {
    const encoder = "h264_nvenc";
    const acceleration = getHardwareAcceleration(encoder);
    expect(acceleration).toEqual("nvenc");
  });

  it("should return 'qsv' for Intel Quick Sync Video encoder", () => {
    const encoder = "h264_qsv";
    const acceleration = getHardwareAcceleration(encoder);
    expect(acceleration).toEqual("qsv");
  });

  it("should return 'amf' for AMD Advanced Media Framework encoder", () => {
    const encoder = "h264_amf";
    const acceleration = getHardwareAcceleration(encoder);
    expect(acceleration).toEqual("amf");
  });

  it("should return 'copy' for 'copy' encoder", () => {
    const encoder = "copy";
    const acceleration = getHardwareAcceleration(encoder);
    expect(acceleration).toEqual("copy");
  });

  it("should return 'cpu' for software encoders", () => {
    const encoder = "libx264";
    const acceleration = getHardwareAcceleration(encoder);
    expect(acceleration).toEqual("cpu");
  });

  it("should return 'videotoolbox' for Apple videotoolbox encoders h264_videotoolbox", () => {
    const encoder = "h264_videotoolbox";
    const acceleration = getHardwareAcceleration(encoder);
    expect(acceleration).toEqual("videotoolbox");
  });

  it("should return 'videotoolbox' for Apple videotoolbox encoders hevc_videotoolbox", () => {
    const encoder = "hevc_videotoolbox";
    const acceleration = getHardwareAcceleration(encoder);
    expect(acceleration).toEqual("videotoolbox");
  });

  it("should return 'videotoolbox' for Apple videotoolbox encoders av1_videotoolbox", () => {
    const encoder = "av1_videotoolbox";
    const acceleration = getHardwareAcceleration(encoder);
    expect(acceleration).toEqual("videotoolbox");
  });

  it("should throw an error for unknown encoder", () => {
    const encoder = "unknown_encoder";
    expect(() => {
      // @ts-ignore
      getHardwareAcceleration(encoder);
    }).toThrowError("未知的编码器: unknown_encoder");
  });
});

describe("buildRoomLink", () => {
  it("should return bilibili live room link", () => {
    const result = buildRoomLink("bilibili", "123456");
    expect(result).toBe("https://live.bilibili.com/123456");
  });

  it("should return bilibili live room link for case insensitive platform", () => {
    const result = buildRoomLink("BILIBILI", "123456");
    expect(result).toBe("https://live.bilibili.com/123456");
  });

  it("should return huya live room link", () => {
    const result = buildRoomLink("huya", "123456");
    expect(result).toBe("https://www.huya.com/123456");
  });

  it("should return douyu live room link", () => {
    const result = buildRoomLink("douyu", "123456");
    expect(result).toBe("https://www.douyu.com/123456");
  });

  it("should return douyin live room link", () => {
    const result = buildRoomLink("douyin", "123456");
    expect(result).toBe("https://live.douyin.com/123456");
  });

  it("should return null for unsupported platform", () => {
    const result = buildRoomLink("unknown", "123456");
    expect(result).toBe(null);
  });

  it("should return null for empty platform", () => {
    const result = buildRoomLink("", "123456");
    expect(result).toBe(null);
  });

  it("should handle special characters in roomId", () => {
    const result = buildRoomLink("bilibili", "test_room-123");
    expect(result).toBe("https://live.bilibili.com/test_room-123");
  });
});

describe("countByIntervalInSeconds", () => {
  it("should group by 5 seconds and keep empty buckets on boundaries", () => {
    const result = countByIntervalInSeconds([0, 4.999, 5, 12.3], 5, 15);

    expect(result).toEqual([
      { start: 0, count: 2 },
      { start: 5, count: 1 },
      { start: 10, count: 1 },
      { start: 15, count: 0 },
    ]);
  });
});

// describe("parseSavePath", () => {
//   it("should return the absolute path if the input path is already absolute", async () => {
//     const input = "C:\\videos\\video.mp4";
//     const options = { saveType: 2, savePath: "C:/output" } as const;
//     const result = await parseSavePath(input, options, false);
//     expect(result).toEqual("C:\\output");
//   });

//   it("should return the joined path if the input path is relative", async () => {
//     const input = "C:\\videos\\video.mp4";
//     const options = { saveType: 2, savePath: "output" } as const;
//     const result = await parseSavePath(input, options, false);
//     expect(result).toEqual("C:\\videos\\output");
//   });

//   it("should return the video directory if the saveType is 1", async () => {
//     const input = "C:\\videos\\video.mp4";
//     const options = { saveType: 1, savePath: "" } as const;
//     const result = await parseSavePath(input, options, false);
//     expect(result).toEqual("C:\\videos");
//   });

//   it("should throw an error for invalid saveType", async () => {
//     const input = "C:\\videos\\video.mp4";
//     const options = { saveType: 3, savePath: "" } as const;
//     // @ts-ignore
//     await expect(parseSavePath(input, options, false)).rejects.toThrow("保存类型错误");
//   });

//   // it("should create the directory if it does not exist", async () => {
//   //   const input = "C:/videos/video.mp4";
//   //   const options = { saveType: 2, savePath: "new_output" } as const;
//   //   const result = await parseSavePath(input, options, true);
//   //   expect(result).toEqual("C:/videos/new_output");
//   //   // 这里可以添加额外的检查，确保目录确实被创建
//   // });
// });

describe("normalizePoints", () => {
  it("should normalize points to the given width and height", () => {
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 20, y: 20 },
    ];
    const width = 100;
    const height = 100;
    const result = normalizePoints(points, width, height);
    expect(result).toEqual([
      { x: 0, y: 0 },
      { x: 50, y: 50 },
      { x: 100, y: 100 },
    ]);
  });

  it("should handle points with negative coordinates", () => {
    const points = [
      { x: -10, y: -10 },
      { x: 0, y: 0 },
      { x: 10, y: 10 },
    ];
    const width = 100;
    const height = 100;
    const result = normalizePoints(points, width, height);
    expect(result).toEqual([
      { x: 0, y: 0 },
      { x: 50, y: 50 },
      { x: 100, y: 100 },
    ]);
  });

  it("should handle points with different ranges", () => {
    const points = [
      { x: 0, y: 0 },
      { x: 5, y: 15 },
      { x: 10, y: 30 },
    ];
    const width = 100;
    const height = 100;
    const result = normalizePoints(points, width, height);
    expect(result).toEqual([
      { x: 0, y: 0 },
      { x: 50, y: 50 },
      { x: 100, y: 100 },
    ]);
  });

  it("should handle points with zero width and height", () => {
    const points = [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
    ];
    const width = 0;
    const height = 0;
    const result = normalizePoints(points, width, height);
    expect(result).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ]);
  });

  it("should handle points with single point", () => {
    const points = [
      { x: 5, y: 5 },
      { x: 5, y: 5 },
    ];
    const width = 100;
    const height = 100;
    const result = normalizePoints(points, width, height);
    expect(result).toEqual([
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ]);
  });
});

describe.concurrent("isBetweenTime", () => {
  it("should return true when current time is between start and end time", () => {
    const appConfig = {
      getAll: vi.fn().mockReturnValue({
        task: { ffmpegMaxNum: -1, douyuDownloadMaxNum: -1, biliUploadMaxNum: -1 },
      }),
    };
    // @ts-ignore
    const currentTime = new Date("2022-01-01T12:00:00");
    const timeRange: [string, string] = ["10:00:00", "14:00:00"];

    const result = isBetweenTime(currentTime, timeRange);

    expect(result).toBe(true);
  });

  it("should return false when current time is before start time", () => {
    const currentTime = new Date("2022-01-01T09:00:00");
    const timeRange: [string, string] = ["10:00:00", "14:00:00"];

    const result = isBetweenTime(currentTime, timeRange);

    expect(result).toBe(false);
  });

  it("should return false when current time is after end time", () => {
    const currentTime = new Date("2022-01-01T15:00:00");
    const timeRange: [string, string] = ["10:00:00", "14:00:00"];

    const result = isBetweenTime(currentTime, timeRange);

    expect(result).toBe(false);
  });

  it("should return true when start and end time are not provided", () => {
    const currentTime = new Date("2022-01-01T12:00:00");
    const timeRange: [string, string] = ["", ""];

    const result = isBetweenTime(currentTime, timeRange);

    expect(result).toBe(true);
  });

  it("should return true when current time is between start and end time", () => {
    const currentTime = new Date("2022-01-01T04:00:00");
    const timeRange: [string, string] = ["22:00:00", "06:00:00"];

    const result = isBetweenTime(currentTime, timeRange);

    expect(result).toBe(true);
  });
});

describe("isBetweenTimeRange", () => {
  it("should return true when range is undefined", () => {
    const result = isBetweenTimeRange(undefined);
    expect(result).toBe(true);
  });

  it("should return true when range is empty array", () => {
    const result = isBetweenTimeRange([]);
    expect(result).toBe(true);
  });

  it("should return true when range length is not 2", () => {
    // @ts-ignore
    const result = isBetweenTimeRange(["10:00:00"]);
    expect(result).toBe(true);
  });

  it("should return true when current time is within normal time range", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2022, 0, 1, 14, 0, 0));

    const result = isBetweenTimeRange(["10:00:00", "18:00:00"]);
    expect(result).toBe(true);

    vi.useRealTimers();
  });

  it("should return false when current time is outside normal time range", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2022, 0, 1, 20, 0, 0));

    const result = isBetweenTimeRange(["10:00:00", "18:00:00"]);
    expect(result).toBe(false);

    vi.useRealTimers();
  });

  it("should return true when current time is within overnight time range", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2022, 0, 1, 2, 0, 0));

    const result = isBetweenTimeRange(["22:00:00", "06:00:00"]);
    expect(result).toBe(true);

    vi.useRealTimers();
  });

  it("should return false when current time is outside overnight time range", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2022, 0, 1, 10, 0, 0));

    const result = isBetweenTimeRange(["22:00:00", "06:00:00"]);
    expect(result).toBe(false);

    vi.useRealTimers();
  });
});
