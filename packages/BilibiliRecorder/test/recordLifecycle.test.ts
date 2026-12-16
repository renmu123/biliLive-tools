import { describe, it, expect, vi, beforeEach } from "vitest";
import { getInfo, getStream, getLiveStatus, getStrictStream } from "../src/stream.js";
import { provider } from "../src/index.js";

const state = vi.hoisted(() => ({
  downloaders: [] as any[],
  danmaClients: [] as any[],
}));

vi.mock("../src/stream.js", () => ({
  getInfo: vi.fn(),
  getStream: vi.fn(),
  getLiveStatus: vi.fn(),
  getStrictStream: vi.fn(),
}));

vi.mock("../src/danma.js", async () => {
  const { EventEmitter } = await import("node:events");
  return {
    default: class MockDanmaClient extends EventEmitter {
      constructor(..._args: any[]) {
        super();
        state.danmaClients.push(this);
      }
      async start() {}
      stop() {}
    },
  };
});

vi.mock("@bililive-tools/manager", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@bililive-tools/manager")>();
  const { EventEmitter } = await import("node:events");
  return {
    ...actual,
    createDownloader: vi.fn((type: any, opts: any, onEnd: (...args: any[]) => void) => {
      const downloader: any = new EventEmitter();
      downloader.type = type;
      downloader.videoFilePath = "/tmp/bili-test-video.mp4";
      downloader.run = vi.fn();
      downloader.stop = vi.fn(async () => {});
      downloader.getArguments = vi.fn(() => ["ffmpeg", "-i", opts.url]);
      downloader.getExtraDataController = vi.fn(() => null);
      downloader.getDataController = vi.fn(() => null);
      downloader.cut = vi.fn();
      downloader.onEnd = onEnd;
      state.downloaders.push(downloader);
      return downloader;
    }),
  };
});

function createTestRecorder(options: Record<string, any> = {}) {
  const recorder = provider.createRecorder({
    channelId: "1234",
    quality: 10000,
    streamPriorities: [],
    sourcePriorities: [],
    formatName: "fmp4",
    recorderType: "ffmpeg",
    disableProvideCommentsWhenRecording: true,
    ...options,
  });
  recorder.cache = {
    get: vi.fn().mockResolvedValue(undefined),
    set: vi.fn().mockResolvedValue(undefined),
  } as any;
  return recorder;
}

async function startRecording(recorder: ReturnType<typeof createTestRecorder>) {
  const handle = await recorder.checkLiveStatusAndRecord({
    getSavePath: () => "/tmp/bili-test-video",
  });
  expect(handle).toBeTruthy();
  return handle!;
}

