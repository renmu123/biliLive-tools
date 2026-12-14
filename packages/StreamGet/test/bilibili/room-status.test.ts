import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { HttpClient } from "../../src/http.js";
import { getRoomInit, getRoomBaseInfoByRoomIds, type LiveStatus } from "../../src/bilibili/api.js";
import {
  getRoomBaseInfoList,
  parseLiveTimeToSeconds,
  calcBackoffDelayMs,
  resetBatchBackoffState,
  getBatchBackoffState,
} from "../../src/bilibili/room-status.js";

// 仅 mock 底层 API，退避/降级/适配逻辑跑真实代码
vi.mock("../../src/bilibili/api.js", () => ({
  getRoomInit: vi.fn(),
  getRoomBaseInfoByRoomIds: vi.fn(),
}));

// 防腐层只透传 HttpClient，测试用空对象即可
const http = {} as HttpClient;

const mockRawItem = (overrides: Record<string, unknown> = {}) => ({
  room_id: 1001,
  uid: 2001,
  title: "测试标题",
  uname: "测试主播",
  live_time: "2024-01-01 08:00:00",
  live_status: 1 as LiveStatus,
  cover: "https://i0.hdslb.com/cover.png",
  parent_area_name: "网游",
  area_name: "主机游戏",
  is_encrypted: false,
  ...overrides,
});

