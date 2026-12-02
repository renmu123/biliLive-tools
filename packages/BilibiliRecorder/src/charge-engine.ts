/**
 * 充电专属直播录制引擎（BiliDRM cbcs 解密管线）。
 *
 * 作为 IDownloader 形状的 drop-in 实现：由 BilibiliRecorder 在
 * liveType==="charge" && canRecord 时替代通用下载器。
 *
 * 管线：WBI 签名取流 → 轮询 m3u8 下载分片(本地缓存) → KID 变化时经 BiliDRM
 * 密钥协商(GenSPC → license → ParseCKC，见 ./drm/) 获取内容密钥 → 按 60s 窗口调用
 * ffmpeg -decryption_key 解密出标准 mp4 → 对外走常规 videoFileCreated/Completed 事件。
 *
 * 已知局限：
 *  - KID 轮换瞬间会闭窗（换密钥解密需按窗口隔离）
 *  - 断流容忍按持续时间判定（STREAM_DOWN_TOLERANCE_MS），超时后终止由上层下一检查周期重试
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { EventEmitter } from "node:events";
import { spawn } from "node:child_process";

import {
  getChargeRoomPlayInfo,
  getWbiKeys,
  type ChargeDrmKeySystem,
} from "./bilibili_api.js";
import { assertStreamUrlSafe } from "./safe-url.js";
import { genSPC, parseCKC } from "./drm/bili-drm.js";
import { ensureFolderExist } from "./utils.js";
import type { VideoFileCreatedPayload } from "@bililive-tools/manager";

const POLL_INTERVAL_MS = 2200;
const WINDOW_MS = 60_000;
/** 断流容忍窗口：连续拉取失败的持续时间超过该值才终止（对齐通用下载器重连容忍量级） */
const STREAM_DOWN_TOLERANCE_MS = 90_000;
/** 断流重试退避上限 */
const RETRY_MAX_INTERVAL_MS = 10_000;
/** 分片/init/证书等流媒体请求超时（避免连接 stall 时 undici 默认 300s 才失败） */
const SEGMENT_FETCH_TIMEOUT_MS = 10_000;
/** m3u8 轮询请求超时 */
const PLAYLIST_FETCH_TIMEOUT_MS = 10_000;
/** license 密钥协商请求超时（服务端往返较慢） */
const LICENSE_FETCH_TIMEOUT_MS = 15_000;
/** 密钥协商瞬时失败独立重试次数（KID 轮换时边界分片不可复得，值得多试） */
const KEY_RETRY_COUNT = 3;
const KEY_RETRY_INTERVAL_MS = 1_000;
/**
 * 停滞判定：连续无新分片的轮询周期数达到该值即视为流停滞（疑似下播）。
 * 固定周期数方案：30 × 2.2s ≈ 66s，落在 60s 量级；相比按 targetDuration 折算
 * 不受播放列表临时波动影响，实现与测试更直接。
 */
const MAX_IDLE_POLLS = 30;
/** 解密连续失败终止阈值（ffmpeg 缺失/密钥不匹配等不可恢复场景，避免无限空录） */
const MAX_CONSECUTIVE_DECRYPT_ERRORS = 3;

/** 解密连续失败：重试不可恢复（ffmpeg 缺失/密钥不匹配等），需立即终止录制而非进入断流容忍 */
class DecryptFatalError extends Error {}

