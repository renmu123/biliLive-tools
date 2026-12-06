/**
 * 充电专属直播观看代理：把上游加密 HLS(BiliDRM cbcs)本地解密为明文 fMP4，
 * 以标准 LIVE m3u8 对外服务，供内置播放器(hls.js)直接播放。
 *
 * 与录制引擎(charge-engine.ts)平行：同样轮询上游 m3u8 逐分片下载，但以
 * "init + 单分片"为粒度调用 ffmpeg 解密，明文媒体段存内存环形缓冲，
 * 经本地 HTTP 端点(路由见 http/webhook.ts /bili/charge-hls/*)供给播放器。
 *
 * 生命周期：
 *  - 首次 getPlaylist 惰性启动轮询；连续 MAX_IDLE_POLLS 个周期无新分片 → stale 停轮询
 *  - IDLE_RECYCLE_MS 内无人请求 → 停轮询(下次请求重启)；录制不受本代理影响
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

import { getChargeRoomPlayInfo } from "./bilibili_api.js";
import { getWbiKeysCached } from "./stream.js";
import { assertStreamUrlSafe } from "./safe-url.js";
import { fetchContentKey, KEY_RETRY_COUNT } from "./charge-license.js";
import { parseM3u8, isStreamStalled, randomAesKeyHex } from "./charge-engine.js";

const POLL_INTERVAL_MS = 2200;
/** 分片/init/证书等流媒体请求超时 */
const FETCH_TIMEOUT_MS = 10_000;
/**
 * 内存环形缓冲上限(段)。上游 targetDuration≈2s，120 段 ≈ 4 分钟，
 * 兼顾起播前的预热与内存占用(每段明文约数百 KB)。
 */
const MAX_BUFFERED_SEGMENTS = 120;
/** getPlaylist 连续无人访问的回收阈值：超过后停轮询，下次请求重启 */
const IDLE_RECYCLE_MS = 5 * 60_000;

/** 空闲回收判定：距上次访问超过阈值即应停轮询(纯函数，便于测试) */
export function shouldRecycleIdle(lastAccessAt: number, now: number): boolean {
  return now - lastAccessAt >= IDLE_RECYCLE_MS;
}
/** getPlaylist 惰性启动后等待首个分片入缓冲的超时 */
const FIRST_SEGMENT_WAIT_MS = 15_000;
/** 单分片解密 ffmpeg 超时 */
const DECRYPT_TIMEOUT_MS = 30_000;

/** 流媒体请求通用头(与录制引擎一致：UA/Referer/可选 cookie) */
function streamHeaders(cookie?: string): Record<string, string> {
  return {
    "User-Agent":
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    Referer: "https://live.bilibili.com/",
    ...(cookie ? { Cookie: cookie } : {}),
  };
}

/**
 * 从首个 moof box 处切出纯媒体段：ffmpeg 产物前部含 ftyp/moov 等 init 前缀，
 * 播放列表以逐段 EXT-X-MAP 指向 init 端点，媒体段必须只含 moof 起始的部分。
 * 找不到 moof(非 fragmented 产物)时返回 null。
 */
export function sliceFromFirstMoof(buf: Buffer): Buffer | null {
  let offset = 0;
  while (offset + 8 <= buf.length) {
    let size = buf.readUInt32BE(offset);
    const type = buf.subarray(offset + 4, offset + 8).toString("latin1");
    if (size === 1) {
      // 64 位 largesize
      if (offset + 16 > buf.length) return null;
      const big = buf.readBigUInt64BE(offset + 8);
      if (big > BigInt(Number.MAX_SAFE_INTEGER)) return null;
      size = Number(big);
    } else if (size === 0) {
      size = buf.length - offset;
    }
    if (size < 8) return null;
    if (type === "moof") {
      return Buffer.from(buf.subarray(offset));
    }
    offset += size;
  }
  return null;
}

/** 播放列表段(URI 已由调用方拼好，纯函数便于测试) */
export interface PlaylistSegment {
  /** 全局自增序号，作为滑动窗口 MEDIA-SEQUENCE 基准 */
  index: number;
  /** 上游 m3u8 的 EXTINF 时长(秒) */
  duration: number;
  /** 该段所属 init 代次的 URI */
  initUri: string;
  /** 该段明文媒体 URI */
  uri: string;
}

