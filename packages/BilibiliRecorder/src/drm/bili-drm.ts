/**
 * B站直播 BiliDRM 密钥协商协议的 TypeScript 实现（加密原语基于 node:crypto）。
 *
 * 与官方 web 播放器 SDK 的 `biliDRMGenSPC` / `biliDRMParseCKC` 行为对齐：
 * AES-ECB / 无填充 CBC / RSA-OAEP(SHA-1) / SHA-1 / CSPRNG 全部使用 Node 原生
 * crypto(OpenSSL)；本文件只负责协议结构（SPC/CKC 组装、TLLV 解析、错误码语义）。
 *
 * ── 协议摘要 ──
 *
 * SPC（ServerPlaybackContext，恒 240 字节 = 192B 头 + 48B 尾，多字节字段全大端）：
 * ```
 * [0..8)     ASCII "bilibili"
 * [8..12)    BE32 version = 1
 * [12..16)   BE32 0（保留，恒写 0）
 * [16..24)   BE64 Unix 秒
 * [24..40)   16B nonce（同时是尾段的 CBC IV；本实现用 CSPRNG 生成，
 *            官方 SDK 使用可预测的 PRNG 序列，此处有意加固）
 * [40..168)  128B 证书 RSA 公钥（RSA-1024）对 16B aesKey 的公钥包裹
 *            （RSA-OAEP，摘要 SHA-1）
 * [168..188) 20B SHA-1(cer 原始字节)
 * [188..192) BE32 48（载荷长）
 * [192..240) AES-128-CBC(key=aesKey, iv=nonce) 无填充加密的 contentKeyCtx(48B)：
 *            [0..8)   魔数 1B F7 F5 3F 5D 5D 5A 1F
 *            [8..16)  BE32 32、BE32 32
 *            [16..32) AES-128-ECB(aesKey, kid[0..16))（单块）
 *            [32..48) kid[16..32) 明文
 * ```
 * 两次加密都直接使用原始 16 字节 aesKey —— 全流程无 KDF、无 HMAC/签名/MAC。
 *
 * CKC（ContentKeyContext，36B 头 + payload，多字节字段全大端）：
 * ```
 * [0..4)     BE32 version = 1（≠1 → -42580）
 * [4..8)     BE32 字段（协议不校验，接受任意值）
 * [8..16)    8B 容器 tag（协议不校验，此处同样忽略）
 * [16..32)   16B IV
 * [32..36)   BE32 payloadLen；强制 36 + payloadLen === ckcLen（否则 -42581）；
 *            payloadLen = 0 → -42585；payloadLen 非 16 倍数不报错 —— CBC 按
 *            OpenSSL AES_cbc_encrypt 流式尾部语义处理
 * payload    = AES-128-CBC(key=aesKey, iv=头 IV) 无填充解密 → TLLV 流
 * ```
 * TLLV 流单元 = [8B tag][4B lenA][4B lenB][value(lenA)]；magic tag 0x58B38165AF0E3D5A
 * 必须恰好出现一次（缺失 -42583 / 重复 -42591），其 value = [16B 输出 IV]
 * [16B 密钥]，后者经 AES-128-ECB(aesKey) 单块解密得到输出内容密钥。
 * CKC 全程无完整性校验：aesKey 错误表现为 magic 匹配失败（-42583），不报「密钥错」。
 *
 * 参数校验的异常类型与消息与官方 SDK 逐字一致（兼容性考虑）。
 *
 * 与官方 SDK 的 API 差异：genSPC 为异步（保持既有调用方兼容；官方为同步）；
 * parseCKC 保持同步（CKC 链路只涉及 AES）。
 *
 * @example
 * ```ts
 * import { genSPC, parseCKC, OSStatus } from './bili-drm';
 * const { osStatus, spc } = await genSPC(kid32, aesKey16, cerPemBytes);
 * if (osStatus === OSStatus.NoErr) {
 *   await uploadSpc(spc as string);
 * }
 * const { osStatus: st, iv, key } = parseCKC(ckcBytes, aesKey16);
 * if (st === OSStatus.NoErr) {
 *   decryptStream(iv as string, key as string);
 * }
 * ```
 */

import crypto from "node:crypto";
import { OSStatus } from "./osstatus.js";
import type { OSStatusCode } from "./osstatus.js";
import { CKC_MAGIC_TAG, TLLV_HEADER_SIZE } from "./tllv.js";

