/**
 * BiliDRM 密钥协商共享模块：GenSPC → license 请求 → ParseCKC。
 *
 * 录制引擎(charge-engine.ts)与观看代理(charge-playback.ts)共用。
 * 协议实现见 ./drm/bili-drm.ts，此处只负责请求编排（超时/独立重试/错误语义）。
 */
import { assertStreamUrlSafe } from "./safe-url.js";
import { genSPC, parseCKC } from "./drm/bili-drm.js";

/** license 密钥协商请求超时（服务端往返较慢） */
export const LICENSE_FETCH_TIMEOUT_MS = 15_000;
/** 密钥协商瞬时失败独立重试次数（KID 轮换时边界分片不可复得，值得多试） */
export const KEY_RETRY_COUNT = 3;
const KEY_RETRY_INTERVAL_MS = 1_000;

export interface FetchContentKeyOpts {
  /** 内容 KID(32 位 hex，不含 0x 前缀) */
  kid: string;
  /** 会话包装密钥(16 字符 hex，随机生成，用于 SPC/CKC 加密封装) */
  aesKeyHex: string;
  licenseUrl: string;
  certificatePem: Buffer;
  cookie?: string;
  /** 额外请求头(UA/Referer 等)，由调用方按所在平台习惯传入 */
  headers?: Record<string, string>;
  /** 重试回调(供调用方输出日志，不参与协议) */
  onRetry?: (attempt: number, error: unknown) => void | Promise<void>;
  /** 重试退避基数(测试可注入 0 避免真实等待) */
  retryIntervalMs?: number;
}

/**
 * 完成 BiliDRM 密钥协商，返回内容密钥 hex。
 *
 * 含 KEY_RETRY_COUNT 次独立短退避重试：KID 轮换瞬间 license 服务偶发失败会导致
 * 该边界分片不可复得，值得多试；重试不消耗调用方外层轮询的错误预算，
 * 重试耗尽仍失败才把末次错误抛给调用方按既有错误处理。
 */
export async function fetchContentKey(opts: FetchContentKeyOpts): Promise<string> {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= KEY_RETRY_COUNT; attempt += 1) {
    try {
      return await requestKeyOnce(opts);
    } catch (e) {
      lastError = e;
      await opts.onRetry?.(attempt, e);
      if (attempt < KEY_RETRY_COUNT) {
        await sleep((opts.retryIntervalMs ?? KEY_RETRY_INTERVAL_MS) * attempt);
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

/** 单次协商：GenSPC → license POST → ParseCKC */
async function requestKeyOnce(opts: FetchContentKeyOpts): Promise<string> {
  const spc = await genSPC(opts.kid, opts.aesKeyHex, opts.certificatePem);
  if (spc.osStatus !== 0 || !spc.spc) {
    throw new Error(`BiliDRM GenSPC 失败 osStatus=${spc.osStatus}`);
  }
  assertStreamUrlSafe(opts.licenseUrl);
  const res = await fetch(opts.licenseUrl, {
    method: "POST",
    headers: {
      ...opts.headers,
      Origin: "https://live.bilibili.com",
      "Content-Type": "text/json",
      ...(opts.cookie ? { Cookie: opts.cookie } : {}),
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
  const ckc = parseCKC(Buffer.from(lic.ckc, "base64"), opts.aesKeyHex);
  if (!ckc.key) {
    throw new Error(`BiliDRM ParseCKC 未得到内容密钥 osStatus=${ckc.osStatus}`);
  }
  return Buffer.from(ckc.key, "base64").toString("hex");
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
