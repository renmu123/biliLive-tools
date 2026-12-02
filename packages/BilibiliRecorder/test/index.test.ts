import { describe, it, expect, vi, beforeEach } from "vitest";
import { provider } from "../src/index";
import { getLiveStatus, getInfo, getStream } from "../src/stream";
import { createDownloader } from "@bililive-tools/manager";
import { ChargeDownloader } from "../src/charge-engine";

type ManagerModule = typeof import("@bililive-tools/manager");

// createDownloader 替换为 fake：不启动 ffmpeg，捕获传入参数用于断言(如拉流 headers)
vi.mock("@bililive-tools/manager", async (importOriginal) => {
  const original = await importOriginal<ManagerModule>();
  const fakeDownloader = {
    type: "ffmpeg",
    videoFilePath: "/tmp/fake-save.mp4",
    on: vi.fn(),
    getArguments: vi.fn().mockReturnValue([]),
    getExtraDataController: vi.fn().mockReturnValue(undefined),
    run: vi.fn(),
    cut: vi.fn(),
    stop: vi.fn().mockResolvedValue(undefined),
  };
  return {
    ...original,
    createDownloader: vi.fn(() => fakeDownloader),
  };
});

// 弹幕客户端不真实连接
vi.mock("../src/danma", () => ({
  default: vi.fn(function DanmaMock() {
    return {
      on: vi.fn(),
      start: vi.fn().mockResolvedValue(undefined),
      stop: vi.fn(),
    };
  }),
}));

// 充电解密引擎替换为桩：不做真实网络与加解密，仅验证接线
vi.mock("../src/charge-engine", async () => {
  const { EventEmitter } = await import("node:events");
  class ChargeDownloaderStub extends EventEmitter {
    type = "charge" as const;
    videoFilePath = "/tmp/charge-out.mp4";
    opts: Record<string, unknown>;
    getArguments = vi.fn().mockReturnValue([]);
    getExtraDataController = vi.fn().mockReturnValue(null);
    createCommand = vi.fn().mockReturnValue(null);
    run = vi.fn();
    stop = vi.fn().mockResolvedValue(undefined);
    cut = vi.fn();
    constructor(opts: Record<string, unknown> = {}) {
      super();
      this.opts = opts;
    }
  }
  return {
    ChargeDownloader: vi.fn(function (opts: Record<string, unknown>) {
      // eslint-disable-next-line @typescript-eslint/no-invalid-this
      return new ChargeDownloaderStub(opts);
    }),
  };
});

// API 层全部 mock，行为由用例指定
vi.mock("../src/stream", () => ({
  getLiveStatus: vi.fn(),
  getInfo: vi.fn(),
  getStream: vi.fn(),
  getStrictStream: vi.fn(),
}));

const baseGetInfo = {
  living: true,
  owner: "up",
  title: "直播间标题",
  avatar: "",
  cover: "",
  liveId: "liveid-1",
  liveStartTime: new Date(1704067200000),
  recordStartTime: new Date(),
  roomId: 700001,
  uid: 700002,
};

const streamResult = {
  streamOptions: { qn: 10000, protocol_name: "http_stream", format_name: "flv", codec_name: "avc" },
  currentStream: { name: "10000", source: "a", url: "https://live.example.com/live.flv" },
  sources: [{ name: "a", desc: "source a" }],
  streams: [{ desc: "10000" }],
};

function makeRecorder(auth?: string) {
  const recorder = provider.createRecorder({
    channelId: "700001",
    quality: "10000",
    streamPriorities: [],
    sourcePriorities: [],
    disableProvideCommentsWhenRecording: true,
    recorderType: "ffmpeg",
    auth,
  });
  recorder.cache = { get: vi.fn().mockResolvedValue(null), set: vi.fn() } as never;
  return recorder;
}

function mockLiving() {
  vi.mocked(getLiveStatus).mockResolvedValue({
    living: true,
    liveId: "liveid-1",
    owner: "up",
    title: "直播间标题",
  } as never);
}

const getSavePath = () => "/tmp/fake-save.mp4";

