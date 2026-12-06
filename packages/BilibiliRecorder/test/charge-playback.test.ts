import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  sliceFromFirstMoof,
  buildPlaylist,
  shouldRecycleIdle,
  ChargePlaybackProxy,
  proxyRegistry,
  getOrCreateProxy,
  stopProxy,
} from "../src/charge-playback";
import { getChargeRoomPlayInfo, getWbiKeysCached } from "../src/stream";
import { fetchContentKey } from "../src/charge-license";

// 上游取流与密钥协商替换为桩：本文件只测代理自身的编排/缓冲/状态机
vi.mock("../src/stream", () => ({
  getChargeRoomPlayInfo: vi.fn(),
  getWbiKeysCached: vi.fn().mockResolvedValue({ imgKey: "a".repeat(32), subKey: "b".repeat(32) }),
}));
vi.mock("../src/charge-license", () => ({
  fetchContentKey: vi.fn(),
  KEY_RETRY_COUNT: 3,
  LICENSE_FETCH_TIMEOUT_MS: 15_000,
}));

/** 构造一个标准 mp4 box(size+type+payload) */
function box(type: string, payload: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(payload.length + 8, 0);
  header.write(type, 4, "latin1");
  return Buffer.concat([header, payload]);
}

function makePlaylist(kid: string, segNames: string[], initName = "init0.mp4"): string {
  const lines = [
    "#EXTM3U",
    "#EXT-X-TARGET-DURATION:2",
    `#EXT-X-MAP:URI="${initName}"`,
    `#EXT-X-KEY:METHOD=SAMPLE-AES,URI="bili://${kid}",IV=0x${"0".repeat(32)}`,
  ];
  for (const seg of segNames) {
    lines.push("#EXTINF:2.000,");
    lines.push(seg);
  }
  return `${lines.join("\n")}\n`;
}

function makeProxy(): ChargePlaybackProxy {
  const proxy = new ChargePlaybackProxy({
    recorderId: "rec-1",
    roomId: 700001,
    cookie: "SESSDATA=charged",
    ffmpegPath: "ffmpeg",
    debugLevel: "none",
    proxyBaseUrl: "http://127.0.0.1:23000/bili/charge-hls?auth=passkey",
  });
  // 直接注入取流元数据(跳过 initStream 的网络流程)
  (proxy as unknown as Record<string, unknown>).m3u8Url =
    "https://cdn.example.com/live/playlist.m3u8";
  (proxy as unknown as Record<string, unknown>).baseDir = "https://cdn.example.com/live/";
  (proxy as unknown as Record<string, unknown>).licenseUrl = "https://drm.example.com/license";
  (proxy as unknown as Record<string, unknown>).certPem = Buffer.from("cert");
  return proxy;
}

const KID_A = "a".repeat(32);
const KID_B = "b".repeat(32);

