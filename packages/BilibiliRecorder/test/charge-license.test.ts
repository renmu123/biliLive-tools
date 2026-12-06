import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fetchContentKey, KEY_RETRY_COUNT } from "../src/charge-license";
import { genSPC, parseCKC } from "../src/drm/bili-drm";

// DRM 协议原语替换为桩：本模块只测请求编排(超时/重试/错误语义)
vi.mock("../src/drm/bili-drm", () => ({
  genSPC: vi.fn(),
  parseCKC: vi.fn(),
}));

const baseOpts = {
  kid: "a".repeat(32),
  aesKeyHex: "11".repeat(8),
  licenseUrl: "https://drm.example.com/license",
  certificatePem: Buffer.from("-----BEGIN CERTIFICATE-----"),
  retryIntervalMs: 0,
};

describe("charge-license fetchContentKey", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(genSPC).mockResolvedValue({ osStatus: 0, spc: "SPC-BASE64" } as never);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("首次成功：POST license 并解析出内容密钥 hex", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(
        () => new Response(JSON.stringify({ status: 200, ckc: "Q0tD" }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(parseCKC).mockReturnValue({
      osStatus: 0,
      key: Buffer.from("ab".repeat(16), "hex").toString("base64"),
    } as never);

    const keyHex = await fetchContentKey(baseOpts);

    expect(keyHex).toBe("ab".repeat(16));
    expect(genSPC).toHaveBeenCalledWith(baseOpts.kid, baseOpts.aesKeyHex, baseOpts.certificatePem);
    const [, init] = fetchMock.mock.calls[0];
    expect(init.method).toBe("POST");
    expect(init.headers["Content-Type"]).toBe("text/json");
    expect(init.headers["Origin"]).toBe("https://live.bilibili.com");
    expect(JSON.parse(init.body)).toEqual({ spc: "SPC-BASE64", stream_type: "live" });
  });

  it("cookie 与调用方 headers 一并携带", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(
        () => new Response(JSON.stringify({ status: 200, ckc: "Q0tD" }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(parseCKC).mockReturnValue({ osStatus: 0, key: "AAAA" } as never);

    await fetchContentKey({
      ...baseOpts,
      cookie: "SESSDATA=xxx",
      headers: { Referer: "https://live.bilibili.com/" },
    });

    const [, init] = fetchMock.mock.calls[0];
    expect(init.headers.Cookie).toBe("SESSDATA=xxx");
    expect(init.headers.Referer).toBe("https://live.bilibili.com/");
  });

  it("瞬时失败后重试成功，onRetry 按尝试次数回调", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementationOnce(
        () => new Response(JSON.stringify({ status: 500, message: "busy" }), { status: 200 }),
      )
      .mockImplementationOnce(
        () => new Response(JSON.stringify({ status: 200, ckc: "Q0tD" }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const keyBase64 = Buffer.from("cd".repeat(16), "hex").toString("base64");
    vi.mocked(parseCKC).mockReturnValue({ osStatus: 0, key: keyBase64 } as never);
    const onRetry = vi.fn();

    const keyHex = await fetchContentKey({ ...baseOpts, onRetry });

    expect(keyHex).toBe("cd".repeat(16));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(onRetry.mock.calls[0][0]).toBe(1);
  });

  it(`重试耗尽(${KEY_RETRY_COUNT}次)：抛出末次错误`, async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(
        () => new Response(JSON.stringify({ status: 403, message: "denied" }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);
    const onRetry = vi.fn();

    await expect(fetchContentKey({ ...baseOpts, onRetry })).rejects.toThrow("denied");
    expect(fetchMock).toHaveBeenCalledTimes(KEY_RETRY_COUNT);
    expect(onRetry).toHaveBeenCalledTimes(KEY_RETRY_COUNT);
  });

  it("ParseCKC 未得到密钥同样计入重试", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation(
        () => new Response(JSON.stringify({ status: 200, ckc: "Q0tD" }), { status: 200 }),
      );
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(parseCKC).mockReturnValue({ osStatus: -42000 } as never);

    await expect(fetchContentKey(baseOpts)).rejects.toThrow("ParseCKC");
    expect(fetchMock).toHaveBeenCalledTimes(KEY_RETRY_COUNT);
  });
});