describe("BilibiliRecorder charge 集成", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("charge 已开通(canRecord=true)：走解密引擎，发 RecordStart(recorderType=charge)", async () => {
    const recorder = makeRecorder("SESSDATA=charged");
    mockLiving();
    vi.mocked(getInfo).mockResolvedValue({
      ...baseGetInfo,
      liveType: "charge",
      liveTypeDesc: "充电专属直播(需开通)",
      canRecord: true,
      chargeLink: "https://member.bilibili.com/mall/upower-pay?room_id=700001",
    } as never);

    const states: Array<Record<string, unknown>> = [];
    const starts: unknown[] = [];
    recorder.on("stateChange", (e) => states.push(e));
    recorder.on("RecordStart", (e) => starts.push(e));
    const handle = await recorder.checkLiveStatusAndRecord({ getSavePath });

    expect(handle).not.toBeNull();
    expect(states.some((e) => e.state === "recording")).toBe(true);
    expect(starts.length).toBe(1);
    expect((starts[0] as { recorderType?: string }).recorderType).toBe("charge");
    expect(vi.mocked(ChargeDownloader)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(createDownloader)).not.toHaveBeenCalled();
    // 引擎已启动，cookie 透传给引擎
    const engine = vi.mocked(ChargeDownloader).mock.results[0].value as unknown as {
      opts: Record<string, unknown>;
      run: ReturnType<typeof vi.fn>;
      stop: ReturnType<typeof vi.fn>;
    };
    expect(engine.opts.cookie).toBe("SESSDATA=charged");
    expect(engine.opts.roomId).toBe(700001);
    expect(engine.run).toHaveBeenCalled();
    // 停止录制走引擎 stop
    await handle!.stop("手动停止");
    expect(engine.stop).toHaveBeenCalled();
    expect(states[states.length - 1]["state"]).toBe("idle");
  });

  it("charge 未开通(canRecord=false)：charge-skipped 不建引擎，发 ChargeLive 且带开通引导", async () => {
    const recorder = makeRecorder("SESSDATA=unpaid");
    mockLiving();
    vi.mocked(getInfo).mockResolvedValue({
      ...baseGetInfo,
      liveType: "charge",
      liveTypeDesc: "充电专属直播(需开通)",
      canRecord: false,
      chargeLink: "https://member.bilibili.com/mall/upower-pay?room_id=700001",
    } as never);

    const events: Array<Record<string, unknown>> = [];
    recorder.on("ChargeLive", (e) => events.push(e));
    recorder.on("stateChange", (e) => events.push(e));

    const handle = await recorder.checkLiveStatusAndRecord({ getSavePath });

    expect(handle).toBeNull();
    expect(vi.mocked(ChargeDownloader)).not.toHaveBeenCalled();
    expect(vi.mocked(getStream)).not.toHaveBeenCalled();
    // ChargeLive 通知(供 manager 去重推送)
    expect(events.some((e) => e.channelId === "700001")).toBe(true);
    // stateChange 消息含开通引导链接
    const stateChange = events.find((e) => e.state === "charge-skipped");
    expect(stateChange).toBeDefined();
    expect(String(stateChange?.msg)).toContain("upower-pay");
  });

  it("charge 未开通且无开通链接：charge-skipped 仍跳过，提示走通充入口", async () => {
    const recorder = makeRecorder("SESSDATA=unpaid");
    mockLiving();
    vi.mocked(getInfo).mockResolvedValue({
      ...baseGetInfo,
      liveType: "charge",
      liveTypeDesc: "充电专属直播(需开通)",
      canRecord: false,
    } as never);

    const events: Array<Record<string, unknown>> = [];
    recorder.on("stateChange", (e) => events.push(e));

    const handle = await recorder.checkLiveStatusAndRecord({ getSavePath });

    expect(handle).toBeNull();
    expect(vi.mocked(ChargeDownloader)).not.toHaveBeenCalled();
    expect(vi.mocked(getStream)).not.toHaveBeenCalled();
    expect(recorder.state).not.toBe("check-error");
    const stateChange = events.find((e) => e.state === "charge-skipped");
    expect(stateChange).toBeDefined();
    expect(String(stateChange?.msg)).toContain("通充入口");
  });

  it("guard 权限受限超过观察期：仍跳过，不再有强制尝试路径", async () => {
    const recorder = makeRecorder("SESSDATA=guard-user");
    mockLiving();
    // liveStartTime 取自 baseGetInfo(远早于当前时间)，观察期视为已过
    vi.mocked(getInfo).mockResolvedValue({
      ...baseGetInfo,
      liveType: "guard",
      liveTypeDesc: "权限专属直播",
      canRecord: false,
    } as never);

    const events: Array<Record<string, unknown>> = [];
    recorder.on("ChargeLive", (e) => events.push(e));
    recorder.on("stateChange", (e) => events.push(e));

    const handle = await recorder.checkLiveStatusAndRecord({ getSavePath });

    expect(handle).toBeNull();
    expect(vi.mocked(ChargeDownloader)).not.toHaveBeenCalled();
    expect(vi.mocked(getStream)).not.toHaveBeenCalled();
    expect(events.some((e) => e.state === "charge-skipped")).toBe(true);
    expect(events.some((e) => e.channelId === "700001")).toBe(true);
  });

  it("guard 权限受限处于观察期内：静默返回，不误判跳过", async () => {
    const recorder = makeRecorder("SESSDATA=guard-user");
    mockLiving();
    vi.mocked(getInfo).mockResolvedValue({
      ...baseGetInfo,
      liveType: "guard",
      liveTypeDesc: "权限专属直播",
      canRecord: false,
      // 开播时间取当前时间，观察期内
      liveStartTime: new Date(),
    } as never);

    const states: Array<Record<string, unknown>> = [];
    recorder.on("stateChange", (e) => states.push(e));

    const handle = await recorder.checkLiveStatusAndRecord({ getSavePath });

    expect(handle).toBeNull();
    expect(vi.mocked(getStream)).not.toHaveBeenCalled();
    // 观察期内不发任何状态变更，留待下一周期重查
    expect(states.length).toBe(0);
  });

  it("normal 回归：拉流头不含 Cookie 键", async () => {
    const recorder = makeRecorder("SESSDATA=normal-user");
    mockLiving();
    vi.mocked(getInfo).mockResolvedValue({
      ...baseGetInfo,
      liveType: "normal",
      liveTypeDesc: "普通直播",
      canRecord: true,
    } as never);
    vi.mocked(getStream).mockResolvedValue(streamResult as never);

    const handle = await recorder.checkLiveStatusAndRecord({ getSavePath });

    expect(handle).not.toBeNull();
    const [, opts] = vi.mocked(createDownloader).mock.calls[0] as [
      unknown,
      Record<string, unknown>,
    ];
    expect(opts.headers).toEqual({ Referer: "https://live.bilibili.com/" });
  });
});

