import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { EventEmitter } from "node:events";
import {
  FFmpegDownloader,
  FFMPEG_KILL_WAIT_MS,
  FFMPEG_START_WAIT_MS,
  FFMPEG_STOP_GRACE_PERIOD_MS,
  FFMPEG_TERM_GRACE_PERIOD_MS,
} from "../../src/downloader/FFmpegDownloader.js";
import { createFFMPEGBuilder, StreamManager, utils } from "../../src/index.js";

// Mock dependencies
vi.mock("../../src/index.js", () => ({
  createFFMPEGBuilder: vi.fn(),
  StreamManager: vi.fn(),
  utils: {
    createTimeoutChecker: vi.fn(),
  },
}));

vi.mock("../../src/utils.js", () => ({
  createFFmpegInvalidStreamChecker: vi.fn(),
  assert: vi.fn(),
}));

describe("FFmpegDownloader", () => {
  let mockFFMPEGBuilder: any;
  let mockFFMPEGProc: EventEmitter & Record<string, any>;
  let mockStreamManager: any;
  let mockTimeoutChecker: any;
  let mockOnEnd: any;
  let mockOnUpdateLiveInfo: any;

  beforeEach(() => {
    // Mock FFMPEG builder
    mockFFMPEGProc = new EventEmitter() as EventEmitter & Record<string, any>;
    mockFFMPEGProc.pid = 12345;
    mockFFMPEGProc.exitCode = null;
    mockFFMPEGProc.signalCode = null;
    mockFFMPEGProc.stdin = new EventEmitter() as EventEmitter & Record<string, any>;
    mockFFMPEGProc.stdin.write = vi.fn(() => {
      mockFFMPEGProc.exitCode = 0;
      mockFFMPEGProc.emit("exit", 0, null);
      return true;
    });
    mockFFMPEGProc.kill = vi.fn((signal: NodeJS.Signals) => {
      mockFFMPEGProc.signalCode = signal;
      mockFFMPEGProc.emit("exit", null, signal);
      return true;
    });
    mockFFMPEGBuilder = {
      input: vi.fn().mockReturnThis(),
      inputOptions: vi.fn().mockReturnThis(),
      outputOptions: vi.fn().mockReturnThis(),
      output: vi.fn().mockReturnThis(),
      on: vi.fn().mockReturnThis(),
      run: vi.fn(),
      kill: vi.fn((signal?: NodeJS.Signals) => {
        mockFFMPEGProc.kill(signal ?? "SIGKILL");
        return mockFFMPEGBuilder;
      }),
      _getArguments: vi.fn().mockReturnValue([]),
      ffmpegProc: mockFFMPEGProc,
    };

    // Mock StreamManager
    mockStreamManager = {
      videoFilePath: "/test/path/video.mp4",
      on: vi.fn(),
      handleVideoStarted: vi.fn(),
      handleVideoCompleted: vi.fn(),
      getExtraDataController: vi.fn(),
    };

    // Mock timeout checker
    mockTimeoutChecker = {
      start: vi.fn(),
      stop: vi.fn(),
      update: vi.fn(),
    };

    // Mock callbacks
    mockOnEnd = vi.fn();
    mockOnUpdateLiveInfo = vi.fn().mockResolvedValue({ title: "Test Title" });

    // Setup mocks
    vi.mocked(createFFMPEGBuilder).mockReturnValue(mockFFMPEGBuilder);
    vi.mocked(StreamManager).mockImplementation(function () {
      return mockStreamManager;
    });
    vi.mocked(utils.createTimeoutChecker).mockReturnValue(mockTimeoutChecker);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  describe("formatName and videoFormat parameter combinations", () => {
    const baseOpts = {
      url: "https://example.com/stream",
      getSavePath: vi.fn().mockReturnValue("/test/path/video"),
      segment: 0,
      outputOptions: ["-c:v", "copy"],
    };

    describe("formatName detection from URL", () => {
      it("should detect ts format for m3u8 URLs", () => {
        const recorder = new FFmpegDownloader(
          {
            ...baseOpts,
            url: "https://example.com/stream.m3u8",
            formatName: "ts",
          },
          mockOnEnd,
          mockOnUpdateLiveInfo,
        );

        expect(recorder.isHls).toBe(true);
      });

      it("should use explicit formatName over URL detection", () => {
        const recorder = new FFmpegDownloader(
          {
            ...baseOpts,
            url: "https://example.com/stream.m3u8",
            formatName: "fmp4",
          },
          mockOnEnd,
          mockOnUpdateLiveInfo,
        );

        expect(recorder.formatName).toBe("fmp4");
        expect(recorder.isHls).toBe(true);
      });
    });

    describe("isHls property based on formatName", () => {
      it.each([
        ["ts", true],
        ["fmp4", true],
        ["flv", false],
      ])("should set isHls to %s when formatName is %s", (formatName, expectedIsHls) => {
        const recorder = new FFmpegDownloader(
          {
            ...baseOpts,
            formatName: formatName as "flv" | "ts" | "fmp4",
          },
          mockOnEnd,
          mockOnUpdateLiveInfo,
        );

        expect(recorder.isHls).toBe(expectedIsHls);
      });
    });

    describe("comprehensive parameter combinations", () => {
      const testCases = [
        // Without segment (hasSegment = false)
        {
          description: "no segment, flv format, auto videoFormat",
          opts: { segment: 0, formatName: "flv" as const, videoFormat: "auto" as const },
          expected: { formatName: "flv", videoFormat: "m4s", isHls: false, hasSegment: false },
        },
        {
          description: "no segment, ts format, auto videoFormat",
          opts: { segment: 0, formatName: "ts" as const, videoFormat: "auto" as const },
          expected: { formatName: "ts", videoFormat: "ts", isHls: true, hasSegment: false },
        },
        {
          description: "no segment, fmp4 format, auto videoFormat",
          opts: { segment: 0, formatName: "fmp4" as const, videoFormat: "auto" as const },
          expected: { formatName: "fmp4", videoFormat: "m4s", isHls: true, hasSegment: false },
        },
        {
          description: "no segment, flv format, explicit mp4 videoFormat",
          opts: { segment: 0, formatName: "flv" as const, videoFormat: "mp4" as const },
          expected: { formatName: "flv", videoFormat: "mp4", isHls: false, hasSegment: false },
        },
        {
          description: "no segment, ts format, explicit mkv videoFormat",
          opts: { segment: 0, formatName: "ts" as const, videoFormat: "mkv" as const },
          expected: { formatName: "ts", videoFormat: "mkv", isHls: true, hasSegment: false },
        },

        // With segment (hasSegment = true)
        {
          description: "with segment, flv format, auto videoFormat",
          opts: { segment: 10, formatName: "flv" as const, videoFormat: "auto" as const },
          expected: { formatName: "flv", videoFormat: "ts", isHls: false, hasSegment: true },
        },
        {
          description: "with segment, ts format, auto videoFormat",
          opts: { segment: 10, formatName: "ts" as const, videoFormat: "auto" as const },
          expected: { formatName: "ts", videoFormat: "ts", isHls: true, hasSegment: true },
        },
        {
          description: "with segment, fmp4 format, auto videoFormat",
          opts: { segment: 10, formatName: "fmp4" as const, videoFormat: "auto" as const },
          expected: { formatName: "fmp4", videoFormat: "ts", isHls: true, hasSegment: true },
        },
        {
          description: "with segment, flv format, explicit mp4 videoFormat",
          opts: { segment: 10, formatName: "flv" as const, videoFormat: "mp4" as const },
          expected: { formatName: "flv", videoFormat: "mp4", isHls: false, hasSegment: true },
        },
        {
          description: "with segment, ts format, explicit mkv videoFormat",
          opts: { segment: 10, formatName: "ts" as const, videoFormat: "mkv" as const },
          expected: { formatName: "ts", videoFormat: "mkv", isHls: true, hasSegment: true },
        },
      ];

      testCases.forEach(({ description, opts, expected }) => {
        it(`should handle ${description}`, () => {
          const recorder = new FFmpegDownloader(
            {
              ...baseOpts,
              ...opts,
            },
            mockOnEnd,
            mockOnUpdateLiveInfo,
          );

          expect(recorder.formatName).toBe(expected.formatName);
          expect(recorder.videoFormat).toBe(expected.videoFormat);
          expect(recorder.isHls).toBe(expected.isHls);
          expect(recorder.hasSegment).toBe(expected.hasSegment);
        });
      });
    });
  });

  describe("StreamManager initialization", () => {
    it("should pass correct videoFormat to StreamManager", () => {
      const getSavePath = vi.fn().mockReturnValue("/test/path/video");

      new FFmpegDownloader(
        {
          url: "https://example.com/stream.flv",
          getSavePath,
          segment: 10,
          outputOptions: ["-c:v", "copy"],
          videoFormat: "mkv",
          formatName: "flv",
        },
        mockOnEnd,
        mockOnUpdateLiveInfo,
      );

      expect(StreamManager).toHaveBeenCalledWith(
        getSavePath,
        true, // hasSegment
        false, // disableDanma
        "ffmpeg",
        "mkv", // videoFormat
        { onUpdateLiveInfo: mockOnUpdateLiveInfo },
      );
    });

    it("should pass disableDanma option to StreamManager", () => {
      const getSavePath = vi.fn().mockReturnValue("/test/path/video");

      new FFmpegDownloader(
        {
          url: "https://example.com/stream.flv",
          getSavePath,
          segment: 0,
          outputOptions: ["-c:v", "copy"],
          disableDanma: true,
          formatName: "flv",
        },
        mockOnEnd,
        mockOnUpdateLiveInfo,
      );

      expect(StreamManager).toHaveBeenCalledWith(
        getSavePath,
        false, // hasSegment
        true, // disableDanma
        "ffmpeg",
        "m4s", // videoFormat (auto-detected)
        { onUpdateLiveInfo: mockOnUpdateLiveInfo },
      );
    });
  });

  describe("stop method behavior based on videoFormat", () => {
    it("should use SIGINT for ts files", async () => {
      mockStreamManager.videoFilePath = "/test/path/video.ts";

      const recorder = new FFmpegDownloader(
        {
          url: "https://example.com/stream.flv",
          getSavePath: vi.fn().mockReturnValue("/test/path/video"),
          segment: 0,
          outputOptions: ["-c:v", "copy"],
          videoFormat: "ts",
          formatName: "ts",
        },
        mockOnEnd,
        mockOnUpdateLiveInfo,
      );

      await recorder.stop();

      expect(mockFFMPEGBuilder.kill).toHaveBeenCalledWith("SIGINT");
      expect(mockFFMPEGBuilder.ffmpegProc.stdin.write).not.toHaveBeenCalled();
    });

    it("should write 'q' for non-ts files", async () => {
      mockStreamManager.videoFilePath = "/test/path/video.mp4";

      const recorder = new FFmpegDownloader(
        {
          url: "https://example.com/stream.flv",
          getSavePath: vi.fn().mockReturnValue("/test/path/video"),
          segment: 0,
          outputOptions: ["-c:v", "copy"],
          videoFormat: "mp4",
          formatName: "ts",
        },
        mockOnEnd,
        mockOnUpdateLiveInfo,
      );

      await recorder.stop();

      expect(mockFFMPEGBuilder.kill).not.toHaveBeenCalled();
      expect(mockFFMPEGBuilder.ffmpegProc.stdin.write).toHaveBeenCalledWith("q");
    });

    describe("buildOutputOptions method", () => {
      it("should include custom ffmpegOutputOptions", () => {
        const customOptions = ["-preset", "ultrafast", "-crf", "23"];
        const recorder = new FFmpegDownloader(
          {
            url: "https://example.com/stream.flv",
            getSavePath: vi.fn().mockReturnValue("/test/path/video"),
            segment: 0,
            outputOptions: customOptions,
            formatName: "flv",
          },
          mockOnEnd,
          mockOnUpdateLiveInfo,
        );

        const options = recorder.buildOutputOptions();

        expect(options).toEqual(expect.arrayContaining(["-preset", "ultrafast", "-crf", "23"]));
      });

      it("should include base output options for all recordings", () => {
        const recorder = new FFmpegDownloader(
          {
            url: "https://example.com/stream.flv",
            getSavePath: vi.fn().mockReturnValue("/test/path/video"),
            segment: 0,
            outputOptions: [],
            formatName: "flv",
          },
          mockOnEnd,
          mockOnUpdateLiveInfo,
        );

        const options = recorder.buildOutputOptions();

        expect(options).toEqual(
          expect.arrayContaining([
            "-c",
            "copy",
            "-movflags",
            "+frag_keyframe+empty_moov+separate_moof",
            "-fflags",
            "+genpts+igndts",
            "-min_frag_duration",
            "10000000",
          ]),
        );
      });

      it("should add segment options when hasSegment is true", () => {
        const recorder = new FFmpegDownloader(
          {
            url: "https://example.com/stream.flv",
            getSavePath: vi.fn().mockReturnValue("/test/path/video"),
            segment: 30, // 30 minutes
            outputOptions: [],
            formatName: "flv",
          },
          mockOnEnd,
          mockOnUpdateLiveInfo,
        );

        const options = recorder.buildOutputOptions();

        expect(options).toEqual(
          expect.arrayContaining([
            "-f",
            "segment",
            "-segment_time",
            "1800", // 30 * 60 seconds
            "-reset_timestamps",
            "1",
          ]),
        );
      });

      it("should not add segment options when hasSegment is false", () => {
        const recorder = new FFmpegDownloader(
          {
            url: "https://example.com/stream.flv",
            getSavePath: vi.fn().mockReturnValue("/test/path/video"),
            segment: 0,
            outputOptions: [],
            formatName: "flv",
          },
          mockOnEnd,
          mockOnUpdateLiveInfo,
        );

        const options = recorder.buildOutputOptions();
        console.log("Output Options:", options);
        expect(options).not.toContain("segment");
        expect(options).not.toContain("-segment_time");
        expect(options).not.toContain("-reset_timestamps");
      });

      it("should add mp4 format option when videoFormat is m4s", () => {
        const recorder = new FFmpegDownloader(
          {
            url: "https://example.com/stream.flv",
            getSavePath: vi.fn().mockReturnValue("/test/path/video"),
            segment: 0,
            outputOptions: [],
            videoFormat: "m4s",
            formatName: "flv",
          },
          mockOnEnd,
          mockOnUpdateLiveInfo,
        );

        const options = recorder.buildOutputOptions();

        expect(options).toEqual(expect.arrayContaining(["-f", "mp4"]));
      });

      it("should not add mp4 format option when videoFormat is not m4s", () => {
        const recorder = new FFmpegDownloader(
          {
            url: "https://example.com/stream.flv",
            getSavePath: vi.fn().mockReturnValue("/test/path/video"),
            segment: 0,
            outputOptions: [],
            videoFormat: "ts",
            formatName: "flv",
          },
          mockOnEnd,
          mockOnUpdateLiveInfo,
        );

        const options = recorder.buildOutputOptions();
        const mp4FormatIndex = options.findIndex(
          (opt, i) => opt === "-f" && options[i + 1] === "mp4",
        );

        expect(mp4FormatIndex).toBe(-1);
      });

      it("should combine all options in correct order", () => {
        const customOptions = ["-preset", "fast"];
        const recorder = new FFmpegDownloader(
          {
            url: "https://example.com/stream.flv",
            getSavePath: vi.fn().mockReturnValue("/test/path/video"),
            segment: 10,
            outputOptions: customOptions,
            videoFormat: "m4s",
            formatName: "flv",
          },
          mockOnEnd,
          mockOnUpdateLiveInfo,
        );

        const options = recorder.buildOutputOptions();

        // Custom options should come first
        expect(options[0]).toBe("-preset");
        expect(options[1]).toBe("fast");

        // Base options should follow
        expect(options).toContain("-c");
        expect(options).toContain("copy");

        // Segment options should be included
        expect(options).toContain("-segment_time");
        expect(options).toContain("600"); // 10 * 60

        // Format option should be included
        expect(options).toContain("-segment_format");
        expect(options).toContain("mp4");
      });
    });
  });

  describe("stop process lifecycle", () => {
    const createDownloader = () => {
      mockStreamManager.videoFilePath = "/test/path/video.mp4";
      return new FFmpegDownloader(
        {
          url: "https://example.com/stream.m3u8",
          getSavePath: vi.fn().mockReturnValue("/test/path/video"),
          segment: 0,
          outputOptions: [],
          videoFormat: "mp4",
          formatName: "fmp4",
        },
        mockOnEnd,
        mockOnUpdateLiveInfo,
      );
    };

    it("waits for FFmpeg to exit after q before finalizing the file", async () => {
      // Simulate an FFmpeg process which accepts q but its graceful shutdown hangs.
      mockFFMPEGProc.stdin.write.mockImplementation(() => true);
      const recorder = createDownloader();
      let resolved = false;
      const stopped = recorder.stop().then(() => {
        resolved = true;
      });

      expect(mockFFMPEGProc.stdin.write).toHaveBeenCalledWith("q");
      expect(resolved).toBe(false);
      expect(mockStreamManager.handleVideoCompleted).not.toHaveBeenCalled();

      await Promise.resolve();
      expect(resolved).toBe(false);
      expect(mockStreamManager.handleVideoCompleted).not.toHaveBeenCalled();

      mockFFMPEGProc.exitCode = 0;
      mockFFMPEGProc.emit("exit", 0, null);
      await stopped;

      expect(resolved).toBe(true);
      expect(mockStreamManager.handleVideoCompleted).toHaveBeenCalledTimes(1);
    });

    it("escalates from q to SIGTERM to SIGKILL and still waits for exit", async () => {
      vi.useFakeTimers();
      try {
        mockFFMPEGProc.stdin.write.mockImplementation(() => true);
        mockFFMPEGProc.kill.mockImplementation(() => true);
        const recorder = createDownloader();
        let resolved = false;
        const stopped = recorder.stop().then(() => {
          resolved = true;
        });

        await vi.advanceTimersByTimeAsync(FFMPEG_STOP_GRACE_PERIOD_MS - 1);
        expect(mockFFMPEGProc.kill).not.toHaveBeenCalled();
        expect(mockStreamManager.handleVideoCompleted).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(1);
        expect(mockFFMPEGProc.kill).toHaveBeenCalledWith("SIGTERM");
        expect(resolved).toBe(false);
        expect(mockStreamManager.handleVideoCompleted).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(FFMPEG_TERM_GRACE_PERIOD_MS);
        expect(mockFFMPEGProc.kill).toHaveBeenCalledWith("SIGKILL");
        expect(resolved).toBe(false);
        expect(mockStreamManager.handleVideoCompleted).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(FFMPEG_KILL_WAIT_MS - 1);
        expect(resolved).toBe(false);
        expect(mockStreamManager.handleVideoCompleted).not.toHaveBeenCalled();

        mockFFMPEGProc.signalCode = "SIGKILL";
        mockFFMPEGProc.emit("exit", null, "SIGKILL");
        await stopped;

        expect(resolved).toBe(true);
        expect(mockStreamManager.handleVideoCompleted).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("shares one pending stop promise and finalizes only once", async () => {
      mockFFMPEGProc.stdin.write.mockImplementation(() => true);
      const recorder = createDownloader();
      const first = recorder.stop();
      const second = recorder.stop();

      expect(second).toBe(first);
      expect(mockFFMPEGProc.stdin.write).toHaveBeenCalledTimes(1);
      expect(mockStreamManager.handleVideoCompleted).not.toHaveBeenCalled();

      mockFFMPEGProc.exitCode = 0;
      mockFFMPEGProc.emit("exit", 0, null);
      await Promise.all([first, second]);
      // A late exit notification must not finalize the recording again.
      mockFFMPEGProc.emit("exit", 0, null);

      expect(mockStreamManager.handleVideoCompleted).toHaveBeenCalledTimes(1);
    });

    it("does not signal an FFmpeg process which has already exited", async () => {
      mockFFMPEGProc.exitCode = 0;
      const recorder = createDownloader();

      await recorder.stop();

      expect(mockFFMPEGProc.stdin.write).not.toHaveBeenCalled();
      expect(mockFFMPEGProc.kill).not.toHaveBeenCalled();
      expect(mockStreamManager.handleVideoCompleted).toHaveBeenCalledTimes(1);
    });

    it("kills a process that spawns after stop was requested", async () => {
      mockFFMPEGBuilder.ffmpegProc = undefined;
      const recorder = createDownloader();
      const startCall = mockFFMPEGBuilder.on.mock.calls.find(
        ([event]: [string]) => event === "start",
      );
      expect(startCall).toBeDefined();

      recorder.run();
      expect(mockFFMPEGBuilder.run).toHaveBeenCalledTimes(1);

      const stopped = recorder.stop();
      expect(mockFFMPEGProc.stdin.write).not.toHaveBeenCalled();
      expect(mockStreamManager.handleVideoCompleted).not.toHaveBeenCalled();

      // FFmpeg finishes spawning after stop() was already requested.
      mockFFMPEGBuilder.ffmpegProc = mockFFMPEGProc;
      startCall![1]();
      await stopped;

      expect(mockFFMPEGProc.stdin.write).toHaveBeenCalledWith("q");
      expect(mockStreamManager.handleVideoCompleted).toHaveBeenCalledTimes(1);
    });

    it("keeps waiting after SIGKILL without finalizing until the real exit arrives", async () => {
      vi.useFakeTimers();
      try {
        mockFFMPEGProc.stdin.write.mockImplementation(() => true);
        mockFFMPEGProc.kill.mockImplementation(() => true);
        const recorder = createDownloader();
        let resolved = false;
        void recorder.stop().then(() => {
          resolved = true;
        });

        await vi.advanceTimersByTimeAsync(FFMPEG_STOP_GRACE_PERIOD_MS);
        await vi.advanceTimersByTimeAsync(FFMPEG_TERM_GRACE_PERIOD_MS);
        await vi.advanceTimersByTimeAsync(FFMPEG_KILL_WAIT_MS);

        expect(mockFFMPEGProc.kill).toHaveBeenLastCalledWith("SIGKILL");
        expect(resolved).toBe(false);
        expect(mockStreamManager.handleVideoCompleted).not.toHaveBeenCalled();
        expect(mockOnEnd).not.toHaveBeenCalled();

        // No timeout is allowed to turn an unconfirmed exit into a successful stop.
        await vi.advanceTimersByTimeAsync(60_000);
        expect(resolved).toBe(false);
        expect(mockStreamManager.handleVideoCompleted).not.toHaveBeenCalled();

        mockFFMPEGProc.signalCode = "SIGKILL";
        mockFFMPEGProc.emit("exit", null, "SIGKILL");
        await vi.advanceTimersByTimeAsync(0);
        expect(resolved).toBe(true);
        expect(mockStreamManager.handleVideoCompleted).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("does not wait for a non-existent process when spawn failed without a pid", async () => {
      mockFFMPEGProc.pid = undefined;
      const recorder = createDownloader();
      let resolved = false;
      const stopped = recorder.stop().then(() => {
        resolved = true;
      });

      await stopped;

      expect(resolved).toBe(true);
      expect(mockFFMPEGProc.stdin.write).not.toHaveBeenCalled();
      expect(mockFFMPEGProc.kill).not.toHaveBeenCalled();
      expect(mockStreamManager.handleVideoCompleted).toHaveBeenCalledTimes(1);
    });

    it("does not treat a fluent-ffmpeg error as proof that a live process exited", async () => {
      vi.useFakeTimers();
      try {
        const recorder = createDownloader();
        const startCall = mockFFMPEGBuilder.on.mock.calls.find(
          ([event]: [string]) => event === "start",
        );
        const errorCall = mockFFMPEGBuilder.on.mock.calls.find(
          ([event]: [string]) => event === "error",
        );
        // Capture the real process on start, like fluent-ffmpeg does in production.
        startCall![1]();
        mockFFMPEGProc.stdin.write.mockImplementation(() => true);
        mockFFMPEGProc.kill.mockImplementation(() => true);

        const stopped = recorder.stop();
        let resolved = false;
        void stopped.then(() => {
          resolved = true;
        });

        // A ChildProcess error (for example kill(EPERM)) makes fluent-ffmpeg emit error and
        // drop command.ffmpegProc, but the process is still alive (pid is set, no exitCode).
        errorCall![1](new Error("kill EPERM"));
        mockFFMPEGBuilder.ffmpegProc = undefined;
        await vi.advanceTimersByTimeAsync(FFMPEG_STOP_GRACE_PERIOD_MS);
        expect(mockFFMPEGProc.kill).toHaveBeenCalledWith("SIGTERM");
        expect(resolved).toBe(false);
        expect(mockStreamManager.handleVideoCompleted).not.toHaveBeenCalled();

        await vi.advanceTimersByTimeAsync(FFMPEG_TERM_GRACE_PERIOD_MS);
        expect(mockFFMPEGProc.kill).toHaveBeenCalledWith("SIGKILL");
        await vi.advanceTimersByTimeAsync(FFMPEG_KILL_WAIT_MS);
        expect(resolved).toBe(false);
        expect(mockStreamManager.handleVideoCompleted).not.toHaveBeenCalled();

        mockFFMPEGProc.signalCode = "SIGKILL";
        mockFFMPEGProc.emit("exit", null, "SIGKILL");
        await stopped;
        expect(resolved).toBe(true);
        expect(mockStreamManager.handleVideoCompleted).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });

    it("logs finalization errors without rejecting stop", async () => {
      mockStreamManager.handleVideoCompleted.mockRejectedValueOnce(new Error("finalize failed"));
      const recorder = createDownloader();
      const logs: any[] = [];
      recorder.on("DebugLog", (log) => logs.push(log));

      await expect(recorder.stop()).resolves.toBeUndefined();

      expect(mockStreamManager.handleVideoCompleted).toHaveBeenCalledTimes(1);
      expect(
        logs.some((log) => log.type === "error" && String(log.text).includes("finalize failed")),
      ).toBe(true);
    });

    it("suppresses late fluent-ffmpeg end/error events after stop was requested", async () => {
      const recorder = createDownloader();
      const endCall = mockFFMPEGBuilder.on.mock.calls.find(([event]: [string]) => event === "end");
      const errorCall = mockFFMPEGBuilder.on.mock.calls.find(
        ([event]: [string]) => event === "error",
      );

      await recorder.stop();
      endCall![1](null, null);
      errorCall![1](new Error("late ffmpeg error"));

      expect(mockOnEnd).not.toHaveBeenCalled();
      expect(mockStreamManager.handleVideoCompleted).toHaveBeenCalledTimes(1);
    });

    it("does not spawn FFmpeg when run is called after stop", async () => {
      mockFFMPEGBuilder.ffmpegProc = undefined;
      const recorder = createDownloader();

      await recorder.stop();
      recorder.run();

      expect(mockFFMPEGBuilder.run).not.toHaveBeenCalled();
      expect(mockStreamManager.handleVideoCompleted).toHaveBeenCalledTimes(1);
    });

    it("keeps waiting past the start warning and stops the process if it starts late", async () => {
      vi.useFakeTimers();
      try {
        mockFFMPEGBuilder.ffmpegProc = undefined;
        const recorder = createDownloader();
        const startCall = mockFFMPEGBuilder.on.mock.calls.find(
          ([event]: [string]) => event === "start",
        );
        recorder.run();
        let resolved = false;
        const stopped = recorder.stop().then(() => {
          resolved = true;
        });

        await vi.advanceTimersByTimeAsync(FFMPEG_START_WAIT_MS);
        expect(resolved).toBe(false);
        expect(mockOnEnd).not.toHaveBeenCalled();
        expect(mockFFMPEGProc.stdin.write).not.toHaveBeenCalled();
        expect(mockStreamManager.handleVideoCompleted).not.toHaveBeenCalled();

        mockFFMPEGBuilder.ffmpegProc = mockFFMPEGProc;
        startCall![1]();
        await stopped;

        expect(resolved).toBe(true);
        expect(mockOnEnd).not.toHaveBeenCalled();
        expect(mockFFMPEGProc.stdin.write).toHaveBeenCalledWith("q");
        expect(mockStreamManager.handleVideoCompleted).toHaveBeenCalledTimes(1);
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
