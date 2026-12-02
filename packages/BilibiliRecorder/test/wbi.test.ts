import { describe, it, expect } from "vitest";
import { extractWbiKey, getMixinKey, signWbi } from "../src/wbi";

describe("wbi", () => {
  it("extractWbiKey 从 URL 取文件名去扩展名", () => {
    expect(extractWbiKey("https://i0.hdslb.com/bfs/wbi/7cd08494d4615e3c4322c9d0f9f4d75d.png")).toBe(
      "7cd08494d4615e3c4322c9d0f9f4d75d",
    );
    expect(extractWbiKey("4932caff0ff16546cce8384d63abc2e0.jpg")).toBe(
      "4932caff0ff16546cce8384d63abc2e0",
    );
    expect(extractWbiKey("")).toBe("");
  });

  it("getMixinKey 按混淆表取 32 字符", () => {
    const imgKey = "0123456789abcdef0123456789abcdef"; // 32
    const subKey = "fedcba9876543210fedcba9876543210"; // 32
    const mk = getMixinKey(imgKey, subKey);
    expect(mk).toHaveLength(32);
    // 混淆表[0]=46 → raw[46] = subKey[14] = '1'
    expect(mk[0]).toBe(subKey[14]);
    // 混淆表[31]=13 → raw[13] = imgKey[13] = 'd'
    expect(mk[31]).toBe(imgKey[13]);
  });

  it("getMixinKey 对短 key 不抛错(服务端不严格校验 w_rid 的兜底行为)", () => {
    expect(getMixinKey("short", "").length).toBeLessThanOrEqual(32);
  });

  it("signWbi 参数排序、过滤特殊字符并附加 wts/w_rid", () => {
    const params = {
      room_id: 700001,
      protocol: "0,1",
      platform: "web",
      supported_drms: "0,1,2,3",
      weird: "a!'()*b",
      empty: null,
      undef: undefined,
    };
    const { query, wts, w_rid } = signWbi(params, "k".repeat(32), 1700000000000);
    expect(wts).toBe(1700000000);
    // key 排序：empty/undef 被剔除，weird 过滤特殊字符
    const parts = Object.fromEntries(query.split("&").map((p) => p.split("=") as [string, string]));
    expect(parts.wts).toBe("1700000000");
    expect(parts.weird).toBe(encodeURIComponent("ab"));
    expect("empty" in parts).toBe(false);
    expect("undef" in parts).toBe(false);
    expect(parts.protocol).toBe(encodeURIComponent("0,1"));
    // 签名主体(query 中除 w_rid 外)按字典序排序
    const bodyKeys = Object.keys(parts).filter((k) => k !== "w_rid");
    expect(bodyKeys).toEqual([...bodyKeys].sort());
    // w_rid = md5(排序query + mixinKey)，非空 32 hex
    expect(w_rid).toMatch(/^[0-9a-f]{32}$/);
    expect(query.endsWith(`&w_rid=${w_rid}`)).toBe(true);
    // 同参数同时间 → 签名确定
    expect(signWbi(params, "k".repeat(32), 1700000000000).w_rid).toBe(w_rid);
  });
});