describe("provider.matchURL / resolveChannelInfoFromURL 识别", () => {
  it("标准链接(带协议)可识别", () => {
    expect(provider.matchURL("https://live.bilibili.com/675632")).toBe(true);
    expect(provider.matchURL("https://live.bilibili.com/675632?live_from=85001")).toBe(true);
  });

  it("无协议链接(live.bilibili.com/xxx)可识别", () => {
    expect(provider.matchURL("live.bilibili.com/675632")).toBe(true);
    expect(provider.matchURL("  live.bilibili.com/675632  ")).toBe(true);
  });

  it("纯数字房间号可识别，非数字不识别", () => {
    expect(provider.matchURL("675632")).toBe(true);
    expect(provider.matchURL(" 675632 ")).toBe(true);
    expect(provider.matchURL("abc")).toBe(false);
    expect(provider.matchURL("https://www.douyu.com/675632")).toBe(false);
  });

  it("resolveChannelInfoFromURL：纯数字房间号直接作为房间 ID", async () => {
    vi.mocked(getInfo).mockResolvedValue({
      roomId: 675632,
      title: "t",
      owner: "o",
      uid: 1,
      avatar: "a",
    } as never);

    const info = await provider.resolveChannelInfoFromURL!("675632");
    expect(info?.id).toBe("675632");
  });

  it("resolveChannelInfoFromURL：无协议链接补协议后解析", async () => {
    vi.mocked(getInfo).mockResolvedValue({
      roomId: 675632,
      title: "t",
      owner: "o",
      uid: 1,
      avatar: "a",
    } as never);

    const info = await provider.resolveChannelInfoFromURL!("live.bilibili.com/675632");
    expect(info?.id).toBe("675632");
  });
});