/**
 * 生成 EVENT 风格 LIVE 播放列表(无 ENDLIST，播放器持续 reload)。
 * EXT-X-MAP 内联在每个分片之前指向其所属代次的 init(hls.js 支持逐段 MAP，
 * KID/init 轮换时播放器自动重新加载初始化段)。
 */
export function buildPlaylist(
  targetDuration: number,
  segments: PlaylistSegment[],
  ended = false,
): string {
  const lines = [
    "#EXTM3U",
    "#EXT-X-VERSION:6",
    `#EXT-X-TARGETDURATION:${Math.max(1, Math.ceil(targetDuration))}`,
  ];
  const first = segments[0];
  if (first) {
    lines.push(`#EXT-X-MEDIA-SEQUENCE:${first.index}`);
  }
  for (const seg of segments) {
    lines.push(`#EXT-X-MAP:URI="${seg.initUri}"`);
    lines.push(`#EXTINF:${seg.duration.toFixed(3)},`);
    lines.push(seg.uri);
  }
  // stale(疑似下播)时补 ENDLIST 让播放器正常收尾，而非无限轮询
  if (ended) {
    lines.push("#EXT-X-ENDLIST");
  }
  return `${lines.join("\n")}\n`;
}

interface BufferedSegment {
  index: number;
  duration: number;
  /** 所属 KID(调试与密钥代次追踪用) */
  kid: string;
  /** 所属 init 代次 */
  initGen: number;
  /** 明文媒体段(自首个 moof 起) */
  data: Buffer;
}

export interface ChargePlaybackProxyOpts {
  recorderId: string;
  roomId: number;
  /** 已开通充电的登录态 cookie */
  cookie?: string;
  /** 覆盖 ffmpeg 可执行文件路径，默认取 PATH 上的 ffmpeg */
  ffmpegPath?: string;
  debugLevel?: "none" | "basic" | "verbose";
  /**
   * 观看代理 HTTP 基址(含鉴权 query)，如
   * `http://127.0.0.1:PORT/bili/charge-hls?auth=KEY`；
   * 播放列表与子资源 URL 以它为基生成(保留 query)。
   */
  proxyBaseUrl: string;
}

export class ChargePlaybackProxy {
  private readonly recorderId: string;
  private readonly roomId: number;
  private readonly cookie?: string;
  private readonly ffmpegPath: string;
  private readonly debugLevel: "none" | "basic" | "verbose";
  private readonly proxyBaseUrl: string;

  private running = false;
  private pollTask: Promise<void> | null = null;
  private stale = false;
  private idlePollCount = 0;
  private consecutivePollErrors = 0;
  private lastAccessAt = 0;

  private m3u8Url: string | null = null;
  private baseDir = "";
  private licenseUrl: string | null = null;
  private certPem: Buffer | null = null;

  /** KID → 内容密钥 hex(KID 轮换时重新协商，旧密钥保留供边界分片解密) */
  private readonly keys = new Map<string, string>();
  private currentKid: string | null = null;

  private targetDuration = 2;
  /** init 代次 → init 原始缓冲(init 本身不加密，原样缓存) */
  private readonly inits = new Map<number, Buffer>();
  private initUriSeen: string | null = null;
  private currentGen = 0;

  private readonly segments: BufferedSegment[] = [];
  private readonly seenSegments = new Set<string>();
  private nextIndex = 0;
  private tmpSeq = 0;

  constructor(opts: ChargePlaybackProxyOpts) {
    this.recorderId = opts.recorderId;
    this.roomId = opts.roomId;
    this.cookie = opts.cookie;
    this.ffmpegPath = opts.ffmpegPath ?? "ffmpeg";
    this.debugLevel = opts.debugLevel ?? "none";
    this.proxyBaseUrl = opts.proxyBaseUrl;
  }

  get isStale(): boolean {
    return this.stale;
  }

  get bufferedCount(): number {
    return this.segments.length;
  }

  get consecutiveErrors(): number {
    return this.consecutivePollErrors;
  }

