import { describe, it, expect } from "vitest";
import crypto from "node:crypto";
import {
  genSPC,
  parseCKC,
  OSStatus,
  encodeTLLV,
  decodeTLLV,
  CKC_MAGIC_TAG,
  TllvError,
} from "../src/drm/bili-drm.js";

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}
function eqBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}
function pemWrap(header: string, der: Uint8Array): string {
  const lines =
    Buffer.from(der)
      .toString("base64")
      .match(/.{1,64}/g) ?? [];
  return `-----BEGIN ${header}-----\n${lines.join("\n")}\n-----END ${header}-----\n`;
}
const enc = new TextEncoder();
const rand = (n: number) => new Uint8Array(crypto.randomBytes(n));

// 与生产实现同构的本地助手（node:crypto），用于构造/解构协议样本
function aesEcbEncrypt(key: Uint8Array, data: Uint8Array): Buffer {
  const c = crypto.createCipheriv("aes-128-ecb", Buffer.from(key), null);
  c.setAutoPadding(false);
  return Buffer.concat([c.update(Buffer.from(data)), c.final()]);
}
function aesCbcEncryptNoPad(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Buffer {
  const c = crypto.createCipheriv("aes-128-cbc", Buffer.from(key), Buffer.from(iv));
  c.setAutoPadding(false);
  return Buffer.concat([c.update(Buffer.from(data)), c.final()]);
}
function aesCbcDecryptNoPad(key: Uint8Array, iv: Uint8Array, data: Uint8Array): Buffer {
  const d = crypto.createDecipheriv("aes-128-cbc", Buffer.from(key), Buffer.from(iv));
  d.setAutoPadding(false);
  return Buffer.concat([d.update(Buffer.from(data)), d.final()]);
}
function readU32BE(b: Uint8Array, offset: number): number {
  return Buffer.from(b.buffer, b.byteOffset, b.byteLength).readUInt32BE(offset);
}
function readU64BE(b: Uint8Array, offset: number): bigint {
  return Buffer.from(b.buffer, b.byteOffset, b.byteLength).readBigUInt64BE(offset);
}

describe("drm/tllv", () => {
  it("TLLV 编解码 + lenB<lenA + 截断抛错", () => {
    const t1 = encodeTLLV(CKC_MAGIC_TAG, rand(32));
    expect(t1.length).toBe(48);
    expect(readU64BE(t1, 0)).toBe(CKC_MAGIC_TAG);
    const dec = decodeTLLV(
      new Uint8Array(Buffer.concat([encodeTLLV(0x1122334455667788n, hexToBytes("aa")), t1])),
    );
    expect(dec.length).toBe(2);
    expect(dec[0].tag === 0x1122334455667788n && dec[0].lenA === 1).toBe(true);
    expect(dec[1].tag === CKC_MAGIC_TAG && eqBytes(dec[1].value, t1.slice(16))).toBe(true);
    const tLenB = decodeTLLV(encodeTLLV(5n, hexToBytes("01020304"), 2));
    expect(tLenB.length === 1 && tLenB[0].lenA === 4 && tLenB[0].lenB === 2).toBe(true);
    let threw = false;
    try {
      decodeTLLV(hexToBytes("00112233"));
    } catch (e) {
      threw = e instanceof TllvError;
    }
    expect(threw).toBe(true);
  });
});

describe("drm/genSPC", () => {
  const kid = "5a5b5c5d5e5f60616263646566676869"; // 前后 16 字节不同，便于区分 ECB 范围
  const aesKey = "0123456789abcdef";
  const aesKeyBytes = enc.encode(aesKey);
  const kidBytes = enc.encode(kid);

  it("端到端结构校验：SPC 240B / 魔数 / RSA 可解包 / SHA-1 / contentKeyCtx", async () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", {
      modulusLength: 1024,
      publicExponent: 0x10001,
    });
    const spkiDer = publicKey.export({ format: "der", type: "spki" }) as Buffer;
    const pkcs1Der = publicKey.export({ format: "der", type: "pkcs1" }) as Buffer;
    const pemSpki = enc.encode(pemWrap("PUBLIC KEY", spkiDer));

    const r1 = await genSPC(kid, aesKey, pemSpki);
    expect(r1.osStatus).toBe(OSStatus.NoErr);
    expect(r1.spc).not.toBeNull();
    const spc = Buffer.from(r1.spc as string, "base64");
    expect(spc.length).toBe(240);
    expect(eqBytes(spc.subarray(0, 8), enc.encode("bilibili"))).toBe(true);
    expect(spc.readUInt32BE(8) === 1 && spc.readUInt32BE(12) === 0).toBe(true);
    const now = BigInt(Math.floor(Date.now() / 1000));
    const ts = spc.readBigUInt64BE(16);
    expect(ts >= now - 10n && ts <= now + 10n).toBe(true);
    const nonce = spc.subarray(24, 40);
    const wrapped = spc.subarray(40, 168);
    // 独立交叉验证：RSA-OAEP(SHA-1) 私钥解包 == aesKey
    const aesBack = crypto.privateDecrypt(
      { key: privateKey, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha1" },
      wrapped,
    );
    expect(eqBytes(aesBack, aesKeyBytes)).toBe(true);
    expect(
      eqBytes(spc.subarray(168, 188), crypto.createHash("sha1").update(pemSpki).digest()),
    ).toBe(true);
    expect(spc.readUInt32BE(188)).toBe(48);
    const ctx48 = aesCbcDecryptNoPad(aesKeyBytes, nonce, spc.subarray(192, 240));
    expect(eqBytes(ctx48.subarray(0, 8), hexToBytes("1bf7f53f5d5d5a1f"))).toBe(true);
    expect(ctx48.readUInt32BE(8) === 32 && ctx48.readUInt32BE(12) === 32).toBe(true);
    expect(
      eqBytes(ctx48.subarray(16, 32), aesEcbEncrypt(aesKeyBytes, kidBytes.subarray(0, 16))),
    ).toBe(true);
    expect(eqBytes(ctx48.subarray(32, 48), kidBytes.subarray(16, 32))).toBe(true);

    // PKCS#1 路径 contentKeyCtx 明文与 SPKI 路径一致
    const r2 = await genSPC(kid, aesKey, enc.encode(pemWrap("RSA PUBLIC KEY", pkcs1Der)));
    expect(r2.osStatus).toBe(OSStatus.NoErr);
    const spc2 = Buffer.from(r2.spc as string, "base64");
    const ctx2 = aesCbcDecryptNoPad(aesKeyBytes, spc2.subarray(24, 40), spc2.subarray(192, 240));
    expect(eqBytes(ctx2, ctx48)).toBe(true);

    // ArrayBuffer 形态 cer
    const rSame = await genSPC(kid, aesKey, pemSpki.buffer.slice(0) as ArrayBuffer);
    expect(rSame.osStatus).toBe(OSStatus.NoErr);
  });

  it("参数校验与官方一致（TypeError/RangeError）", async () => {
    await expect(genSPC("short", "0123456789abcdef", new Uint8Array(8))).rejects.toThrow(
      "[BiliDRMSDK] kid type error or kid.length != 32",
    );
    await expect(
      genSPC("5a5b5c5d5e5f60616263646566676869", "short", new Uint8Array(8)),
    ).rejects.toThrow("[BiliDRMSDK] aesKey type error or aesKey.length != 16");
    await expect(
      genSPC("5a5b5c5d5e5f60616263646566676869", "0123456789abcdef", new Uint8Array(10241)),
    ).rejects.toThrow("[BiliDRMSDK] cer length > 1024 * 10");
  });

  it("证书解析失败 → ServerOpenSSLErr（不抛异常）", async () => {
    const r = await genSPC(
      "5a5b5c5d5e5f60616263646566676869",
      "0123456789abcdef",
      enc.encode("not a certificate"),
    );
    expect(r.osStatus).toBe(OSStatus.ServerOpenSSLErr);
    expect(r.spc).toBeNull();
  });
});