/** 生成随机会话包装密钥（16 字符 hex，与官方 SDK 客户端行为一致）。 */
function randomAesKeyHex(): string {
  return Array.from(crypto.randomBytes(8))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** 充电引擎固定产出 mp4，而保存规则默认不含扩展名：输出必须补 .mp4，否则 ffmpeg 无法识别输出格式。 */
export function withMp4Ext(p: string): string {
  return p.toLowerCase().endsWith(".mp4") ? p : `${p}.mp4`;
}

/**
 * 选定窗口输出路径：默认规则路径已存在同名文件时，改用 extraMs（补毫秒）规则重生成一次，
 * 与通用下载器 StreamManager 的重名处理语义一致。
 */
export function pickWindowOutputPath(
  getSavePath: (data: { startTime: number; title?: string; extraMs?: boolean }) => string,
  fileExists: (p: string) => boolean,
  startTime: number,
  title?: string,
): string {
  let base = getSavePath({ startTime, title });
  if (fileExists(withMp4Ext(base))) {
    base = getSavePath({ startTime, title, extraMs: true });
  }
  return withMp4Ext(base);
}

/** 停滞判定：连续无新分片的轮询周期数达到上限即视为流已停滞（疑似下播）。 */
export function isStreamStalled(idlePollCount: number): boolean {
  return idlePollCount >= MAX_IDLE_POLLS;
}

/** 断流重试退避：上一个间隔翻倍，上限 RETRY_MAX_INTERVAL_MS。 */
export function nextRetryDelayMs(previousMs: number): number {
  return Math.min(previousMs * 2, RETRY_MAX_INTERVAL_MS);
}

export interface ChargeEngineOpts {
  roomId: number;
  /** 已开通充电的登录态 cookie */
  cookie?: string;
  getSavePath: (data: { startTime: number; title?: string; extraMs?: boolean }) => string;
  title?: string;
  debugLevel?: "none" | "basic" | "verbose";
  /** 覆盖 ffmpeg 可执行文件路径，默认取 PATH 上的 ffmpeg */
  ffmpegPath?: string;
}

interface M3u8Info {
  targetDuration: number;
  mapUri?: string;
  segments: string[];
}

function parseM3u8(text: string): M3u8Info {
  let targetDuration = 2;
  let mapUri: string | undefined;
  const segments: string[] = [];
  for (const line of text.split("\n").map((l) => l.trim())) {
    if (!line) continue;
    if (line.startsWith("#EXT-X-TARGET-DURATION:")) {
      targetDuration = Number(line.split(":")[1]) || 2;
    } else if (line.startsWith("#EXT-X-MAP:")) {
      mapUri = line.match(/URI="([^"]+)"/)?.[1];
    } else if (!line.startsWith("#")) {
      segments.push(line);
    }
  }
  return { targetDuration, mapUri, segments };
}