export { OSStatus, osStatusName } from "./osstatus.js";
export type { OSStatusCode } from "./osstatus.js";
export { encodeTLLV, decodeTLLV, CKC_MAGIC_TAG, TLLV_HEADER_SIZE, TllvError } from "./tllv.js";
export type { TllvEntry } from "./tllv.js";

// ── 协议常量 ──

/** SPC 头魔数 "bilibili"。 */
const SPC_MAGIC = Buffer.from([0x62, 0x69, 0x6c, 0x69, 0x62, 0x69, 0x6c, 0x69]);

/** contentKeyCtx 载荷魔数。 */
const CONTENT_KEY_CTX_MAGIC = Buffer.from([0x1b, 0xf7, 0xf5, 0x3f, 0x5d, 0x5d, 0x5a, 0x1f]);

/** kid 长度（SDK 强制 32 字符；协议按 32 字节取用）。 */
const KID_SIZE = 32;

/** aesKey 长度（SDK 强制 16 字符；原始字节直接作 AES-128 密钥，无 KDF）。 */
const AES_KEY_SIZE = 16;

/** nonce/IV 长度。 */
const NONCE_SIZE = 16;

/** RSA 包裹输出的硬校验长度（= RSA-1024 密文）。 */
const RSA_CIPHER_SIZE = 128;

/** 证书字节数上限（SDK 超限抛 RangeError）。 */
const MAX_CER_SIZE = 10240;

/** SPC 版本字段。 */
const SPC_VERSION = 1;

/** contentKeyCtx 载荷大小（SPC[188..192) 的 BE32 值）。 */
const CONTENT_KEY_CTX_SIZE = 48;

/** SPC 头大小（魔数到载荷长度字段为止）。 */
const SPC_HEADER_SIZE = 192;

/** SPC 总大小 = 192B 头 + 48B 加密尾段。 */
const SPC_TOTAL_SIZE = SPC_HEADER_SIZE + CONTENT_KEY_CTX_SIZE;

/** CKC 容器头大小。 */
const CKC_HEADER_SIZE = 36;

/** genSPC 结果。 */
export interface GenSPCResult {
  /** 0 = 成功；失败值见 {@link OSStatus}（可用 osStatusName 查名称）。 */
  osStatus: OSStatusCode;
  /** 240 字节 SPC 的 base64；失败为 null（与官方 SDK 一致）。 */
  spc: string | null;
}

/** parseCKC 结果。 */
export interface ParseCKCResult {
  /** 0 = 成功；失败值见 {@link OSStatus}。 */
  osStatus: OSStatusCode;
  /** 输出 IV（16 字节）的 base64；失败为 null。 */
  iv: string | null;
  /** 输出内容密钥（16 字节）的 base64；失败为 null。 */
  key: string | null;
}

/** cer/ckc 入参的兼容形态（ArrayBuffer | Uint8Array）。 */
export type BytesLike = ArrayBuffer | Uint8Array;

/** 入参归一为 Buffer（SDK 对二进制入参用 new Uint8Array(c) 归一）。 */
function asBuffer(value: BytesLike, name: string): Buffer {
  if (value instanceof Uint8Array) {
    return Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }
  if (value instanceof ArrayBuffer) {
    return Buffer.from(value);
  }
  throw new TypeError(`[BiliDRMSDK] ${name} must be a Uint8Array or ArrayBuffer`);
}

/** 复现 SDK 的校验：非字符串或长度不符抛 TypeError（消息与官方逐字一致）。 */
function assertString(value: unknown, length: number, message: string): void {
  if (typeof value !== "string" || value.length !== length) {
    throw new TypeError(message);
  }
}

/** AES-128-ECB 加密（无填充；输入须为 16 的倍数）。 */
function aesEcbEncrypt(key: Buffer, data: Buffer): Buffer {
  const decipher = crypto.createCipheriv("aes-128-ecb", key, null);
  decipher.setAutoPadding(false);
  return Buffer.concat([decipher.update(data), decipher.final()]);
}

/** AES-128-ECB 解密单块（16B）。 */
function aesEcbDecryptBlock(key: Buffer, block: Buffer): Buffer {
  const decipher = crypto.createDecipheriv("aes-128-ecb", key, null);
  decipher.setAutoPadding(false);
  return Buffer.concat([decipher.update(block), decipher.final()]);
}

/**
 * AES-128-CBC 加密（无 PKCS#7 填充；等价 OpenSSL AES_cbc_encrypt 加密方向）。
 * 长度非 16 倍数时按流式尾部语义处理：尾块明文逐字节 ⊕ 前序密文块作为输出尾部。
 */
