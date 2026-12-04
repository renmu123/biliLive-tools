import { describe, it, expect, vi, beforeEach } from "vitest";
import { provider } from "../src/index";
import { getInfo } from "../src/stream";

// API 层全部 mock，行为由用例指定
vi.mock("../src/stream", () => ({
  getLiveStatus: vi.fn(),
  getInfo: vi.fn(),
  getStream: vi.fn(),
  getStrictStream: vi.fn(),
}));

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

describe("provider.matchURL / resolveChannelInfoFromURL 识别", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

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