describe("drm/parseCKC", () => {
  const aesKey = "0123456789abcdef";
  const aesKeyBytes = enc.encode(aesKey);

  function buildCkc(
    stream: Uint8Array,
    headerIv: Uint8Array,
    payloadLenOverride?: number,
  ): Uint8Array {
    const payload = aesCbcEncryptNoPad(aesKeyBytes, headerIv, stream);
    const head = new Uint8Array(36);
    // 头：version=1、字段=1、容器 tag、IV、payloadLen（与官方 36B 布局一致）
    const dv = new DataView(head.buffer);
    dv.setUint32(0, 1);
    dv.setUint32(4, 1);
    head.set(hexToBytes("1122334455667788"), 8);
    head.set(headerIv, 16);
    dv.setUint32(32, payloadLenOverride ?? payload.length);
    return new Uint8Array(Buffer.concat([Buffer.from(head), payload]));
  }

  it("正常流：iv/key 与构造一致", () => {
    const contentIv = rand(16);
    const contentKey = rand(16);
    const encContentKey = aesEcbEncrypt(aesKeyBytes, contentKey);
    const magicValue = new Uint8Array(Buffer.concat([Buffer.from(contentIv), encContentKey]));
    const stream1 = new Uint8Array(
      Buffer.concat([
        Buffer.from(encodeTLLV(0x0001020304050607n, rand(16))),
        Buffer.from(encodeTLLV(CKC_MAGIC_TAG, magicValue)),
      ]),
    );
    const p1 = parseCKC(buildCkc(stream1, rand(16)), aesKey);
    expect(p1.osStatus).toBe(OSStatus.NoErr);
    expect(p1.iv).toBe(Buffer.from(contentIv).toString("base64"));
    expect(p1.key).toBe(Buffer.from(contentKey).toString("base64"));
  });

  it("容错路径：version≠1 / magic 缺失 / 重复 / 畸形", () => {
    const contentIv = rand(16);
    const contentKey = rand(16);
    const magicValue = new Uint8Array(
      Buffer.concat([Buffer.from(contentIv), aesEcbEncrypt(aesKeyBytes, contentKey)]),
    );
    const good = buildCkc(encodeTLLV(CKC_MAGIC_TAG, magicValue), rand(16));
    // version ≠ 1
    const badVersion = good.slice();
    new DataView(badVersion.buffer).setUint32(0, 2);
    expect(parseCKC(badVersion, aesKey).osStatus).toBe(OSStatus.ServerPlaybackContextVersionErr);
    // magic 缺失
    const noMagic = buildCkc(encodeTLLV(0x0102030405060708n, rand(16)), rand(16));
    expect(parseCKC(noMagic, aesKey).osStatus).toBe(OSStatus.ServerMissingRequiredTag);
    // 重复 magic
    const dup = buildCkc(
      new Uint8Array(
        Buffer.concat([
          Buffer.from(encodeTLLV(CKC_MAGIC_TAG, magicValue)),
          Buffer.from(encodeTLLV(CKC_MAGIC_TAG, magicValue)),
        ]),
      ),
      rand(16),
    );
    expect(parseCKC(dup, aesKey).osStatus).toBe(OSStatus.ServerDupTagErr);
    // 长度断言失败
    const badLen = good.slice(0, good.length - 1);
    expect(parseCKC(badLen, aesKey).osStatus).toBe(OSStatus.ServerParserErr);
    // aesKey 错误 → magic 解不出来 → MissingRequiredTag（协议无完整性校验）
    expect(parseCKC(good, "fedcba9876543210").osStatus).toBe(OSStatus.ServerMissingRequiredTag);
  });
});