function aesCbcEncryptNoPad(key: Buffer, iv: Buffer, data: Buffer): Buffer {
  const fullLength = data.length - (data.length % 16);
  const cipher = crypto.createCipheriv("aes-128-cbc", key, iv);
  cipher.setAutoPadding(false);
  const out = Buffer.concat([cipher.update(data.subarray(0, fullLength)), cipher.final()]);
  const rem = data.length - fullLength;
  if (rem === 0) return out;
  const prev = fullLength >= 16 ? data.subarray(fullLength - 16, fullLength) : iv;
  const tail = Buffer.alloc(rem);
  for (let i = 0; i < rem; i++) tail[i] = data[fullLength + i] ^ prev[i];
  return Buffer.concat([out, tail]);
}

/**
 * AES-128-CBC 解密（无 PKCS#7 填充；等价 OpenSSL AES_cbc_encrypt 解密方向）。
 * 长度非 16 倍数时按流式尾部语义处理：尾块密文逐字节 ⊕ 前序密文块作为输出尾部。
 */
function aesCbcDecryptNoPad(key: Buffer, iv: Buffer, data: Buffer): Buffer {
  const fullLength = data.length - (data.length % 16);
  const decipher = crypto.createDecipheriv("aes-128-cbc", key, iv);
  decipher.setAutoPadding(false);
  const out = Buffer.concat([decipher.update(data.subarray(0, fullLength)), decipher.final()]);
  const rem = data.length - fullLength;
  if (rem === 0) return out;
  const prev = fullLength >= 16 ? data.subarray(fullLength - 16, fullLength) : iv;
  const tail = Buffer.alloc(rem);
  for (let i = 0; i < rem; i++) tail[i] = data[fullLength + i] ^ prev[i];
  return Buffer.concat([out, tail]);
}

/**
 * 从证书 PEM 字节提取 RSA 公钥。
 * 支持 SPKI（`BEGIN PUBLIC KEY`）与 PKCS#1（`BEGIN RSA PUBLIC KEY`）两种封装，
 * 以及无封装的裸 DER；解析失败返回 null（→ -42588）。
 */
function extractPublicKey(cer: Buffer): crypto.KeyObject | null {
  const text = cer.toString("latin1");
  const match =
    /-----BEGIN (?:RSA )?PUBLIC KEY-----([A-Za-z0-9+/=\r\n]+)-----END (?:RSA )?PUBLIC KEY-----/.exec(
      text,
    );
  const candidates: Buffer[] = [];
  if (match) {
    candidates.push(Buffer.from(match[1].replace(/\s+/g, ""), "base64"));
  } else {
    candidates.push(cer);
  }
  for (const type of ["spki", "pkcs1"] as const) {
    try {
      return crypto.createPublicKey({ key: candidates[0], format: "der", type });
    } catch {
      // 类型不匹配则尝试下一种封装
    }
  }
  return null;
}

/**
 * 生成 SPC（对应官方 SDK 的 `biliDRMGenSPC`）。
 *
 * @param kid    32 字符密钥标识（UTF-8 原样字节进入 contentKeyCtx，经 AES-128-ECB 加密）。
 * @param aesKey 16 字符 AES 密钥（原始字节直接用作 AES-128 密钥与 RSA 包裹输入，无 KDF）。
 * @param cer    服务端证书 PEM 原始字节：`-----BEGIN PUBLIC KEY-----`（SPKI）或
 *               `-----BEGIN RSA PUBLIC KEY-----`（PKCS#1），≤ 10240 字节。
 * @returns `{ osStatus, spc }`；`spc` 为 240 字节结果的 base64（失败为 null）。
 * @throws TypeError kid/aesKey 不是 32/16 字符字符串；RangeError cer > 10240 字节
 *         （异常类型与消息与官方 SDK 一致）。
 */
