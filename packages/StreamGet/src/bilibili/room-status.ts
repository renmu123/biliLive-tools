/**
 * 房间状态防腐层(ACL)：
 * 轮询主路径为 getRoomBaseInfo 批量接口(稳定、免登录)，对外输出与已风控的
 * get_status_info_by_uids 兼容的记录结构。字段差异(cover→cover_from_user、
 * parent_area_name→area_v2_parent_name、live_time 东八区字符串→秒级时间戳)
 * 在本层完成映射，不外泄到调用方。
 *
 * 风控降级(FMEA)：批量请求失败(网络错误/HTTP 412/业务 code 非 0)时按指数退避
 * (5s/10s/20s...上限 60s)记录退避窗口，窗口内不再打批量接口，直接降级为逐房间
 * room_init 单查；批量成功后复位退避状态。room_init 单查失败时按原样抛出，
 * 交由调用方既有异常路径处理，不静默吞错。
 */
import type { HttpClient } from "../http.js";
import type { LiveStatus } from "./types.js";
import { getRoomInit, getRoomBaseInfoByRoomIds } from "./api.js";
import type { RoomBaseInfoItem } from "./api.js";

/** 与原 get_status_info_by_uids 单条记录结构兼容(字段差异已适配，face 可缺省) */
export interface RoomStatusRecord {
  title: string;
  uname: string;
  /** 头像：getRoomBaseInfo 不提供该字段，恒缺省(undefined)，调用方按 "" 处理 */
  face?: string;
  live_status: LiveStatus;
  cover_from_user: string;
  /** 秒级时间戳；未开播("0000-00-00 00:00:00")为 0 */
  live_time: number;
  /** 父分区名称(原 status 接口字段名) */
  area_v2_parent_name: string;
}

/**
 * 解析 getRoomBaseInfo 的 live_time(东八区 "YYYY-MM-DD HH:mm:ss")为秒级时间戳。
 * B站返回按 UTC+8，此处显式换算，不依赖运行环境本地时区；
 * 未开播哨兵值 "0000-00-00 00:00:00" 及其他非法格式一律映射为 0，不产出 Invalid Date。
 */
export function parseLiveTimeToSeconds(liveTime: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})$/.exec(liveTime ?? "");
  if (!m || m[1] === "0000") return 0;
  const [, y, mo, d, h, mi, s] = m;
  return Math.floor((Date.UTC(+y, +mo - 1, +d, +h, +mi, +s) - 8 * 3600 * 1000) / 1000);
}

const BACKOFF_BASE_MS = 5000;
const BACKOFF_MAX_MS = 60000;

/** 指数退避延迟：第 n 次连续失败 → 5s*2^(n-1)，上限 60s */
export function calcBackoffDelayMs(failCount: number): number {
  return Math.min(BACKOFF_BASE_MS * 2 ** (failCount - 1), BACKOFF_MAX_MS);
}

// 批量接口退避状态(进程级：接口健康度与具体房间无关)
let batchFailCount = 0;
let backoffUntil = 0;

/** 复位退避状态(测试用；业务上批量成功会自动复位) */
export function resetBatchBackoffState(): void {
  batchFailCount = 0;
  backoffUntil = 0;
}

/** 当前退避状态(测试断言用) */
export function getBatchBackoffState(): { failCount: number; backoffUntil: number } {
  return { failCount: batchFailCount, backoffUntil };
}

function adaptBaseInfo(raw: RoomBaseInfoItem): RoomStatusRecord {
  return {
    title: raw.title ?? "",
    uname: raw.uname ?? "",
    live_status: raw.live_status,
    cover_from_user: raw.cover ?? "",
    area_v2_parent_name: raw.parent_area_name ?? "",
    live_time: parseLiveTimeToSeconds(raw.live_time),
  };
}

/** room_init 单查兜底：仅能补齐 live_status/live_time，基础展示字段不可得置空 */
async function buildRecordByRoomInit(http: HttpClient, roomId: number): Promise<RoomStatusRecord> {
  const roomInit = await getRoomInit(http, roomId);
  return {
    title: "",
    uname: "",
    live_status: roomInit.live_status,
    cover_from_user: "",
    area_v2_parent_name: "",
    live_time: roomInit.live_time || 0,
  };
}

/**
 * 批量获取房间状态。返回的 Record 对每个入参 roomId 均有记录：
 * - 批量成功：by_room_ids 缺失的房间(如传短号时键为真实 room_id)单独走 room_init 补齐；
 * - 批量失败或在退避窗口内：全部房间逐个走 room_init 单查；
 * - room_init 也失败：抛出异常，由调用方异常路径处理。
 */
export async function getRoomBaseInfoList(
  http: HttpClient,
  roomIds: number[],
): Promise<Record<number, RoomStatusRecord>> {
  const result: Record<number, RoomStatusRecord> = {};

  // 退避窗口内：不再打批量接口，直接降级
  if (Date.now() < backoffUntil) {
    for (const roomId of roomIds) {
      result[roomId] = await buildRecordByRoomInit(http, roomId);
    }
    return result;
  }

  const missing: number[] = [];
  try {
    const byRoomIds = await getRoomBaseInfoByRoomIds(http, roomIds);
    // 批量成功：复位退避状态
    batchFailCount = 0;
    backoffUntil = 0;
    for (const roomId of roomIds) {
      const raw = byRoomIds[roomId];
      if (raw) {
        result[roomId] = adaptBaseInfo(raw);
      } else {
        missing.push(roomId);
      }
    }
  } catch (error) {
    // 网络/风控/业务 code 非 0：记录退避窗口，本次直接降级 room_init 单查
    batchFailCount += 1;
    backoffUntil = Date.now() + calcBackoffDelayMs(batchFailCount);
    for (const roomId of roomIds) {
      result[roomId] = await buildRecordByRoomInit(http, roomId);
    }
    return result;
  }

  for (const roomId of missing) {
    result[roomId] = await buildRecordByRoomInit(http, roomId);
  }
  return result;
}