  /** 代理播放列表 URL(以 .m3u8 结尾，渲染端按扩展名分发到 hls.js) */
  get playlistUrl(): string {
    return this.childUrl(`${this.recorderId}/index.m3u8`);
  }

  /** 在基址上追加路径(保留 auth query) */
  private childUrl(subPath: string): string {
    const u = new URL(this.proxyBaseUrl);
    u.pathname = `${u.pathname.replace(/\/+$/, "")}/${subPath}`;
    return u.toString();
  }

  private debug(type: string, text: string): void {
    if (this.debugLevel !== "none") {
      console[type === "error" ? "error" : "log"](`[charge-playback] ${text}`);
    }
  }

  /** 幂等启动：初始化取流元数据并启动轮询循环 */
  async start(): Promise<void> {
    if (this.running) return;
    this.running = true;
    this.stale = false;
    this.idlePollCount = 0;
    this.lastAccessAt = Date.now();
    try {
      await this.initStream();
    } catch (e) {
      this.running = false;
      throw e;
    }
    this.pollTask = this.pollLoop();
  }

  /** 停止轮询(不清理缓冲与密钥，播放器端已请求的分片仍可命中) */
  stop(): void {
    this.running = false;
    this.pollTask = null;
  }

  /**
   * 获取播放列表；代理未运行且非 stale 时惰性重启，并等待首个分片入缓冲，
   * 避免播放器拿到空列表后多等一个 reload 周期。
   */
  async getPlaylist(): Promise<string> {
    this.lastAccessAt = Date.now();
    if (!this.running && !this.stale) {
      await this.start().catch((e) => {
        throw new Error(`充电直播观看代理启动失败: ${e instanceof Error ? e.message : String(e)}`);
      });
      await this.waitForFirstSegment();
    }
    if (this.segments.length === 0 && this.stale) {
      throw new Error("充电直播已结束或当前不可观看");
    }
    const ended = this.stale && !this.running;
    return buildPlaylist(
      this.targetDuration,
      this.segments.map((s) => ({
        index: s.index,
        duration: s.duration,
        initUri: this.childUrl(`${this.recorderId}/init/${s.initGen}`),
        uri: this.childUrl(`${this.recorderId}/seg/${s.index}`),
      })),
      ended,
    );
  }

  getInit(gen: number): Buffer | undefined {
    this.lastAccessAt = Date.now();
    return this.inits.get(gen);
  }

  getSegment(index: number): Buffer | undefined {
    this.lastAccessAt = Date.now();
    return this.segments.find((s) => s.index === index)?.data;
  }

  private async waitForFirstSegment(): Promise<void> {
    const deadline = Date.now() + FIRST_SEGMENT_WAIT_MS;
    while (this.segments.length === 0 && this.running && Date.now() < deadline) {
      await sleep(200);
    }
  }

  /** WBI 签名取流 → 选定加密 fmp4 流 → 记录 m3u8/license 元数据 → 下载证书 */
  private async initStream(): Promise<void> {
    const wbiKeys = await getWbiKeysCached(this.cookie);
    const info = await getChargeRoomPlayInfo(this.roomId, { cookie: this.cookie, wbiKeys });
    const picked =
      info.streamUrls.find((s) => s.codec === "avc" && s.format === "fmp4" && s.drm) ??
      info.streamUrls.find((s) => s.drm) ??
      info.streamUrls[0];
    if (!picked) {
      throw new Error("充电专属直播未返回可用流（可能未开通或已下播）");
    }
    this.m3u8Url = picked.url;
    this.baseDir = this.m3u8Url.substring(0, this.m3u8Url.lastIndexOf("/") + 1);
    const drmSystem =
      picked.drm_key_systems.find((s) => s.license_url && s.certificate_url) ??
      picked.drm_key_systems[0];
    this.licenseUrl = (drmSystem?.license_url as string) ?? null;

    if (drmSystem?.certificate_url) {
      this.certPem = await downloadBuffer(
        drmSystem.certificate_url as string,
        streamHeaders(this.cookie),
      );
    }
    this.debug("common", `充电观看代理取流成功 room=${this.roomId}`);
  }