export async function genSPC(kid: string, aesKey: string, cer: BytesLike): Promise<GenSPCResult> {
  assertString(kid, KID_SIZE, "[BiliDRMSDK] kid type error or kid.length != 32");
  assertString(aesKey, AES_KEY_SIZE, "[BiliDRMSDK] aesKey type error or aesKey.length != 16");
  const cerBytes = asBuffer(cer, "cer");
  if (cerBytes.length > MAX_CER_SIZE) {
    throw new RangeError("[BiliDRMSDK] cer length > 1024 * 10");
  }

  // 字符串以 UTF-8 原样字节参与协议，恰取前 32/16 字节。
  const aesKeyBytes = Buffer.from(aesKey, "utf8").subarray(0, AES_KEY_SIZE);
  const kidBytes = Buffer.from(kid, "utf8").subarray(0, KID_SIZE);

  // 1) SPC[40..168)：证书 RSA 公钥包裹 aesKey（任何失败 → -42588）。
  const wrapped = wrapAesKeyWithCert(cerBytes, aesKeyBytes);
  if (wrapped === null) {
    return { osStatus: OSStatus.ServerOpenSSLErr, spc: null };
  }

  // 2) nonce（SPC[24..40)，同时是 contentKeyCtx 的 CBC IV）。
  // 官方 SDK 使用可预测的 PRNG 序列；nonce 以明文随 SPC 传输、服务端仅按值解密
  // 尾段，此处有意加固为 CSPRNG（协议接受任意 nonce 值）。
  const nonce = crypto.randomBytes(NONCE_SIZE);

  // 3) contentKeyCtx 明文（48B）：仅 kid 前 16B 单块 ECB 加密，kid[16:32) 明文。
  const ctx = Buffer.alloc(CONTENT_KEY_CTX_SIZE);
  CONTENT_KEY_CTX_MAGIC.copy(ctx, 0);
  ctx.writeUInt32BE(32, 8);
  ctx.writeUInt32BE(32, 12);
  aesEcbEncrypt(aesKeyBytes, kidBytes.subarray(0, 16)).copy(ctx, 16);
  kidBytes.subarray(16, 32).copy(ctx, 32);

  // 4) contentKeyCtx → AES-128-CBC(key=aesKey, iv=nonce) 无填充加密 → spcData(48B)。
  const spcData = aesCbcEncryptNoPad(aesKeyBytes, nonce, ctx);

  // 5) SHA-1(cer 原始字节) → SPC[168..188)。
  const cerDigest = crypto.createHash("sha1").update(cerBytes).digest();

  // 6) 组装 240B SPC（头 192B 全明文 + 尾 48B 密文）。
  const spc = Buffer.alloc(SPC_TOTAL_SIZE);
  SPC_MAGIC.copy(spc, 0);
  spc.writeUInt32BE(SPC_VERSION, 8);
  spc.writeUInt32BE(0, 12);
  spc.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000)), 16);
  nonce.copy(spc, 24);
  wrapped.copy(spc, 40);
  cerDigest.copy(spc, 168);
  spc.writeUInt32BE(CONTENT_KEY_CTX_SIZE, 188);
  spcData.copy(spc, SPC_HEADER_SIZE);
  return { osStatus: OSStatus.NoErr, spc: spc.toString("base64") };
}

/**
 * 解析证书并以其 RSA 公钥包裹（加密）16B aesKey。
 *
 * 协议的 padding 语义为 RSA-OAEP（摘要 SHA-1）；输出必须恰为 128 字节
 * （RSA-1024），否则返回 null（→ -42588）。
 */
function wrapAesKeyWithCert(cerBytes: Buffer, aesKeyBytes: Buffer): Buffer | null {
  try {
    const publicKey = extractPublicKey(cerBytes);
    if (publicKey === null) {
      return null;
    }
    const ciphertext = crypto.publicEncrypt(
      {
        key: publicKey,
        padding: crypto.constants.RSA_PKCS1_OAEP_PADDING,
        oaepHash: "sha1",
      },
      aesKeyBytes,
    );
    return ciphertext.length === RSA_CIPHER_SIZE ? ciphertext : null;
  } catch {
    // 证书/密钥格式错误、消息超长等加密阶段失败 → ServerOpenSSLErr。
    return null;
  }
}

/**
 * 解析 CKC（对应官方 SDK 的 `biliDRMParseCKC`）。
 *
 * @param ckc    license 服务器下发的 CKC 原始二进制（36B 头 + payload；
 *               若接口给的是 base64 文本请先解码再传入）。
 * @param aesKey 16 字符 AES 密钥（与 genSPC 提交的同一个字符串）。
 * @returns `{ osStatus, iv, key }`；`iv`/`key` 为 16 字节结果的 base64（失败为 null）。
 * @throws TypeError aesKey 不是 16 字符字符串。
 * @remarks 同步实现：CKC 链路只涉及 AES，不涉及 RSA/哈希。
 */
