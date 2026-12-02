/**
 * TLLV（Tag-Length-Length-Value）容器编解码，零依赖。
 *
 * 单元布局（全大端，共 16 + lenA 字节）：
 * ```
 * +0    8   tag   (u64, 大端)
 * +8    4   lenA  (u32, 大端)  value 实际长度 = 解析时的跳过量
 * +12   4   lenB  (u32, 大端)  声明取用量（通常 == lenA；lenB<lenA 差值丢弃）
 * +16   lenA 字节  value
 * ```
 *
 * tag 值表（BiliDRM 协议）：
 *  - 0x58B38165AF0E3D5A：CKC 载荷中的必需且唯一 magic tag，
 *    value = [16B 内容 IV][16B 经 AES-128-ECB(aesKey) 加密的内容密钥]；
 *  - 0x1BF7F53F5D5D5A1F：SPC contentKeyCtx 的定长头魔数（写入侧，非本流）；
 *  - 其余任意 tag 一律跳过、顺序无关。
 */

import { Buffer } from "node:buffer";

/** CKC 载荷中内容 TLLV 的 magic tag（i64 立即数 6391594569897491802 = 0x58B38165AF0E3D5A）。 */
export const CKC_MAGIC_TAG: bigint = BigInt("6391594569897491802");

/** TLLV 头部固定长度：8B tag + 4B lenA + 4B lenB。 */
export const TLLV_HEADER_SIZE = 16;

/** 单个 TLLV 条目。 */
export interface TllvEntry {
  /** 8 字节 tag（无符号 64 位，大端解释）。 */
  tag: bigint;
  /** value 实际长度（解析时的跳过量）。 */
  lenA: number;
  /** 声明取用的内容长度（通常等于 lenA）。 */
  lenB: number;
  /** value 内容（lenA 字节的拷贝）。 */
  value: Uint8Array;
}

/** TLLV 解码错误（头/值被截断等）。 */
export class TllvError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TllvError";
  }
}

const U64_MAX: bigint = (1n << 64n) - 1n;

/**
 * 编码单个 TLLV 单元。
 *
 * @param tag   8 字节 tag（bigint 或安全整数范围内的 number）。
 * @param value value 内容。
 * @param lenB  第二长度字段，默认 `value.length`；约定 `0 ≤ lenB ≤ value.length`
 *              （lenB < lenA 表示「声明空间大于使用空间」，与官方双长度语义一致）。
 * @returns 编码字节（16 + value.length）。
 */
export function encodeTLLV(
  tag: bigint | number,
  value: Uint8Array,
  lenB: number = value.length,
): Uint8Array {
  const tagValue = typeof tag === "number" ? BigInt(tag) : tag;
  if (tagValue < 0n || tagValue > U64_MAX) {
    throw new RangeError("TLLV tag out of unsigned 64-bit range");
  }
  if (!Number.isSafeInteger(lenB) || lenB < 0 || lenB > value.length) {
    throw new RangeError("lenB must be a safe integer in [0, value.length]");
  }
  const out = Buffer.alloc(TLLV_HEADER_SIZE + value.length);
  out.writeBigUInt64BE(tagValue, 0);
  out.writeUInt32BE(value.length, 8);
  out.writeUInt32BE(lenB, 12);
  out.set(value, TLLV_HEADER_SIZE);
  return out;
}

/**
 * 严格解码 TLLV 流，返回按流顺序的全部条目。
 *
 * 与 `parseCKC` 内部「与官方宽松语义对齐」的解析循环不同：本函数是严格的
 * 通用编解码，头/值越界直接抛 {@link TllvError}。
 */
export function decodeTLLV(data: Uint8Array): TllvEntry[] {
  const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const entries: TllvEntry[] = [];
  let offset = 0;
  while (offset < buf.length) {
    if (offset + TLLV_HEADER_SIZE > buf.length) {
      throw new TllvError(`truncated TLLV header at offset ${offset}`);
    }
    const tag = buf.readBigUInt64BE(offset);
    const lenA = buf.readUInt32BE(offset + 8);
    const lenB = buf.readUInt32BE(offset + 12);
    const valueStart = offset + TLLV_HEADER_SIZE;
    if (valueStart + lenA > buf.length) {
      throw new TllvError(`truncated TLLV value at offset ${offset} (lenA=${lenA})`);
    }
    entries.push({
      tag,
      lenA,
      lenB,
      value: Buffer.from(buf.subarray(valueStart, valueStart + lenA)),
    });
    offset = valueStart + lenA;
  }
  return entries;
}