describe("charge-playback 纯函数", () => {
  describe("sliceFromFirstMoof", () => {
    it("ftyp+moov+moof：自首个 moof 处切出纯媒体段", () => {
      const moof = box("moof", Buffer.from("media-payload"));
      const mdat = box("mdat", Buffer.from("abc"));
      const buf = Buffer.concat([
        box("ftyp", Buffer.from("isom")),
        box("moov", Buffer.from("mv")),
        moof,
        mdat,
      ]);
      const sliced = sliceFromFirstMoof(buf);
      expect(sliced).not.toBeNull();
      expect(sliced!.equals(Buffer.concat([moof, mdat]))).toBe(true);
    });

    it("仅 moof(+mdat)：整体返回", () => {
      const moof = box("moof", Buffer.from("x"));
      const mdat = box("mdat", Buffer.from("y"));
      const buf = Buffer.concat([moof, mdat]);
      expect(sliceFromFirstMoof(buf)!.equals(buf)).toBe(true);
    });

    it("无 moof(非 fragmented)：返回 null", () => {
      const buf = Buffer.concat([box("ftyp", Buffer.from("isom")), box("moov", Buffer.from("mv"))]);
      expect(sliceFromFirstMoof(buf)).toBeNull();
    });

    it("64 位 largesize box 正确跳过", () => {
      const payload = Buffer.from("large");
      const header = Buffer.alloc(16);
      header.writeUInt32BE(1, 0);
      header.write("free", 4, "latin1");
      header.writeBigUInt64BE(BigInt(payload.length + 16), 8);
      const moof = box("moof", Buffer.from("m"));
      const buf = Buffer.concat([header, payload, moof]);
      expect(sliceFromFirstMoof(buf)!.equals(moof)).toBe(true);
    });

    it("truncated buffer 返回 null 不抛错", () => {
      expect(sliceFromFirstMoof(Buffer.from("short"))).toBeNull();
    });
  });

  describe("buildPlaylist", () => {
    const initUri = "http://127.0.0.1:23000/bili/charge-hls?auth=passkey/rec-1/init/0";
    const segUri = (n: number) =>
      `http://127.0.0.1:23000/bili/charge-hls?auth=passkey/rec-1/seg/${n}`;

    it("生成 LIVE 播放列表：MEDIA-SEQUENCE 取最老段、MAP 内联每段前、无 ENDLIST", () => {
      const text = buildPlaylist(2, [
        { index: 7, duration: 2, initUri, uri: segUri(7) },
        { index: 8, duration: 2.5, initUri, uri: segUri(8) },
      ]);
      const lines = text.split("\n");
      expect(lines[0]).toBe("#EXTM3U");
      expect(lines).toContain("#EXT-X-MEDIA-SEQUENCE:7");
      expect(text).not.toContain("ENDLIST");
      // MAP 紧邻其分片之前
      const mapIdx = lines.indexOf(`#EXT-X-MAP:URI="${initUri}"`);
      expect(lines[mapIdx + 1]).toBe("#EXTINF:2.000,");
      expect(lines[mapIdx + 2]).toBe(segUri(7));
      expect(lines).toContain("#EXTINF:2.500,");
    });

    it("窗口滑动后 MEDIA-SEQUENCE 随首段推进", () => {
      const text = buildPlaylist(2, [{ index: 12, duration: 2, initUri, uri: segUri(12) }]);
      expect(text).toContain("#EXT-X-MEDIA-SEQUENCE:12");
    });

    it("targetDuration 向上取整且不小于 1", () => {
      expect(buildPlaylist(2, [])).toContain("#EXT-X-TARGETDURATION:2");
      expect(buildPlaylist(1.2, [])).toContain("#EXT-X-TARGETDURATION:2");
      expect(buildPlaylist(0.4, [])).toContain("#EXT-X-TARGETDURATION:1");
    });

    it("stale(ended=true) 时补 ENDLIST", () => {
      const text = buildPlaylist(2, [{ index: 1, duration: 2, initUri, uri: segUri(1) }], true);
      expect(text).toContain("#EXT-X-ENDLIST");
    });
  });

  describe("shouldRecycleIdle", () => {
    it("5 分钟内不回收，达到阈值回收", () => {
      const now = 1_000_000_000;
      expect(shouldRecycleIdle(now - 4 * 60_000, now)).toBe(false);
      expect(shouldRecycleIdle(now - 5 * 60_000, now)).toBe(true);
      expect(shouldRecycleIdle(now - 10 * 60_000, now)).toBe(true);
    });
  });
});