  private async pollLoop(): Promise<void> {
    while (this.running) {
      let newSegments = 0;
      try {
        newSegments = await this.pollOnce();
        this.consecutivePollErrors = 0;
        this.idlePollCount = newSegments > 0 ? 0 : this.idlePollCount + 1;
      } catch (e) {
        // 失败不终止代理(仅记入状态)；失败轮无新分片同样推进停滞计数
        this.consecutivePollErrors += 1;
        this.idlePollCount += 1;
        this.debug(
          "error",
          `充电观看流轮询异常(连续第${this.consecutivePollErrors}次): ${e instanceof Error ? e.message : String(e)}`,
        );
      }
      if (isStreamStalled(this.idlePollCount)) {
        // 连续无新分片(含持续失败)：疑似下播，停轮询并标记 stale
        this.stale = true;
        this.running = false;
        this.pollTask = null;
        this.debug("common", `充电观看流连续 ${this.idlePollCount} 个周期无新分片，标记 stale`);
        return;
      }
      if (shouldRecycleIdle(this.lastAccessAt, Date.now())) {
        // 空闲回收：无人观看时停轮询，下次 getPlaylist 重启
        this.running = false;
        this.pollTask = null;
        this.debug("common", "充电观看代理空闲超时，暂停轮询");
        return;
      }
      await sleep(POLL_INTERVAL_MS);
    }
    this.pollTask = null;
  }