async function downloadBuffer(url: string, headers: Record<string, string>): Promise<Buffer> {
  assertStreamUrlSafe(url);
  const res = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(SEGMENT_FETCH_TIMEOUT_MS),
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

export class ChargeDownloader extends EventEmitter {
  type = "charge" as const;
  readonly hasSegment = false;
  readonly segment: number | string | undefined;
  readonly inputOptions: string[] = [];
  readonly disableDanma = false;
  readonly headers: Record<string, string | undefined> | undefined;
  readonly proxy?: string;
  readonly getSavePath: ChargeEngineOpts["getSavePath"];

  private readonly roomId: number;
  private readonly cookie?: string;
  private readonly title?: string;
  private readonly ffmpegPath: string;
  private readonly debugLevel: "none" | "basic" | "verbose";

  private running = false;
  private stopping = false;
  private mainLoopTask: Promise<void> | null = null;

  private m3u8Url: string | null = null;
  private baseDir = "";
  private licenseUrl: string | null = null;
  private certPem: Buffer | null = null;
  private currentKid: string | null = null;
  private currentKeyHex: string | null = null;
  private seenSegments = new Set<string>();

  private initBuf: Buffer | null = null;
  private initUriSeen: string | null = null;
  private windowEncPath: string | null = null;
  private windowOutPath: string | null = null;
  // 分窗起点仅写入未读取，保留供调试观测；公开为实例字段以通过 noUnusedLocals 检查
  windowStartedAt = 0;
  private windowSeconds = 0;
  /** 跨窗口累计的已录制秒数（供 progress 展示，避免每窗 0→60s 回卷） */
  private totalSeconds = 0;
  private firstFileCreated = false;
  private consecutiveErrors = 0;
  private decryptConsecutiveErrors = 0;
  private idlePollCount = 0;

  constructor(opts: ChargeEngineOpts) {
    super();
    this.roomId = opts.roomId;
    this.cookie = opts.cookie;
    this.title = opts.title;
    this.getSavePath = opts.getSavePath;
    this.ffmpegPath = opts.ffmpegPath ?? "ffmpeg";
    this.debugLevel = opts.debugLevel ?? "none";
  }

  get videoFilePath(): string {
    return this.windowOutPath ?? "";
  }

  getArguments(): string[] {
    return [];
  }

  getExtraDataController(): null {
    return null;
  }

  createCommand(): null {
    return null;
  }

  run(): void {
    if (this.running) return;
    this.running = true;
    this.mainLoopTask = this.mainLoop().catch((e) => {
      this.debug(`error`, `充电录制异常终止: ${e instanceof Error ? e.message : String(e)}`);
      this.emit("DebugLog", {
        type: "error",
        text: `充电录制异常终止: ${e instanceof Error ? e.message : String(e)}`,
      });
      this.onEnd(e instanceof Error ? e.message : String(e));
    });
  }

  async stop(): Promise<void> {
    this.stopping = true;
    this.running = false;
    if (this.mainLoopTask) {
      await this.mainLoopTask.catch(() => undefined);
    }
    await this.flushWindow(true);
  }

  cut(): void {
    void this.flushWindow(false).catch((err) => {
      this.emit("DebugLog", {
        type: "error",
        text: `充电直播手动分段闭窗失败: ${err instanceof Error ? err.message : String(err)}`,
      });
      if (err instanceof DecryptFatalError) {
        this.onEnd(err.message);
      }
    });
  }

  private onEnd(reason: string): void {
    this.running = false;
    // 与通用下载器一致：以 RecordStop 语义通知上层（index.ts 的 onEnd 转发 stop）
    this.emit("ended", reason);
  }

  private debug(type: string, text: string): void {
    if (this.debugLevel !== "none") {
      this.emit("DebugLog", { type, text });
    }
  }

  private async mainLoop(): Promise<void> {
    // 1) WBI 签名取流（含 drm 元数据）
    const wbiKeys = await getWbiKeys({ cookie: this.cookie });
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
    const drmSystem: ChargeDrmKeySystem | undefined =
      picked.drm_key_systems.find((s) => s.license_url && s.certificate_url) ??
      picked.drm_key_systems[0];
    this.licenseUrl = (drmSystem?.license_url as string) ?? null;

    // 2) 证书
    if (drmSystem?.certificate_url) {
      const certUrl = drmSystem.certificate_url as string;
      this.certPem = await downloadBuffer(certUrl, this.streamHeaders());
    }

    // 3) 分片轮询
    // 断流容忍按持续时间判定：记录首次连续失败时间，容忍窗口内按指数退避重试，
    // 超过窗口才终止（替代旧的固定次数阈值 8×2.2s≈18s）
    let firstErrorAt: number | null = null;
    let retryDelayMs = POLL_INTERVAL_MS;
    while (this.running && !this.stopping) {
      let newSegments: number;
      try {
        newSegments = await this.pollOnce();
        this.consecutiveErrors = 0;
        firstErrorAt = null;
        retryDelayMs = POLL_INTERVAL_MS;
      } catch (e) {
        // 解密连续失败属不可恢复错误，不走断流容忍，立即终止
        if (e instanceof DecryptFatalError) throw e;
        if (firstErrorAt == null) firstErrorAt = Date.now();
        const downMs = Date.now() - firstErrorAt;
        this.consecutiveErrors += 1;
        this.debug(
          "error",
          `充电流轮询异常(断流 ${Math.round(downMs / 1000)}s/${STREAM_DOWN_TOLERANCE_MS / 1000}s): ${e instanceof Error ? e.message : String(e)}`,
        );
        if (downMs >= STREAM_DOWN_TOLERANCE_MS) {
          throw new Error(`充电流持续拉取失败超过 ${STREAM_DOWN_TOLERANCE_MS / 1000}s，终止录制`);
        }
        await sleep(Math.min(retryDelayMs, RETRY_MAX_INTERVAL_MS));
        retryDelayMs = nextRetryDelayMs(retryDelayMs);
        continue;
      }
      // 停滞看门狗：请求成功但无新分片（m3u8 恒 200 的空转场景）
      if (newSegments > 0) {
        this.idlePollCount = 0;
      } else {
        this.idlePollCount += 1;
        if (isStreamStalled(this.idlePollCount)) {
          throw new Error("直播流持续无新分片，疑似已下播，终止录制");
        }
      }
      await sleep(POLL_INTERVAL_MS);
    }
    await this.flushWindow(true);
  }

  private streamHeaders(): Record<string, string> {
    return {
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
      Referer: "https://live.bilibili.com/",
      ...(this.cookie ? { Cookie: this.cookie } : {}),
    };
  }

  /** 返回本轮新拉取到的分片数量（供停滞看门狗判定）。 */
  private async pollOnce(): Promise<number> {
    if (!this.m3u8Url) throw new Error("m3u8 未初始化");
    assertStreamUrlSafe(this.m3u8Url);
    const res = await fetch(this.m3u8Url, {
      headers: this.streamHeaders(),
      signal: AbortSignal.timeout(PLAYLIST_FETCH_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`m3u8 拉取 HTTP ${res.status}`);
    }
    const playlist = await res.text();
    const info = parseM3u8(playlist);

    // KID 变化 → 闭旧窗(旧密钥) → 取新密钥
    const kid =
      playlist.match(/KEYID=0x([0-9a-f]{32})/)?.[1] ??
      playlist.match(/bili:\/\/([0-9a-f]{32})/)?.[1] ??
      null;
    if (kid && kid !== this.currentKid) {
      if (this.windowEncPath && this.windowSeconds > 0) {
        await this.flushWindow(false);
      }
      await this.obtainKey(kid);
    }

    if (info.mapUri && info.mapUri !== this.initUriSeen) {
      this.initBuf = await downloadBuffer(
        new URL(info.mapUri, this.baseDir).href,
        this.streamHeaders(),
      );
      this.initUriSeen = info.mapUri;
    }

    let newSegments = 0;
    for (const seg of info.segments) {
      if (this.seenSegments.has(seg)) continue;
      this.seenSegments.add(seg);
      await this.appendToWindow(
        await downloadBuffer(new URL(seg, this.baseDir).href, this.streamHeaders()),
        info.targetDuration,
      );
      newSegments += 1;
    }

    this.emit("progress", { time: formatDuration(this.totalSeconds + this.windowSeconds) });
    return newSegments;
  }

  /**
   * 密钥协商（含独立重试）：KID 轮换瞬间 license 服务偶发失败会导致整轮分片循环
   * 被跳过、滑窗分片永久丢失，这里做短退避独立重试，不消耗外层轮询的错误预算；
   * 重试耗尽仍失败才抛给外层按既有错误处理。
   */
  private async obtainKey(kidHex: string): Promise<void> {
    let lastError: unknown = null;
    for (let attempt = 1; attempt <= KEY_RETRY_COUNT; attempt += 1) {
      try {
        await this.requestKey(kidHex);
        return;
      } catch (e) {
        lastError = e;
        this.debug(
          "error",
          `充电直播密钥获取失败(第${attempt}/${KEY_RETRY_COUNT}次): ${e instanceof Error ? e.message : String(e)}`,
        );
        if (attempt < KEY_RETRY_COUNT) {
          await sleep(KEY_RETRY_INTERVAL_MS * attempt);
        }
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  private async requestKey(kidHex: string): Promise<void> {
    if (!this.certPem) throw new Error("缺少 BiliDRM 证书，无法取密钥");
    const aesKeyHex = randomAesKeyHex();
    const spc = await genSPC(kidHex, aesKeyHex, this.certPem);
    if (spc.osStatus !== 0 || !spc.spc) {
      throw new Error(`BiliDRM GenSPC 失败 osStatus=${spc.osStatus}`);
    }
    if (!this.licenseUrl) throw new Error("缺少 license URL");
    assertStreamUrlSafe(this.licenseUrl);
    const res = await fetch(this.licenseUrl, {
      method: "POST",
      headers: {
        ...this.streamHeaders(),
        Origin: "https://live.bilibili.com",
        "Content-Type": "text/json",
      },
      body: JSON.stringify({ spc: spc.spc, stream_type: "live" }),
      signal: AbortSignal.timeout(LICENSE_FETCH_TIMEOUT_MS),
    });
    const lic = (await res.json().catch(() => null)) as {
      status?: number;
      ckc?: string;
      message?: string;
    } | null;
    if (!lic || lic.status !== 200 || !lic.ckc) {
      throw new Error(`license 响应异常: ${JSON.stringify(lic)?.slice(0, 150)}`);
    }
    const ckc = parseCKC(Buffer.from(lic.ckc, "base64"), aesKeyHex);
    if (!ckc.key) {
      throw new Error(`BiliDRM ParseCKC 未得到内容密钥 osStatus=${ckc.osStatus}`);
    }
    this.currentKid = kidHex;
    this.currentKeyHex = Buffer.from(ckc.key, "base64").toString("hex");
    this.debug("common", `充电直播密钥获取成功 KID=${kidHex.slice(0, 8)}…`);
  }

  private async appendToWindow(buf: Buffer, segDuration: number): Promise<void> {
    if (!this.windowEncPath) {
      const now = Date.now();
      this.windowEncPath = path.join(
        path.dirname(this.getSavePath({ startTime: now, title: this.title })),
        `charge-enc-${now}.m4s.tmp`,
      );
      this.windowOutPath = pickWindowOutputPath(
        this.getSavePath,
        (p) => fs.existsSync(p),
        now,
        this.title,
      );
      // 保存规则可能包含尚不存在的目录：临时文件与输出文件的父目录都先确保存在
      ensureFolderExist(this.windowEncPath);
      ensureFolderExist(this.windowOutPath);
      this.windowStartedAt = now;
      this.windowSeconds = 0;
      fs.writeFileSync(this.windowEncPath, this.initBuf ?? Buffer.alloc(0));
      this.firstFileCreated = true;
    }
    fs.appendFileSync(this.windowEncPath, buf);
    this.windowSeconds += segDuration;
    if (this.windowSeconds * 1000 >= WINDOW_MS) {
      await this.flushWindow(false);
    }
  }

  /**
   * 闭窗：用当前密钥解密已缓冲的加密分片为标准 mp4。
   * 密钥窗口与解密窗口严格对应（KID 轮换前已闭窗）。
   */
  private async flushWindow(_final: boolean): Promise<void> {
    const encPath = this.windowEncPath;
    const outPath = this.windowOutPath;
    const windowSeconds = this.windowSeconds;
    this.windowEncPath = null;
    this.windowOutPath = null;
    this.windowSeconds = 0;
    if (!encPath || !outPath) return;
    const size = fs.existsSync(encPath) ? fs.statSync(encPath).size : 0;
    if (size <= (this.initBuf?.length ?? 0)) {
      // 窗口内无新分片
      fs.rmSync(encPath, { force: true });
      return;
    }
    const keyHex = this.currentKeyHex;
    if (!keyHex) {
      fs.rmSync(encPath, { force: true });
      throw new Error("窗口闭包时缺少内容密钥");
    }
    if (this.firstFileCreated) {
      this.firstFileCreated = false;
      this.emit("videoFileCreated", { filename: outPath } satisfies VideoFileCreatedPayload);
    }
    const { code, stderr } = await runFfmpeg(
      this.ffmpegPath,
      ["-y", "-v", "error", "-decryption_key", keyHex, "-i", encPath, "-c", "copy", outPath],
      120_000,
    );
    fs.rmSync(encPath, { force: true });
    if (code !== 0) {
      // 解密失败（含 ffmpeg 缺失 code=-1）计入连续失败计数：达到阈值说明是
      // 不可恢复故障（ffmpeg 缺失/密钥不匹配），立即终止，避免无限空录
      this.decryptConsecutiveErrors += 1;
      this.emit("DebugLog", {
        type: "error",
        text: `充电直播解密失败(exit=${code})，连续第${this.decryptConsecutiveErrors}/${MAX_CONSECUTIVE_DECRYPT_ERRORS}次: ${stderr.slice(-300)}`,
      });
      if (this.decryptConsecutiveErrors >= MAX_CONSECUTIVE_DECRYPT_ERRORS) {
        throw new DecryptFatalError(
          `充电直播解密连续失败 ${this.decryptConsecutiveErrors} 次，终止录制(末次 exit=${code}: ${stderr.slice(-200)})`,
        );
      }
      return;
    }
    this.decryptConsecutiveErrors = 0;
    // 窗口分片已成功录制，计入总时长供 progress 累计展示
    this.totalSeconds += windowSeconds;
    this.emit("videoFileCompleted", { filename: outPath });
    this.debug("common", `充电直播分段完成: ${path.basename(outPath)}`);
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

function formatDuration(seconds: number): string {
  const s = Math.floor(seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
}