describe("charge-playback 代理", () => {
  let originalFetch: typeof globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    originalFetch = globalThis.fetch;
    vi.mocked(fetchContentKey).mockResolvedValue("11".repeat(16));
    // 解密替换为桩：明文段固定返回，ffmpeg 不参与
    vi.spyOn(
      ChargePlaybackProxy.prototype as unknown as {
        decryptSegment: () => Promise<Buffer>;
      },
      "decryptSegment",
    ).mockImplementation(async () => Buffer.from("plain-segment"));
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
    proxyRegistry.clear();
  });

  /** mock 全局 fetch：按 URL 分发 m3u8/init/分片内容 */
  function stubFetch(routes: Map<string, () => string | Buffer>): void {
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      const url = String(input instanceof Request ? input.url : input);
      const handler = routes.get(url);
      if (!handler) throw new Error(`unexpected fetch: ${url}`);
      const body = handler();
      const buf = typeof body === "string" ? Buffer.from(body) : body;
      return new Response(new Uint8Array(buf), { status: 200 });
    }) as typeof fetch;
  }

  it("childUrl 在基址上追加路径并保留 auth query", () => {
    const proxy = makeProxy();
    expect(proxy.playlistUrl).toBe(
      "http://127.0.0.1:23000/bili/charge-hls/rec-1/index.m3u8?auth=passkey",
    );
  });

  it("密钥按 KID 复用：同 KID 不重复协商，KID 轮换新协商且旧密钥保留", async () => {
    const proxy = makeProxy();
    const playlistUrl = "https://cdn.example.com/live/playlist.m3u8";
    const routes = new Map<string, () => string | Buffer>([
      [playlistUrl, () => makePlaylist(KID_A, ["seg-1.m4s"])],
      ["https://cdn.example.com/live/init0.mp4", () => Buffer.from("init-bytes")],
      ["https://cdn.example.com/live/seg-1.m4s", () => Buffer.from("enc-1")],
    ]);
    stubFetch(routes);

    await (proxy as unknown as { pollOnce: () => Promise<number> }).pollOnce();
    expect(fetchContentKey).toHaveBeenCalledTimes(1);
    expect(fetchContentKey).toHaveBeenCalledWith(expect.objectContaining({ kid: KID_A }));
    const keys = (proxy as unknown as { keys: Map<string, string> }).keys;
    expect(keys.get(KID_A)).toBe("11".repeat(16));

    // 第二轮同 KID 新分片：不再协商
    routes.set(playlistUrl, () => makePlaylist(KID_A, ["seg-2.m4s"]));
    routes.set("https://cdn.example.com/live/seg-2.m4s", () => Buffer.from("enc-2"));
    await (proxy as unknown as { pollOnce: () => Promise<number> }).pollOnce();
    expect(fetchContentKey).toHaveBeenCalledTimes(1);
    expect(proxy.bufferedCount).toBe(2);

    // 第三轮 KID 轮换：新协商一次，旧密钥保留
    routes.set(playlistUrl, () => makePlaylist(KID_B, ["seg-3.m4s", "seg-1.m4s"]));
    routes.set("https://cdn.example.com/live/seg-3.m4s", () => Buffer.from("enc-3"));
    await (proxy as unknown as { pollOnce: () => Promise<number> }).pollOnce();
    expect(fetchContentKey).toHaveBeenCalledTimes(2);
    expect(fetchContentKey).toHaveBeenLastCalledWith(expect.objectContaining({ kid: KID_B }));
    expect(keys.get(KID_A)).toBe("11".repeat(16));
    expect(keys.get(KID_B)).toBe("11".repeat(16));
    // seg-1 已看过不重复入缓冲
    expect(proxy.bufferedCount).toBe(3);
  });

  it("环形缓冲淘汰：超出上限后淘汰最老段，序号仍单调递增", async () => {
    const proxy = makeProxy();
    const routes = new Map<string, () => string | Buffer>();
    const segs: string[] = [];
    for (let i = 1; i <= 5; i++) {
      segs.push(`seg-${i}.m4s`);
      routes.set(`https://cdn.example.com/live/seg-${i}.m4s`, () => Buffer.from(`enc-${i}`));
    }
    routes.set("https://cdn.example.com/live/playlist.m3u8", () => makePlaylist(KID_A, segs));
    routes.set("https://cdn.example.com/live/init0.mp4", () => Buffer.from("init-bytes"));
    stubFetch(routes);

    const poll = (proxy as unknown as { pollOnce: () => Promise<number> }).pollOnce.bind(proxy);
    await poll();

    // 直接灌入超限分片验证淘汰(绕过网络逐轮拉取)
    const push = (
      proxy as unknown as { pushSegment: (b: Buffer, d: number) => void }
    ).pushSegment.bind(proxy);
    for (let i = 0; i < 200; i++) {
      push(Buffer.from(`s${i}`), 2);
    }
    const buffer = (proxy as unknown as { segments: Array<{ index: number; data: Buffer }> })
      .segments;
    expect(buffer.length).toBe(120);
    expect(buffer[0].data.toString()).toBe("s80");
    expect(buffer[119].data.toString()).toBe("s199");
    // 序号保持全局单调
    expect(buffer[1].index - buffer[0].index).toBe(1);
  });

  it("getPlaylist 汇集缓冲生成播放列表：子资源 URL 内嵌 auth query", async () => {
    const proxy = makeProxy();
    // 标记为已运行，避免 getPlaylist 触发惰性启动走网络流程
    (proxy as unknown as { running: boolean }).running = true;
    const push = (
      proxy as unknown as { pushSegment: (b: Buffer, d: number) => void }
    ).pushSegment.bind(proxy);
    push(Buffer.from("s1"), 2);
    push(Buffer.from("s2"), 2);

    const text = await proxy.getPlaylist();
    expect(text).toContain("#EXTM3U");
    expect(text).toContain("#EXT-X-MEDIA-SEQUENCE:0");
    expect(text).toContain(
      '#EXT-X-MAP:URI="http://127.0.0.1:23000/bili/charge-hls/rec-1/init/0?auth=passkey"',
    );
    expect(text).toContain("http://127.0.0.1:23000/bili/charge-hls/rec-1/seg/0?auth=passkey");
    expect(text).toContain("http://127.0.0.1:23000/bili/charge-hls/rec-1/seg/1?auth=passkey");
    expect(text).not.toContain("ENDLIST");
  });

  it("getSegment/getInit 按序号与代次取缓冲", () => {
    const proxy = makeProxy();
    const inits = proxy as unknown as { inits: Map<number, Buffer>; currentGen: number };
    inits.inits.set(0, Buffer.from("init0"));
    inits.inits.set(1, Buffer.from("init1"));
    const push = proxy as unknown as {
      currentGen: number;
      pushSegment: (b: Buffer, d: number) => void;
    };
    push.currentGen = 0;
    push.pushSegment(Buffer.from("s0"), 2);
    push.currentGen = 1;
    push.pushSegment(Buffer.from("s1"), 2);

    expect(proxy.getInit(1)?.toString()).toBe("init1");
    expect(proxy.getInit(9)).toBeUndefined();
    expect(proxy.getSegment(1)?.toString()).toBe("s1");
    expect(proxy.getSegment(99)).toBeUndefined();
    // 淘汰后的段不可取
    for (let i = 0; i < 130; i++) {
      push.pushSegment(Buffer.from(`x${i}`), 2);
    }
    expect(proxy.getSegment(0)).toBeUndefined();
    expect(proxy.getSegment(129)).toBeDefined();
  });

  it("registry：getOrCreateProxy 复用同 id 实例，stopProxy 移除", () => {
    const opts = {
      recorderId: "rec-9",
      roomId: 1,
      proxyBaseUrl: "http://127.0.0.1:1/bili/charge-hls",
    };
    const p1 = getOrCreateProxy("rec-9", opts);
    const p2 = getOrCreateProxy("rec-9", opts);
    expect(p1).toBe(p2);
    expect(proxyRegistry.get("rec-9")).toBe(p1);
    stopProxy("rec-9");
    expect(proxyRegistry.has("rec-9")).toBe(false);
  });

  it("getChargeRoomPlayInfo 未返回流：start 抛错且不进入轮询", async () => {
    vi.mocked(getChargeRoomPlayInfo).mockResolvedValue({
      room_id: 700001,
      live_status: 1,
      streamUrls: [],
      playurl: null,
    } as never);
    const proxy = new ChargePlaybackProxy({
      recorderId: "rec-2",
      roomId: 700001,
      proxyBaseUrl: "http://127.0.0.1:23000/bili/charge-hls",
    });
    await expect(proxy.start()).rejects.toThrow("充电专属直播未返回可用流");
    expect(proxy.bufferedCount).toBe(0);
  });
});