  /** 返回本轮新入缓冲的分片数量(供停滞看门狗判定) */
  private async pollOnce(): Promise<number> {
    if (!this.m3u8Url) throw new Error("m3u8 未初始化");
    assertStreamUrlSafe(this.m3u8Url);
    const res = await fetch(this.m3u8Url, {
      headers: streamHeaders(this.cookie),
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`m3u8 拉取 HTTP ${res.status}`);
    }
    const playlist = await res.text();
    const info = parseM3u8(playlist);
    this.targetDuration = info.targetDuration;

    // KID 变化时协商新密钥(旧密钥保留在 keys 供边界分片解密)
    const kid =
      playlist.match(/KEYID=0x([0-9a-f]{32})/)?.[1] ??
      playlist.match(/bili:\/\/([0-9a-f]{32})/)?.[1] ??
      null;
    if (kid) {
      this.currentKid = kid;
      if (!this.keys.has(kid)) {
        await this.obtainKey(kid);
      }
    }

    // init 变更(mapUri 变化/KID 轮换)：拉取新 init 原样缓存，按代次编号
    if (info.mapUri && info.mapUri !== this.initUriSeen) {
      this.currentGen += 1;
      const init = await downloadBuffer(
        new URL(info.mapUri, this.baseDir).href,
        streamHeaders(this.cookie),
      );
      this.inits.set(this.currentGen, init);
      this.initUriSeen = info.mapUri;
    }

    const initBuf = this.inits.get(this.currentGen);
    let newSegments = 0;
    for (const seg of info.segments) {
      if (this.seenSegments.has(seg)) continue;
      this.seenSegments.add(seg);
      const keyHex = this.currentKid ? this.keys.get(this.currentKid) : undefined;
      if (!keyHex) {
        this.debug("error", `分片缺少内容密钥 KID=${this.currentKid?.slice(0, 8) ?? "?"}，丢弃`);
        continue;
      }
      try {
        const enc = await downloadBuffer(
          new URL(seg, this.baseDir).href,
          streamHeaders(this.cookie),
        );
        const clear = await this.decryptSegment(enc, keyHex, initBuf);
        this.pushSegment(clear, info.targetDuration);
        newSegments += 1;
      } catch (e) {
        // 单分片解密失败丢弃即可(KID 轮换边界偶发)，不中断整轮轮询
        this.debug("error", `分片解密失败已丢弃: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return newSegments;
  }

  /** 密钥协商(带独立重试，见 charge-license) */
  private async obtainKey(kidHex: string): Promise<void> {
    if (!this.certPem) throw new Error("缺少 BiliDRM 证书，无法取密钥");
    if (!this.licenseUrl) throw new Error("缺少 license URL");
    const keyHex = await fetchContentKey({
      kid: kidHex,
      aesKeyHex: randomAesKeyHex(),
      licenseUrl: this.licenseUrl,
      certificatePem: this.certPem,
      cookie: this.cookie,
      headers: streamHeaders(this.cookie),
      onRetry: (attempt, e) => {
        this.debug(
          "error",
          `充电观看密钥获取失败(第${attempt}/${KEY_RETRY_COUNT}次): ${e instanceof Error ? e.message : String(e)}`,
        );
      },
    });
    this.keys.set(kidHex, keyHex);
    this.debug("common", `充电观看密钥获取成功 KID=${kidHex.slice(0, 8)}…`);
  }

  /**
   * 逐分片解密：临时文件 = init + 加密分片，ffmpeg -decryption_key 输出明文，
   * 再从首个 moof 处切出纯媒体段。临时文件一律写 os.tmpdir()，用完即删。
   */
  private async decryptSegment(enc: Buffer, keyHex: string, initBuf?: Buffer): Promise<Buffer> {
    const seq = (this.tmpSeq += 1);
    const tmpIn = path.join(os.tmpdir(), `charge-view-${this.recorderId}-${Date.now()}-${seq}.m4s`);
    const tmpOut = `${tmpIn}.clear.mp4`;
    try {
      fs.writeFileSync(tmpIn, Buffer.concat([initBuf ?? Buffer.alloc(0), enc]));
      const { code, stderr } = await runFfmpeg(
        this.ffmpegPath,
        [
          "-y",
          "-v",
          "error",
          "-decryption_key",
          keyHex,
          "-i",
          tmpIn,
          "-c",
          "copy",
          // 单分片输入时 ffmpeg 默认会合并为普通 moov 结构，必须强制 fragmented
          // 输出，否则播放列表拿不到 moof 媒体段
          "-movflags",
          "empty_moov+default_base_moof",
          "-f",
          "mp4",
          tmpOut,
        ],
        DECRYPT_TIMEOUT_MS,
      );
      if (code !== 0) {
        throw new Error(`解密失败(exit=${code}): ${stderr.slice(-200)}`);
      }
      const out = fs.readFileSync(tmpOut);
      const media = sliceFromFirstMoof(out);
      if (!media) {
        throw new Error("解密产物非 fragmented mp4(未找到 moof box)");
      }
      return media;
    } finally {
      fs.rmSync(tmpIn, { force: true });
      fs.rmSync(tmpOut, { force: true });
    }
  }

  private pushSegment(data: Buffer, duration: number): void {
    this.segments.push({
      index: this.nextIndex,
      duration,
      kid: this.currentKid ?? "",
      initGen: this.currentGen,
      data,
    });
    this.nextIndex += 1;
    while (this.segments.length > MAX_BUFFERED_SEGMENTS) {
      this.segments.shift();
    }
  }
}

async function downloadBuffer(url: string, headers: Record<string, string>): Promise<Buffer> {
  assertStreamUrlSafe(url);
  const res = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new Error(`分片下载失败 HTTP ${res.status}: ${url.slice(0, 100)}`);
  }
  return Buffer.from(await res.arrayBuffer());
}

async function runFfmpeg(
  ffmpegPath: string,
  args: string[],
  timeoutMs: number,
): Promise<{ code: number | null; stderr: string }> {
  return new Promise((resolve) => {
    const proc = spawn(ffmpegPath, args, { windowsHide: true });
    let stderr = "";
    const timer = setTimeout(() => proc.kill("SIGKILL"), timeoutMs);
    proc.stderr.on("data", (d) => (stderr += d));
    proc.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stderr });
    });
    proc.on("error", (e) => {
      clearTimeout(timer);
      resolve({ code: -1, stderr: String(e) });
    });
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** 静态注册表：recorderId → 代理实例(观看入口与 HTTP 路由共享) */
export const proxyRegistry = new Map<string, ChargePlaybackProxy>();

export function getOrCreateProxy(
  recorderId: string,
  opts: ChargePlaybackProxyOpts,
): ChargePlaybackProxy {
  let proxy = proxyRegistry.get(recorderId);
  if (!proxy) {
    proxy = new ChargePlaybackProxy(opts);
    proxyRegistry.set(recorderId, proxy);
  }
  return proxy;
}

export function stopProxy(recorderId: string): void {
  proxyRegistry.get(recorderId)?.stop();
  proxyRegistry.delete(recorderId);
}