describe("bilibili room-status(防腐层 + 退避降级)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetBatchBackoffState();
    // 退避窗口基于 Date.now()，用假时钟控制，避免真实等待
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-02 12:00:00"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("parseLiveTimeToSeconds", () => {
    it("按东八区(UTC+8)解析，不依赖运行环境本地时区", () => {
      // 2024-01-01 08:00:00 UTC+8 === 2024-01-01T00:00:00Z === 1704067200
      expect(parseLiveTimeToSeconds("2024-01-01 08:00:00")).toBe(1704067200);
      expect(new Date(parseLiveTimeToSeconds("2024-01-01 08:00:00") * 1000).toISOString()).toBe(
        "2024-01-01T00:00:00.000Z",
      );
      // 与原 status 接口秒级时间戳语义对齐：同一开播时刻两种口径一致
      expect(parseLiveTimeToSeconds("2026-11-14 10:25:51")).toBe(
        Math.floor(Date.parse("2026-11-14T02:25:51Z") / 1000),
      );
    });

    it("未开播哨兵值 0000-00-00 00:00:00 映射为 0", () => {
      expect(parseLiveTimeToSeconds("0000-00-00 00:00:00")).toBe(0);
    });

    it("非法输入映射为 0，不产出 Invalid Date", () => {
      expect(parseLiveTimeToSeconds("")).toBe(0);
      expect(parseLiveTimeToSeconds("garbage")).toBe(0);
      const ts = parseLiveTimeToSeconds("0000-00-00 00:00:00");
      expect(Number.isNaN(new Date(ts * 1000).getTime())).toBe(false);
    });
  });

  describe("calcBackoffDelayMs", () => {
    it("指数节奏 5s/10s/20s/40s，上限 60s", () => {
      expect(calcBackoffDelayMs(1)).toBe(5000);
      expect(calcBackoffDelayMs(2)).toBe(10000);
      expect(calcBackoffDelayMs(3)).toBe(20000);
      expect(calcBackoffDelayMs(4)).toBe(40000);
      expect(calcBackoffDelayMs(5)).toBe(60000);
      expect(calcBackoffDelayMs(10)).toBe(60000);
    });
  });

  describe("getRoomBaseInfoList", () => {
    it("批量成功：字段适配为原 status 接口口径，不触发 room_init", async () => {
      vi.mocked(getRoomBaseInfoByRoomIds).mockResolvedValue({ 1001: mockRawItem() });

      const result = await getRoomBaseInfoList(http, [1001]);

      expect(getRoomBaseInfoByRoomIds).toHaveBeenCalledWith(http, [1001]);
      expect(getRoomInit).not.toHaveBeenCalled();
      expect(result[1001]).toEqual({
        title: "测试标题",
        uname: "测试主播",
        live_status: 1,
        cover_from_user: "https://i0.hdslb.com/cover.png",
        area_v2_parent_name: "网游",
        live_time: 1704067200,
      });
      // 成功后退避状态复位
      expect(getBatchBackoffState()).toEqual({ failCount: 0, backoffUntil: 0 });
    });

    it("批量成功但部分房间缺失：缺失房间单独走 room_init 补齐，不影响其他房间", async () => {
      vi.mocked(getRoomBaseInfoByRoomIds).mockResolvedValue({ 1001: mockRawItem() });
      vi.mocked(getRoomInit).mockResolvedValue({
        room_id: 1002,
        short_id: 0,
        uid: 2002,
        live_status: 0 as LiveStatus,
        live_time: 0,
        encrypted: false,
        is_sp: 0 as 0 | 1,
      });

      const result = await getRoomBaseInfoList(http, [1001, 1002]);

      // 仅缺失房间走 room_init
      expect(getRoomInit).toHaveBeenCalledTimes(1);
      expect(getRoomInit).toHaveBeenCalledWith(http, 1002);
      expect(result[1001]?.title).toBe("测试标题");
      expect(result[1002]).toEqual({
        title: "",
        uname: "",
        live_status: 0,
        cover_from_user: "",
        area_v2_parent_name: "",
        live_time: 0,
      });
    });

    it("批量失败：记录退避窗口并降级 room_init 单查，本次调用数据不中断", async () => {
      vi.mocked(getRoomBaseInfoByRoomIds).mockRejectedValue(new Error("Unexpected resp, code 412"));
      vi.mocked(getRoomInit).mockResolvedValue({
        room_id: 1001,
        short_id: 0,
        uid: 2001,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 0 as 0 | 1,
      });

      const now = Date.now();
      const result = await getRoomBaseInfoList(http, [1001]);

      // 首次失败 → 退避 5s
      expect(getBatchBackoffState().failCount).toBe(1);
      expect(getBatchBackoffState().backoffUntil).toBe(now + 5000);
      expect(getRoomInit).toHaveBeenCalledWith(http, 1001);
      expect(result[1001]).toEqual({
        title: "",
        uname: "",
        live_status: 1,
        cover_from_user: "",
        area_v2_parent_name: "",
        live_time: 1704067200,
      });
    });

    it("退避窗口内不再打批量接口，直接走 room_init；窗口过后恢复批量", async () => {
      vi.mocked(getRoomBaseInfoByRoomIds).mockRejectedValueOnce(new Error("412"));
      vi.mocked(getRoomInit).mockResolvedValue({
        room_id: 1001,
        short_id: 0,
        uid: 2001,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 0 as 0 | 1,
      });

      await getRoomBaseInfoList(http, [1001]);
      const callsAfterFailure = vi.mocked(getRoomBaseInfoByRoomIds).mock.calls.length;

      // 窗口内(失败后 4999ms)：跳过批量
      vi.advanceTimersByTime(4999);
      await getRoomBaseInfoList(http, [1001]);
      expect(vi.mocked(getRoomBaseInfoByRoomIds).mock.calls.length).toBe(callsAfterFailure);
      expect(getRoomInit).toHaveBeenCalled();

      // 窗口过后(+1ms 越过 5s)：恢复批量尝试
      vi.advanceTimersByTime(1);
      await getRoomBaseInfoList(http, [1001]);
      expect(vi.mocked(getRoomBaseInfoByRoomIds).mock.calls.length).toBe(callsAfterFailure + 1);
    });

    it("连续失败的退避节奏按 5s/10s 递增，成功后复位", async () => {
      vi.mocked(getRoomInit).mockResolvedValue({
        room_id: 1001,
        short_id: 0,
        uid: 2001,
        live_status: 0 as LiveStatus,
        live_time: 0,
        encrypted: false,
        is_sp: 0 as 0 | 1,
      });
      // 第一次失败 → 5s 窗口
      vi.mocked(getRoomBaseInfoByRoomIds).mockRejectedValueOnce(new Error("412"));
      await getRoomBaseInfoList(http, [1001]);
      expect(getBatchBackoffState()).toEqual({ failCount: 1, backoffUntil: Date.now() + 5000 });

      // 越过窗口后第二次失败 → 10s 窗口
      vi.advanceTimersByTime(5000);
      vi.mocked(getRoomBaseInfoByRoomIds).mockRejectedValueOnce(new Error("412"));
      await getRoomBaseInfoList(http, [1001]);
      expect(getBatchBackoffState()).toEqual({ failCount: 2, backoffUntil: Date.now() + 10000 });

      // 越过窗口后批量成功 → 状态复位
      vi.advanceTimersByTime(10000);
      vi.mocked(getRoomBaseInfoByRoomIds).mockResolvedValue({ 1001: mockRawItem() });
      await getRoomBaseInfoList(http, [1001]);
      expect(getBatchBackoffState()).toEqual({ failCount: 0, backoffUntil: 0 });
    });

    it("room_init 单查也失败时抛出，不静默吞错", async () => {
      vi.mocked(getRoomBaseInfoByRoomIds).mockRejectedValue(new Error("412"));
      vi.mocked(getRoomInit).mockRejectedValue(new Error("room_init failed"));

      await expect(getRoomBaseInfoList(http, [1001])).rejects.toThrow("room_init failed");
    });
  });
});