describe("BilibiliRecorder recording generation lifecycle", () => {
  beforeEach(() => {
    state.downloaders.length = 0;
    state.danmaClients.length = 0;
    vi.clearAllMocks();
    const now = new Date("2026-12-16T12:00:00Z");
    vi.mocked(getLiveStatus).mockResolvedValue({
      living: true,
      liveId: "live-1",
      owner: "测试主播",
      title: "测试直播",
    });
    vi.mocked(getInfo).mockResolvedValue({
      living: true,
      owner: "测试主播",
      title: "测试直播",
      roomId: 1234,
      avatar: "",
      cover: "",
      uid: 1234,
      liveId: "live-1",
      liveStartTime: now,
      recordStartTime: now,
      area: "",
      liveType: "normal",
      liveTypeDesc: "普通直播",
      canRecord: true,
      isCharge: false,
    } as any);
    vi.mocked(getStream).mockResolvedValue({
      streamOptions: {
        qn: 10000,
        format_name: "fmp4",
        protocol_name: "http_hls",
        codec_name: "avc",
      },
      currentStream: { name: "原画", source: "主线", url: "https://example.com/live/index.m3u8" },
      sources: [{ name: "主线" }],
      streams: [{ desc: "原画" }],
    } as any);
    vi.mocked(getStrictStream).mockResolvedValue("https://example.com/live/index.m3u8" as any);
  });

  it("does not let a completed old handle stop the new recording generation", async () => {
    const recorder = createTestRecorder();
    const firstHandle = await startRecording(recorder);
    await firstHandle.stop("manual stop");
    expect(recorder.recordHandle).toBeUndefined();

    const secondHandle = await startRecording(recorder);
    const secondDownloader = state.downloaders[1];
    const recordStop = vi.fn();
    recorder.on("RecordStop", recordStop);

    await firstHandle.stop("late old stop");

    expect(recorder.recordHandle).toBe(secondHandle);
    expect(secondDownloader.stop).not.toHaveBeenCalled();
    expect(recordStop).not.toHaveBeenCalled();
  });

  it("does not let an old downloader's late onEnd stop the new recording", async () => {
    const recorder = createTestRecorder();
    const firstHandle = await startRecording(recorder);
    const firstDownloader = state.downloaders[0];
    await firstHandle.stop("manual stop");

    const secondHandle = await startRecording(recorder);
    const secondDownloader = state.downloaders[1];

    firstDownloader.onEnd("finished");
    await Promise.resolve();

    expect(recorder.recordHandle).toBe(secondHandle);
    expect(secondDownloader.stop).not.toHaveBeenCalled();
  });

  it("does not let an old danma RoomInfoChange stop the new recording", async () => {
    const recorder = createTestRecorder({ segmentOnTitleChange: true });
    const firstHandle = await startRecording(recorder);
    const oldDanmaClient = state.danmaClients[0];
    await firstHandle.stop("manual stop");

    const secondHandle = await startRecording(recorder);
    const secondDownloader = state.downloaders[1];

    oldDanmaClient.emit("RoomInfoChange", { body: { title: "标题已经变化" } });
    await Promise.resolve();

    expect(recorder.recordHandle).toBe(secondHandle);
    expect(secondDownloader.stop).not.toHaveBeenCalled();
  });

  it("keeps the recordHandle and allows retry when stopping the downloader fails", async () => {
    const recorder = createTestRecorder();
    const handle = await startRecording(recorder);
    const downloader = state.downloaders[0];
    downloader.stop.mockRejectedValueOnce(new Error("SIGKILL timeout"));
    const recordStop = vi.fn();
    recorder.on("RecordStop", recordStop);

    await expect(handle.stop("manual stop")).rejects.toThrow("SIGKILL timeout");

    expect(recorder.recordHandle).toBe(handle);
    expect(recordStop).not.toHaveBeenCalled();

    // A normal check must not launch another recording while the old handle is still active.
    const sameHandle = await recorder.checkLiveStatusAndRecord({
      getSavePath: () => "/tmp/bili-test-video",
    });
    expect(sameHandle).toBe(handle);
    expect(state.downloaders).toHaveLength(1);

    downloader.stop.mockResolvedValueOnce(undefined);
    await handle.stop("manual stop retry");
    expect(recorder.recordHandle).toBeUndefined();
    expect(recordStop).toHaveBeenCalledTimes(1);
  });

  it("retries cleanup from a late terminal event after a limited stop failure", async () => {
    const recorder = createTestRecorder();
    const handle = await startRecording(recorder);
    const downloader = state.downloaders[0];
    const recordStop = vi.fn();
    recorder.on("RecordStop", recordStop);
    downloader.stop.mockRejectedValueOnce(new Error("SIGKILL wait timed out"));
    await expect(handle.stop("manual stop")).rejects.toThrow("SIGKILL wait timed out");
    expect(recorder.recordHandle).toBe(handle);

    downloader.stop.mockResolvedValueOnce(undefined);
    // FFmpegDownloader emits onEnd again if the process moves to its terminal state after a failed stop.
    downloader.onEnd("FFmpeg started after stop timeout");

    await vi.waitFor(() => {
      expect(recorder.recordHandle).toBeUndefined();
    });
    expect(downloader.stop).toHaveBeenCalledTimes(2);
    expect(recordStop).toHaveBeenCalledTimes(1);
  });

  it("still stops the downloader when stopping the danma client throws", async () => {
    const recorder = createTestRecorder();
    const handle = await startRecording(recorder);
    const downloader = state.downloaders[0];
    state.danmaClients[0].stop = vi.fn(() => {
      throw new Error("danma stop failed");
    });

    await handle.stop("manual stop");

    expect(downloader.stop).toHaveBeenCalledTimes(1);
    expect(recorder.recordHandle).toBeUndefined();
  });
});