export function parseCKC(ckc: BytesLike, aesKey: string): ParseCKCResult {
  assertString(aesKey, AES_KEY_SIZE, "[BiliDRMSDK] aesKey type error or aesKey.length != 16");
  const ckcBytes = asBuffer(ckc, "ckc");
  const fail = (osStatus: OSStatusCode): ParseCKCResult => ({ osStatus, iv: null, key: null });

  const aesKeyBytes = Buffer.from(aesKey, "utf8").subarray(0, AES_KEY_SIZE);
  const totalLength = ckcBytes.length;

  // ── 36B 容器头（全大端），检查顺序与官方解析顺序一致 ──
  // 注：只有 [0:4] 做 ==1 校验；[4:8] 与 [8:16) 读入后协议不校验，接受任意值。
  if (totalLength < 4) {
    return fail(OSStatus.ServerParamErr); // 首读越界
  }
  if (ckcBytes.readUInt32BE(0) !== 1) {
    return fail(OSStatus.ServerPlaybackContextVersionErr);
  }
  if (totalLength < 8) {
    return fail(OSStatus.ServerParamErr); // [4:8] 读取越界
  }
  if (totalLength < 16) {
    return fail(OSStatus.ServerParamErr); // [8:16] 读取越界
  }
  if (totalLength < 32) {
    return fail(OSStatus.ServerParamErr); // [16:32] 读取越界
  }
  const headerIv = ckcBytes.subarray(16, 32);
  if (totalLength < CKC_HEADER_SIZE) {
    return fail(OSStatus.ServerParamErr); // [32:36] 读取越界
  }
  const payloadLength = ckcBytes.readUInt32BE(32);
  // 长度约束：36 + payloadLen === ckcLen（协议断言）。
  if (CKC_HEADER_SIZE + payloadLength !== totalLength) {
    return fail(OSStatus.ServerParserErr);
  }
  if (payloadLength === 0) {
    // 协议拒绝空载荷 → -42585。
    return fail(OSStatus.ServerParamErr);
  }

  // payload = AES-128-CBC(key=aesKey, iv=头 IV) 无填充解密。payloadLen 非 16 倍数
  // 时按流式尾部语义解出（协议接受）。
  const payload = ckcBytes.subarray(CKC_HEADER_SIZE, CKC_HEADER_SIZE + payloadLength);
  const plain = aesCbcDecryptNoPad(aesKeyBytes, headerIv, payload);

  // ── TLLV 流扫描（与官方解析循环语义对齐）──
  // 官方实现中条目表容量溢出（大量 lenA<16 的小单元）是堆越界写（未定义行为），
  // 本实现只跟踪 magic 命中，不建条目表，天然安全。
  let offset = 0;
  let found = false;
  let value = Buffer.alloc(32); // magic TLLV value 的 [0..32)，缺失字节保持 0
  while (offset < plain.length) {
    if (offset + TLLV_HEADER_SIZE > plain.length) {
      // 16B 头越界 → -42585
      return fail(OSStatus.ServerParamErr);
    }
    const tag = plain.readBigUInt64BE(offset);
    const lenA = plain.readUInt32BE(offset + 8);
    const lenB = plain.readUInt32BE(offset + 12);
    if (tag === CKC_MAGIC_TAG) {
      if (found) {
        return fail(OSStatus.ServerDupTagErr);
      }
      if (lenB === 0) {
        return fail(OSStatus.ServerParamErr); // 协议拒绝 srcLen==0
      }
      found = true;
      // 拷贝 value[0..min(lenB, 可用))，其余保持 0：lenB < 32 的字节补零；
      // 超过可用字节的读取按可用部分截断（协议该分支为未定义行为，此处取保守实现）。
      const valueStart = offset + TLLV_HEADER_SIZE;
      const available = Math.max(0, Math.min(lenB, plain.length - valueStart));
      value = Buffer.alloc(32);
      plain.subarray(valueStart, valueStart + Math.min(32, available)).copy(value);
    }
    if (lenA === 0) {
      // 官方实现对该畸形流原地不动、继续重解析（任意跳转/死循环，未定义行为）；
      // 这里视为畸形流返回参数错误。
      return fail(OSStatus.ServerParamErr);
    }
    offset += TLLV_HEADER_SIZE + lenA;
  }
  if (!found) {
    return fail(OSStatus.ServerMissingRequiredTag);
  }

  // value[0:16) = 输出 IV；value[16:32) = AES-128-ECB(aesKey) 单块解密 → 输出内容密钥。
  const iv = value.subarray(0, 16);
  const encryptedKey = value.subarray(16, 32);
  const key = aesEcbDecryptBlock(aesKeyBytes, encryptedKey);
  return { osStatus: OSStatus.NoErr, iv: iv.toString("base64"), key: key.toString("base64") };
}
