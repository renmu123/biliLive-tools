import { describe, it, expect, vi, beforeEach } from "vitest";
import { provider } from "../src/index";
import { getInfo, getStream } from "../src/stream";
import { getOrCreateProxy } from "../src/charge-playback";

// API 层与观看代理全部 mock：只验证 getStream 的充电房分流接线
vi.mock("../src/stream", () => ({
  getLiveStatus: vi.fn(),
  getInfo: vi.fn(),
  getStream: vi.fn(),
  getStrictStream: vi.fn(),
}));

const proxyStub = {
  start: vi.fn().mockResolvedValue(undefined),
  playlistUrl: "http://127.0.0.1:23000/bili/charge-hls/rec-1/index.m3u8?auth=passkey",
};

vi.mock("../src/charge-playback", () => ({
  getOrCreateProxy: vi.fn(() => proxyStub),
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

function makeRecorder(opts: { chargeHlsProxyUrl?: string } = {}) {
  return provider.createRecorder({
    channelId: "700001",
    quality: "10000",
    streamPriorities: [],
    sourcePriorities: [],
    disableProvideCommentsWhenRecording: true,
    recorderType: "ffmpeg",
    auth: "SESSDATA=charged",
    chargeHlsProxyUrl: opts.chargeHlsProxyUrl,
  });
}

describe("BilibiliRecorder.getStream 充电房分流", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    proxyStub.start.mockResolvedValue(undefined);
  });

  it("charge + canRecord：创建观看代理并返回本地解密播放列表 URL", async () => {
    const recorder = makeRecorder({
      chargeHlsProxyUrl: "http://127.0.0.1:23000/bili/charge-hls?auth=passkey",
    });
    vi.mocked(getInfo).mockResolvedValue({
      ...baseGetInfo,
      liveType: "charge",
      liveTypeDesc: "充电专属直播(需开通)",
      canRecord: true,
    } as never);

    const res = await recorder.getStream();

    expect(res).toEqual({
      name: "充电直播(本地解密)",
      source: "charge-proxy",
      url: proxyStub.playlistUrl,
    });
    expect(proxyStub.start).toHaveBeenCalledTimes(1);
    expect(vi.mocked(getOrCreateProxy)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(getOrCreateProxy)).toHaveBeenCalledWith(
      recorder.id,
      expect.objectContaining({
        roomId: 700001,
        cookie: "SESSDATA=charged",
        proxyBaseUrl: "http://127.0.0.1:23000/bili/charge-hls?auth=passkey",
      }),
    );
    // 普通取流路径不应被走到
    expect(vi.mocked(getStream)).not.toHaveBeenCalled();
  });

  it("charge + 未开通：抛开通引导文案(含开通入口链接)", async () => {
    const recorder = makeRecorder({
      chargeHlsProxyUrl: "http://127.0.0.1:23000/bili/charge-hls?auth=passkey",
    });
    vi.mocked(getInfo).mockResolvedValue({
      ...baseGetInfo,
      liveType: "charge",
      liveTypeDesc: "充电专属直播(需开通)",
      canRecord: false,
      chargeLink: "https://member.bilibili.com/mall/upower-pay?room_id=700001",
    } as never);

    await expect(recorder.getStream()).rejects.toThrow(
      "充电专属直播：需开通充电后观看，开通入口: https://member.bilibili.com/mall/upower-pay?room_id=700001",
    );
    expect(vi.mocked(getOrCreateProxy)).not.toHaveBeenCalled();
  });

  it("charge + canRecord 但未注入代理基址：抛配置缺失错误", async () => {
    const recorder = makeRecorder();
    vi.mocked(getInfo).mockResolvedValue({
      ...baseGetInfo,
      liveType: "charge",
      liveTypeDesc: "充电专属直播(需开通)",
      canRecord: true,
    } as never);

    await expect(recorder.getStream()).rejects.toThrow("chargeHlsProxyUrl");
    expect(vi.mocked(getOrCreateProxy)).not.toHaveBeenCalled();
  });

  it("normal：走原取流路径，不创建观看代理", async () => {
    const recorder = makeRecorder({
      chargeHlsProxyUrl: "http://127.0.0.1:23000/bili/charge-hls?auth=passkey",
    });
    vi.mocked(getInfo).mockResolvedValue({
      ...baseGetInfo,
      liveType: "normal",
      liveTypeDesc: "普通直播",
      canRecord: true,
    } as never);
    vi.mocked(getStream).mockResolvedValue({
      currentStream: { name: "原画", source: "主线", url: "https://cdn.example.com/live.flv" },
    } as never);

    const res = await recorder.getStream();

    expect(res).toEqual({ name: "原画", source: "主线", url: "https://cdn.example.com/live.flv" });
    expect(vi.mocked(getStream)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(getOrCreateProxy)).not.toHaveBeenCalled();
  });
});
