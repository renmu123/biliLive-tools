import { describe, it, expect } from "vitest";
import {
  withMp4Ext,
  pickWindowOutputPath,
  isStreamStalled,
  nextRetryDelayMs,
} from "../src/charge-engine";

describe("charge-engine 纯函数", () => {
  describe("withMp4Ext", () => {
    it("无扩展名的保存规则路径补 .mp4", () => {
      expect(withMp4Ext("/save/Bilibili/up/2024-01-01 12-00-00-000 标题")).toBe(
        "/save/Bilibili/up/2024-01-01 12-00-00-000 标题.mp4",
      );
    });

    it("已有 .mp4 扩展名不重复补", () => {
      expect(withMp4Ext("/save/a.mp4")).toBe("/save/a.mp4");
      expect(withMp4Ext("/save/a.MP4")).toBe("/save/a.MP4");
    });

    it("其他扩展名也补 .mp4(引擎固定产出 mp4)", () => {
      expect(withMp4Ext("/save/a.ts")).toBe("/save/a.ts.mp4");
    });
  });

  describe("pickWindowOutputPath", () => {
    const makeGetSavePath = () => {
      let extraMsUsed = false;
      const fn = (data: { startTime: number; title?: string; extraMs?: boolean }): string => {
        extraMsUsed = extraMsUsed || data.extraMs === true;
        return data.extraMs ? "/save/base_123" : "/save/base";
      };
      return { fn, wasExtraMsUsed: () => extraMsUsed };
    };

    it("无同名文件：使用默认规则路径并补 .mp4", () => {
      const { fn } = makeGetSavePath();
      expect(pickWindowOutputPath(fn, () => false, 1, "标题")).toBe("/save/base.mp4");
    });

    it("默认路径重名：改用 extraMs 规则重生成一次", () => {
      const { fn, wasExtraMsUsed } = makeGetSavePath();
      const exists = (p: string) => p === "/save/base.mp4";
      expect(pickWindowOutputPath(fn, exists, 1)).toBe("/save/base_123.mp4");
      expect(wasExtraMsUsed()).toBe(true);
    });

    it("extraMs 路径也重名时仍返回该路径(与 StreamManager 单次重试语义一致)", () => {
      const { fn } = makeGetSavePath();
      expect(pickWindowOutputPath(fn, () => true, 1)).toBe("/save/base_123.mp4");
    });
  });

  describe("isStreamStalled", () => {
    it("连续无新分片周期数达到上限(30×2.2s≈66s，60s 量级)判定停滞", () => {
      expect(isStreamStalled(0)).toBe(false);
      expect(isStreamStalled(29)).toBe(false);
      expect(isStreamStalled(30)).toBe(true);
      expect(isStreamStalled(31)).toBe(true);
    });
  });

  describe("nextRetryDelayMs", () => {
    it("指数退避：2.2s 起、翻倍递增、上限 10s", () => {
      expect(nextRetryDelayMs(2200)).toBe(4400);
      expect(nextRetryDelayMs(4400)).toBe(8800);
      expect(nextRetryDelayMs(8800)).toBe(10000);
      expect(nextRetryDelayMs(10000)).toBe(10000);
    });
  });
});
