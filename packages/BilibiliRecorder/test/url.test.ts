import axios from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { provider } from "../src/index.js";
import { getInfo } from "../src/stream.js";
import { resolveShortURL } from "../src/url.js";

vi.mock("../src/stream.js", () => ({ getInfo: vi.fn() }));

afterEach(() => vi.restoreAllMocks());

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(axios, "get").mockRejectedValue(new Error("意外的网络请求"));
  vi.mocked(getInfo).mockResolvedValue({ roomId: 123456, owner: "主播" } as Awaited<
    ReturnType<typeof getInfo>
  >);
});

describe("B 站直播间链接", () => {
  it("从 App 分享文案解析直播间，并使用接口返回的真实房间号", async () => {
    const input = "正在直播，快来围观！https://b23.tv/aB12cd?share_source=copy_web";
    vi.mocked(axios.get).mockResolvedValue({
      headers: { location: "https://live.bilibili.com/h5/42?broadcast_type=0" },
    });

    expect(provider.matchURL(input)).toBe(true);
    await expect(provider.resolveChannelInfoFromURL(input)).resolves.toMatchObject({
      id: "123456",
      owner: "主播",
    });
    expect(axios.get).toHaveBeenCalledWith(
      "https://b23.tv/aB12cd",
      expect.objectContaining({ maxRedirects: 0 }),
    );
    expect(getInfo).toHaveBeenCalledWith("42");
  });

  it("按原域名解析 bili2233.cn 直播间短链接", async () => {
    const input = "https://bili2233.cn/ETqZrlm";
    vi.mocked(axios.get).mockResolvedValue({
      headers: { location: "https://live.bilibili.com/1727071052?share_source=copy_link" },
    });

    await provider.resolveChannelInfoFromURL(input);
    expect(axios.get).toHaveBeenCalledWith(input, expect.objectContaining({ maxRedirects: 0 }));
    expect(getInfo).toHaveBeenCalledWith("1727071052");
  });

  it("标准直播间链接无需额外请求", async () => {
    await provider.resolveChannelInfoFromURL("https://live.bilibili.com/42/?foo=1");
    expect(axios.get).not.toHaveBeenCalled();
    expect(getInfo).toHaveBeenCalledWith("42");
  });

  it("不会把视频短链接当成直播间", async () => {
    vi.mocked(axios.get).mockResolvedValue({
      headers: { location: "https://www.bilibili.com/video/BV1Hs421M755" },
    });
    await expect(provider.resolveChannelInfoFromURL("https://b23.tv/abc")).rejects.toThrow(
      "直播间",
    );
    expect(getInfo).not.toHaveBeenCalled();
  });
});

describe("B 站短链接", () => {
  it.each([
    "https://b23.tv.example.com/abc",
    "https://bili2233.cn.example.org/abc",
    "https://example.com/b23.tv/abc",
    "https://www.douyu.com/123",
  ])("跳过 %s", async (url) => {
    expect(provider.matchURL(url)).toBe(false);
    expect(await resolveShortURL(url)).toBe(url);
    expect(axios.get).not.toHaveBeenCalled();
  });

  it.each([undefined, "https://live.bilibili.com.example.org/42", "https://example.org/42"])(
    "拒绝无效跳转 %s",
    async (location) => {
      vi.mocked(axios.get).mockResolvedValue({ headers: { location } });
      await expect(resolveShortURL("https://b23.tv/abc")).rejects.toThrow("短链接");
      expect(axios.get).toHaveBeenCalledTimes(1);
    },
  );

  it("短链请求失败时提示用户", async () => {
    vi.mocked(axios.get).mockRejectedValue(new Error("timeout"));
    await expect(resolveShortURL("https://b23.tv/abc")).rejects.toThrow("解析 B 站短链接失败");
  });
});
