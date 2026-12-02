import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  getStrictStream,
  getLiveStatus,
  getInfo,
  getStream,
  hasChargeSignal,
  assertStreamUrlSafe,
  buildCdnStreamUrl,
  classifyRoom,
  resetAvatarCache,
} from "../src/stream";
import type { RoomFacts } from "../src/stream";
import {
  getRoomInit,
  getRoomPlayInfo,
  getRoomBaseInfoRaw,
  getAnchorInRoom,
  getInfoByUser,
  getPayPlayInfo,
  getWbiKeys,
  getChargeRoomPlayInfo,
  LiveStatus,
} from "../src/bilibili_api";
import { resetBatchBackoffState } from "../src/room-status";
import { utils } from "@bililive-tools/manager";
import { isBlockedHost } from "../src/safe-url";

// Mock API 调用(room-status.ts 未 mock，其退避/降级逻辑以真实代码跑在 mock 依赖上)
vi.mock("../src/bilibili_api", () => ({
  getRoomInit: vi.fn(),
  getRoomPlayInfo: vi.fn(),
  getRoomBaseInfoRaw: vi.fn(),
  getAnchorInRoom: vi.fn(),
  getInfoByUser: vi.fn(),
  // 默认无充电信号(null)；需要 charge 行为的用例单独 mockResolvedValue
  getPayPlayInfo: vi.fn().mockResolvedValue(null),
  // charge 专用探测(WBI 签名取流)：默认返回空流
  getWbiKeys: vi.fn().mockResolvedValue({ imgKey: "a".repeat(32), subKey: "b".repeat(32) }),
  getChargeRoomPlayInfo: vi.fn().mockResolvedValue({
    room_id: 700001,
    live_status: 1 as LiveStatus,
    streamUrls: [],
    playurl: null,
  }),
}));

describe("stream.ts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // 默认未拉黑，需要单测拉黑场景时在用例内覆盖
    vi.mocked(getInfoByUser).mockResolvedValue({ forbid_live: { is_forbid: false } } as any);
    // getRoomBaseInfoList 的批量退避状态是模块级的，防止用例间泄漏
    resetBatchBackoffState();
    // 头像缓存同为模块级，防止用例间泄漏
    resetAvatarCache();
    // clearAllMocks 不清除 mockResolvedValue 实现，显式恢复默认值防止用例间泄漏
    vi.mocked(getPayPlayInfo).mockResolvedValue(null);
    vi.mocked(getWbiKeys).mockResolvedValue({ imgKey: "a".repeat(32), subKey: "b".repeat(32) });
    vi.mocked(getChargeRoomPlayInfo).mockResolvedValue({
      room_id: 700001,
      live_status: 1 as LiveStatus,
      streamUrls: [],
      playurl: null,
    });
  });

  describe("getStrictStream", () => {
    it("应该成功获取指定格式的直播流", async () => {
      const mockResponse = {
        uid: 12345,
        room_id: 12345,
        short_id: 0,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        playurl_info: {
          conf_json: "{}",
          playurl: {
            g_qn_desc: [],
            stream: [
              {
                protocol_name: "http_stream" as const,
                format: [
                  {
                    format_name: "flv",
                    codec: [
                      {
                        codec_name: "avc",
                        accept_qn: [10000],
                        current_qn: 10000,
                        url_info: [
                          {
                            host: "https://example.com",
                            extra: "?key=value",
                            stream_ttl: 300,
                          },
                        ],
                        base_url: "/stream",
                      },
                    ],
                  },
                ],
              },
            ],
          },
        },
      };

      vi.mocked(getRoomPlayInfo).mockResolvedValue(mockResponse);

      const url = await getStrictStream(12345, {
        qn: 10000,
        protocol_name: "http_stream",
        format_name: "flv",
        codec_name: "avc",
      });

      expect(url).toBe("https://example.com/stream?key=value");
      expect(getRoomPlayInfo).toHaveBeenCalledWith(12345, {
        qn: 10000,
        protocol_name: "http_stream",
        format_name: "flv",
        codec_name: "avc",
      });
    });

    it("当找不到支持的流时应该抛出错误", async () => {
      const mockResponse = {
        uid: 12345,
        room_id: 12345,
        short_id: 0,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        playurl_info: {
          conf_json: "{}",
          playurl: {
            g_qn_desc: [],
            stream: [],
          },
        },
      };

      vi.mocked(getRoomPlayInfo).mockResolvedValue(mockResponse);

      await expect(
        getStrictStream(12345, {
          qn: 10000,
          protocol_name: "http_stream",
          format_name: "flv",
          codec_name: "avc",
        }),
      ).rejects.toThrow("没有找到支持的流");
    });
  });

  describe("getLiveStatus", () => {
    it("应该正确返回直播状态信息", async () => {
      // 批量接口原始数据：live_time 为东八区字符串("2024-01-01 08:00:00" = 1704067200 秒)
      const mockRoomBaseInfoRaw = {
        12345: {
          room_id: 12345,
          uid: 12345,
          live_status: 1 as LiveStatus,
          is_encrypted: false,
          live_time: "2024-01-01 08:00:00",
          uname: "test_user",
          title: "test_title",
          cover: "test_cover",
        },
      };

      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockRoomBaseInfoRaw);

      const status = await getLiveStatus("12345");

      expect(status).toEqual({
        living: true,
        liveId: utils.md5("12345-1704067200000"),
        owner: "test_user",
        title: "test_title",
      });
    });

    it("live_status 为 0 时应该返回 false", async () => {
      const mockRoomBaseInfoRaw = {
        12345: {
          live_status: 0 as LiveStatus,
          live_time: "0000-00-00 00:00:00",
        },
      } as any;
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockRoomBaseInfoRaw);

      const status = await getLiveStatus("12345");

      expect(status.living).toEqual(false);
    });

    it("live_status 为 2 时应该返回 false", async () => {
      const mockRoomBaseInfoRaw = {
        12345: {
          live_status: 2 as LiveStatus,
          live_time: "0000-00-00 00:00:00",
        },
      } as any;
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockRoomBaseInfoRaw);

      const status = await getLiveStatus("12345");

      expect(status.living).toEqual(false);
    });

    it("批量接口无该房间时应降级使用roomInit接口", async () => {
      const mockRoomInit = {
        room_id: 12345,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 0 as 0 | 1,
      };

      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue({});
      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);

      const status = await getLiveStatus("12345");

      expect(getRoomInit).toHaveBeenCalledWith(12345);
      expect(status).toEqual({
        living: true,
        liveId: utils.md5("12345-1704067200000"),
        owner: "",
        title: "",
      });
    });
  });

  describe("getInfo", () => {
    it("应该正确返回直播间详细信息", async () => {
      const mockRoomInit = {
        room_id: 67890,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 0 as 0 | 1,
      };

      // 批量接口原始数据(按 room_id 索引，字段为原始口径)
      const mockRoomBaseInfoRaw = {
        67890: {
          room_id: 67890,
          uid: 12345,
          live_time: "2024-01-01 08:00:00",
          uname: "test_user",
          title: "test_title",
          live_status: 1 as LiveStatus,
          cover: "cover_url",
          parent_area_name: "网游",
          is_encrypted: false,
        },
      };

      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockRoomBaseInfoRaw);
      // 普通直播：能拿到流，无 203，非加密 → 可录制
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [],
        playurl_info: { playurl: { stream: [{}] } },
      } as any);
      // getRoomBaseInfo 无 face 字段，头像由 getAnchorInRoom(info.face) 补全
      vi.mocked(getAnchorInRoom).mockResolvedValue({
        info: { uname: "test_user", face: "avatar_url" },
      });

      const info = await getInfo("67890");
      expect(getRoomInit).toHaveBeenCalledWith(67890);
      // 迁移后按 room_id 走 getRoomBaseInfo 批量接口
      expect(getRoomBaseInfoRaw).toHaveBeenCalledWith([67890]);
      expect(info.recordStartTime).not.toBeUndefined();
      // 东八区 "2024-01-01 08:00:00" 解析为 1704067200 秒(= 2024-01-01T00:00:00Z)
      expect(info.liveStartTime).toEqual(new Date(1704067200000));
      expect(info).contains({
        uid: 12345,
        living: true,
        owner: "test_user",
        title: "test_title",
        // getRoomBaseInfo 无 face 字段，avatar 从 getAnchorInRoom 补全
        avatar: "avatar_url",
        cover: "cover_url",
        area: "网游",
        roomId: 67890,
        liveId: utils.md5("67890-1704067200000"),
      });
      // 普通直播间：normal 类型，可录制，isCharge=false
      expect(info.isCharge).toBe(false);
      expect(info.liveType).toBe("normal");
      expect(info.canRecord).toBe(true);
      expect(getAnchorInRoom).toHaveBeenCalledTimes(1);
    });

    it("头像已缓存时不再重复请求 getAnchorInRoom", async () => {
      vi.mocked(getRoomInit).mockResolvedValue({
        room_id: 67890,
        short_id: 0,
        uid: 12345,
        live_status: 1,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 0,
        special_type: 0,
      });
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue({
        67890: {
          uname: "test_user",
          title: "test_title",
          live_time: "2024-01-01 08:00:00",
          live_status: 1 as LiveStatus,
          cover: "cover_url",
          parent_area_name: "网游",
          is_encrypted: false,
        },
      } as any);
      vi.mocked(getAnchorInRoom).mockResolvedValue({
        info: { uname: "test_user", face: "avatar_url" },
      });
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [],
        playurl_info: { playurl: { stream: [{}] } },
      } as any);

      await getInfo("67890");
      expect(getAnchorInRoom).toHaveBeenCalledTimes(1);
      // 第二次轮询：头像走缓存，不再请求
      await getInfo("67890");
      expect(getAnchorInRoom).toHaveBeenCalledTimes(1);
    });

    it("主播名为空时从房间主播接口补全，保留原有标题", async () => {
      vi.mocked(getRoomInit).mockResolvedValue({
        room_id: 67890,
        short_id: 0,
        uid: 12345,
        live_status: 1,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 0,
        special_type: 0,
      });
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue({
        67890: {
          uname: "",
          title: "已有标题",
          live_time: "2024-01-01 08:00:00",
          live_status: 1 as LiveStatus,
          cover: "",
          is_encrypted: false,
        },
      } as any);
      vi.mocked(getAnchorInRoom).mockResolvedValue({
        info: { uname: "补全的主播名", face: "补全的头像" },
      });
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [],
        playurl_info: { playurl: { stream: [{}] } },
      } as any);

      const info = await getInfo("67890");

      expect(getAnchorInRoom).toHaveBeenCalledWith(67890);
      expect(info.owner).toBe("补全的主播名");
      expect(info.avatar).toBe("补全的头像");
      expect(info.title).toBe("已有标题");
      expect(info.canRecord).toBe(true);
    });

    const mockChargeRoomBaseInfoRaw = {
      99999: {
        room_id: 99999,
        uid: 12345,
        live_time: "2024-01-01 08:00:00",
        uname: "charge_user",
        title: "charge_title",
        live_status: 1 as LiveStatus,
        cover: "cover_url",
        parent_area_name: "网游",
        is_encrypted: false,
      },
    };

    it("room_init 的 is_sp/special_type 不再用于判类型：普通取流仍 normal 可录", async () => {
      const mockRoomInit = {
        room_id: 99999,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 1 as 0 | 1,
        special_type: 1,
      };

      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);
      // 取流为普通、非 DRM 流：B站 据取流(all_special_types/codec.drm)判类型，room_init 的 is_sp/special_type 不影响
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [],
        playurl_info: { playurl: { stream: [{}] } },
      } as any);

      const info = await getInfo("99999");
      expect(info.liveType).toBe("normal");
      expect(info.canRecord).toBe(true);
      expect(info.isCharge).toBe(false);
    });

    it("DRM 直播(all_special_types 含 203)应判 paid 且不可录制", async () => {
      const mockRoomInit = {
        room_id: 99999,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 0 as 0 | 1,
        special_type: 0,
      };

      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [50, 203],
        playurl_info: { playurl: { stream: [{}] } },
      } as any);

      const info = await getInfo("99999");
      expect(info.liveType).toBe("paid");
      expect(info.canRecord).toBe(false);
    });

    it("DRM 流(codec 带 drm=true 且无 203)应判 paid 且不可录制", async () => {
      const mockRoomInit = {
        room_id: 99999,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 0 as 0 | 1,
        special_type: 0,
      };

      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);
      // 非商业 DRM(all_special_types 无 203)，但流的 codec 带 drm 标记 → B站 isDRMRoom，仍不可录制
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [50],
        playurl_info: {
          playurl: {
            stream: [{ format: [{ codec: [{ drm: true }] }] }],
          },
        },
      } as any);

      const info = await getInfo("99999");
      expect(info.liveType).toBe("paid");
      expect(info.canRecord).toBe(false);
    });

    it("权限专属直播(取流接口正常返回但无可用流)应判 guard 且不可录制", async () => {
      const mockRoomInit = {
        room_id: 99999,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 0 as 0 | 1,
        special_type: 0,
      };

      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);
      // 取流接口正常返回(无异常)，但 stream 为空 → 权限受限
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [],
        playurl_info: { playurl: { stream: [] } },
      } as any);

      const info = await getInfo("99999");
      expect(info.liveType).toBe("guard");
      expect(info.canRecord).toBe(false);
      expect(info.living).toBe(true);
    });

    it("取流接口异常(瞬时错误)应按普通直播放行，不误判 guard 而漏录", async () => {
      const mockRoomInit = {
        room_id: 99999,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 0 as 0 | 1,
        special_type: 0,
      };

      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);
      // 网络/瞬时错误：不应臆断为权限受限
      vi.mocked(getRoomPlayInfo).mockRejectedValue(new Error("network error"));

      const info = await getInfo("99999");
      expect(info.liveType).toBe("normal");
      expect(info.canRecord).toBe(true);
    });

    it("密码房未验证密码(encrypted=true 且 pwd_verified 缺省)应判 password", async () => {
      const mockRoomInit = {
        room_id: 99999,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: true,
        is_sp: 0 as 0 | 1,
        special_type: 0,
      };

      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);
      // 加密房也会取流以读取 pwd_verified 完整口径；缺省(未验证) → password
      vi.mocked(getRoomPlayInfo).mockResolvedValue({} as any);

      const info = await getInfo("99999");
      expect(info.liveType).toBe("password");
      expect(info.canRecord).toBe(false);
      expect(info.living).toBe(true);
    });

    it("密码房已验证密码(pwd_verified=true)且有流应放行 normal 可录", async () => {
      const mockRoomInit = {
        room_id: 99999,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: true,
        is_sp: 0 as 0 | 1,
        special_type: 0,
      };

      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        pwd_verified: true,
        all_special_types: [],
        playurl_info: { playurl: { stream: [{}] } },
      } as any);

      const info = await getInfo("99999");
      expect(info.liveType).toBe("normal");
      expect(info.canRecord).toBe(true);
    });

    it("密码房已验证密码但无流应判 guard", async () => {
      const mockRoomInit = {
        room_id: 99999,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: true,
        is_sp: 0 as 0 | 1,
        special_type: 0,
      };

      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        pwd_verified: true,
        all_special_types: [],
        playurl_info: { playurl: { stream: [] } },
      } as any);

      const info = await getInfo("99999");
      expect(info.liveType).toBe("guard");
      expect(info.canRecord).toBe(false);
    });

    it("隐藏直播间(is_hidden=true)应判 hidden 且不调取流接口", async () => {
      const mockRoomInit = {
        room_id: 99999,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        is_hidden: true,
        encrypted: false,
        is_sp: 0 as 0 | 1,
        special_type: 0,
      };

      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);

      const info = await getInfo("99999");
      expect(info.liveType).toBe("hidden");
      expect(info.canRecord).toBe(false);
      // 隐藏房无需取流
      expect(getRoomPlayInfo).not.toHaveBeenCalled();
    });

    it("帐号被拉黑但流可取时应判 normal 并可正常录制", async () => {
      const mockRoomInit = {
        room_id: 99999,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 0 as 0 | 1,
        special_type: 0,
      };

      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);
      vi.mocked(getInfoByUser).mockResolvedValue({
        forbid_live: { is_forbid: true, forbid_text: "您已被关进小黑屋，暂无法进入该直播间" },
      } as any);
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [],
        playurl_info: { playurl: { stream: [{}] } },
      } as any);

      const info = await getInfo("99999");
      expect(info.liveType).toBe("normal");
      expect(info.canRecord).toBe(true);
    });

    it("帐号被拉黑且无流时应判 forbidden 而非 guard", async () => {
      const mockRoomInit = {
        room_id: 99999,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 0 as 0 | 1,
        special_type: 0,
      };

      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);
      vi.mocked(getInfoByUser).mockResolvedValue({
        forbid_live: { is_forbid: true } as any,
      } as any);
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [],
        playurl_info: { playurl: { g_qn_desc: [], stream: [] } },
      } as any);

      const info = await getInfo("99999");
      expect(info.liveType).toBe("forbidden");
      expect(info.canRecord).toBe(false);
      expect(info.liveTypeDesc).toBe("已被主播拉黑，无观看权限");
    });

    it("getInfoByUser 查询失败时应忽略拉黑检测，正常走取流探测", async () => {
      const mockRoomInit = {
        room_id: 99999,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 0 as 0 | 1,
        special_type: 0,
      };

      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);
      vi.mocked(getInfoByUser).mockRejectedValue(new Error("network error"));
      // 普通直播：能拿到流，无 203，非加密 → 可录制
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [],
        playurl_info: { playurl: { stream: [{}] } },
      } as any);

      const info = await getInfo("99999");
      expect(info.liveType).toBe("normal");
      expect(info.canRecord).toBe(true);
    });

    it("封禁房带解封时间(lock_till 在未来)文案含预计解除时间", async () => {
      const lockTill = Math.floor(Date.now() / 1000) + 3600;
      const mockRoomInit = {
        room_id: 99999,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        is_locked: true,
        lock_till: lockTill,
        encrypted: false,
        is_sp: 0 as 0 | 1,
        special_type: 0,
      };

      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);

      const info = await getInfo("99999");
      expect(info.liveType).toBe("banned");
      expect(info.lockTill).toBe(lockTill);
      expect(info.liveTypeDesc).toMatch(/^封禁中，预计 \d{4}-\d{2}-\d{2} \d{2}:\d{2} 解除$/);
    });

    it("封禁房 lock_till 为 0 时文案为普通封禁", async () => {
      const mockRoomInit = {
        room_id: 99999,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        is_locked: true,
        lock_till: 0,
        encrypted: false,
        is_sp: 0 as 0 | 1,
        special_type: 0,
      };

      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);

      const info = await getInfo("99999");
      expect(info.liveType).toBe("banned");
      expect(info.lockTill).toBe(0);
      expect(info.liveTypeDesc).toBe("直播间已被封禁");
    });

    it("封禁房 lock_till 异常大(>10年哨兵值)不带时间，回退通用封禁文案", async () => {
      const lockTill = Math.floor(Date.now() / 1000) + 11 * 365 * 24 * 3600;
      const mockRoomInit = {
        room_id: 99999,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        is_locked: true,
        lock_till: lockTill,
        encrypted: false,
        is_sp: 0 as 0 | 1,
        special_type: 0,
      };

      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);

      const info = await getInfo("99999");
      expect(info.liveType).toBe("banned");
      expect(info.liveTypeDesc).toBe("直播间已被封禁");
    });

    it("直播间被封禁(room_init is_locked=true)应判 banned 且不可录制，优先级高于付费/加密", async () => {
      // 封禁房即使带付费/加密标志，也应按封禁优先判定
      const mockRoomInit = {
        room_id: 99999,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        is_locked: true,
        encrypted: true,
        is_sp: 1 as 0 | 1,
        special_type: 1,
      };

      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);
      vi.mocked(getRoomPlayInfo).mockResolvedValue({} as any);

      const info = await getInfo("99999");
      expect(info.liveType).toBe("banned");
      expect(info.canRecord).toBe(false);
      expect(info.living).toBe(true);
      // 封禁房直接短路，不应调用取流接口
      expect(getRoomPlayInfo).not.toHaveBeenCalled();
    });

    it("取流接口标记 locked(is_locked=true)应判 banned，不再误判 paid/guard", async () => {
      const mockRoomInit = {
        room_id: 99999,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        is_locked: false,
        encrypted: false,
        is_sp: 0 as 0 | 1,
        special_type: 0,
      };

      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);
      // 取流接口正常返回但标记锁定 → 封禁，优先于 DRM/无流判定
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [203],
        is_locked: true,
        playurl_info: { playurl: { stream: [{}] } },
      } as any);

      const info = await getInfo("99999");
      expect(info.liveType).toBe("banned");
      expect(info.canRecord).toBe(false);
    });

    it("已开通的充电专属房(充电信号+非空取流探测)应判 charge 且可录，带开通链接", async () => {
      vi.mocked(getRoomInit).mockResolvedValue({
        room_id: 700001,
        short_id: 0,
        uid: 700002,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 1 as 0 | 1,
        special_type: 1,
      });
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue({
        700001: {
          uname: "charge_up",
          title: "charge_title",
          live_time: "2024-01-01 08:00:00",
          live_status: 1 as LiveStatus,
          cover: "",
          is_encrypted: false,
        },
      } as any);
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [1, 203, 50, 204],
        playurl_info: { playurl: { stream: [{}] } },
      } as any);
      // WBI 专用探测返回加密流(已开通账号)
      vi.mocked(getChargeRoomPlayInfo).mockResolvedValue({
        room_id: 700001,
        live_status: 1 as LiveStatus,
        streamUrls: [
          {
            protocol: "http_hls",
            format: "fmp4",
            codec: "avc",
            qn: 10000,
            url: "https://cdn.example.com/live.m3u8",
            drm: true,
            drm_key_systems: [],
          },
        ],
        playurl: null,
      });
      vi.mocked(getPayPlayInfo).mockResolvedValue({
        live_id: 90001,
        goods_id: 9002,
        goods_type: 2,
        goods_link:
          "https://member.bilibili.com/mall/upower-pay?default_level=20&live_id=700000000000000001&mid=700002&room_id=700001",
        live_validate_resp: { permission: 1 },
      });

      const info = await getInfo("700001", { cookie: "SESSDATA=charged" });
      expect(info.liveType).toBe("charge");
      // 充电房用 WBI 专用探测判定可录性(普通探测对充电房恒为空)
      expect(getChargeRoomPlayInfo).toHaveBeenCalledWith(700001, {
        cookie: "SESSDATA=charged",
        wbiKeys: { imgKey: "a".repeat(32), subKey: "b".repeat(32) },
      });
      expect(info.canRecord).toBe(true);
      expect(info.isCharge).toBe(true);
      expect(info.chargeLink).toContain("upower-pay");
      // payPlay 探测需带 cookie 透传
      expect(getPayPlayInfo).toHaveBeenCalledWith(700001, { cookie: "SESSDATA=charged" });
    });

    it("未开通的充电专属房(WBI 探测无流)应判 charge 且不可录", async () => {
      vi.mocked(getRoomInit).mockResolvedValue({
        room_id: 700001,
        short_id: 0,
        uid: 700002,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 1 as 0 | 1,
        special_type: 1,
      });
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue({
        700001: {
          uname: "charge_up",
          title: "charge_title",
          live_time: "2024-01-01 08:00:00",
          live_status: 1 as LiveStatus,
          cover: "",
          is_encrypted: false,
        },
      } as any);
      // 未开通账号：B站不下发任何流
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [1, 203, 50, 204],
        playurl_info: { playurl: { stream: [] } },
      } as any);
      vi.mocked(getPayPlayInfo).mockResolvedValue({
        live_id: 90001,
        goods_id: 9002,
        goods_link:
          "https://member.bilibili.com/mall/upower-pay?default_level=20&live_id=700000000000000001&mid=700002&room_id=700001",
        live_validate_resp: { permission: 0 },
      });

      const info = await getInfo("700001", { cookie: "SESSDATA=unpaid" });
      expect(info.liveType).toBe("charge");
      expect(info.canRecord).toBe(false);
      expect(info.isCharge).toBe(true);
      expect(info.chargeLink).toContain("upower-pay");
    });

    it("payPlay 请求异常的 DRM 付费标记房应判 paid(不臆断 charge)，不可录", async () => {
      vi.mocked(getRoomInit).mockResolvedValue({
        room_id: 99999,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 1 as 0 | 1,
        special_type: 0,
      });
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [203],
        playurl_info: { playurl: { stream: [{}] } },
      } as any);
      vi.mocked(getPayPlayInfo).mockRejectedValue(new Error("payPlay unavailable"));

      const info = await getInfo("99999");
      expect(info.liveType).toBe("paid");
      expect(info.canRecord).toBe(false);
      expect(info.isCharge).toBe(true);
    });

    it("payPlay 异常且仅 room_init 付费标记(无 DRM 证据)时，按官方口径交回 classifyRoom", async () => {
      // 类型口径对齐 B站 web 前端：不凭 is_sp/special_type 判 paid；有流 → normal 可录
      vi.mocked(getRoomInit).mockResolvedValue({
        room_id: 99998,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 1 as 0 | 1,
        special_type: 0,
      });
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [],
        playurl_info: { playurl: { stream: [{}] } },
      } as any);
      vi.mocked(getPayPlayInfo).mockRejectedValue(new Error("payPlay unavailable"));

      const info = await getInfo("99998");
      expect(info.liveType).toBe("normal");
      expect(info.canRecord).toBe(true);
    });

    it("充电信号命中但无开通链接时 chargeLink 应为 undefined", async () => {
      vi.mocked(getRoomInit).mockResolvedValue({
        room_id: 700001,
        short_id: 0,
        uid: 700002,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 1 as 0 | 1,
        special_type: 0,
      });
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue({
        700001: {
          uname: "charge_up",
          title: "charge_title",
          live_time: "2024-01-01 08:00:00",
          live_status: 1 as LiveStatus,
          cover: "",
          is_encrypted: false,
        },
      } as any);
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [203],
        playurl_info: { playurl: { stream: [{}] } },
      } as any);
      vi.mocked(getPayPlayInfo).mockResolvedValue({ live_id: 90001, goods_id: 9002 });
      vi.mocked(getChargeRoomPlayInfo).mockResolvedValue({
        room_id: 700001,
        live_status: 1 as LiveStatus,
        streamUrls: [
          {
            protocol: "http_hls",
            format: "fmp4",
            codec: "avc",
            qn: 10000,
            url: "https://cdn.example.com/live.m3u8",
            drm: true,
            drm_key_systems: [],
          },
        ],
        playurl: null,
      });

      const info = await getInfo("700001");
      expect(info.liveType).toBe("charge");
      expect(info.canRecord).toBe(true);
      expect(info.chargeLink).toBeUndefined();
    });

    it("WBI 专用探测异常(风控/网络)时 charge 应判不可录，不误放行", async () => {
      vi.mocked(getRoomInit).mockResolvedValue({
        room_id: 700001,
        short_id: 0,
        uid: 700002,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 1 as 0 | 1,
        special_type: 1,
      });
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue({
        700001: {
          uname: "charge_up",
          title: "charge_title",
          live_time: "2024-01-01 08:00:00",
          live_status: 1 as LiveStatus,
          cover: "",
          is_encrypted: false,
        },
      } as any);
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [1, 203, 50, 204],
        playurl_info: { playurl: { stream: [{}] } },
      } as any);
      vi.mocked(getPayPlayInfo).mockResolvedValue({ live_id: 90001, goods_id: 9002 });
      vi.mocked(getChargeRoomPlayInfo).mockRejectedValue(new Error("wbi 风控拒绝"));

      const info = await getInfo("700001");
      expect(info.liveType).toBe("charge");
      expect(info.canRecord).toBe(false);
      expect(info.isCharge).toBe(true);
    });

    it("未开播的充电房(live_status=0)不应探测取流/payPlay，按 normal 不误判 charge", async () => {
      vi.mocked(getRoomInit).mockResolvedValue({
        room_id: 700001,
        short_id: 0,
        uid: 700002,
        live_status: 0 as LiveStatus,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 1 as 0 | 1,
        special_type: 1,
      });
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue({
        700001: {
          uname: "charge_up",
          title: "charge_title",
          // 未开播：live_time 为哨兵字符串，应解析为 0
          live_time: "0000-00-00 00:00:00",
          live_status: 0 as LiveStatus,
          cover: "",
          is_encrypted: false,
        },
      } as any);

      const info = await getInfo("700001");
      expect(info.living).toBe(false);
      expect(info.liveType).toBe("normal");
      expect(info.canRecord).toBe(false);
      expect(info.isCharge).toBe(false);
      expect(getRoomPlayInfo).not.toHaveBeenCalled();
      expect(getPayPlayInfo).not.toHaveBeenCalled();
    });
  });

  describe("hasChargeSignal", () => {
    it("null/undefined 无信号", () => {
      expect(hasChargeSignal(null)).toBe(false);
      expect(hasChargeSignal(undefined)).toBe(false);
    });

    it("未开播/无信息(全零与空)无信号", () => {
      expect(hasChargeSignal({})).toBe(false);
      expect(hasChargeSignal({ live_id: 0, goods_id: 0, live_validate_resp: null })).toBe(false);
    });

    it("任一字段命中即有信号", () => {
      expect(hasChargeSignal({ live_id: 90001 })).toBe(true);
      expect(hasChargeSignal({ goods_id: 9002 })).toBe(true);
      // 权限校验响应非空即代表存在生效的充电场次(即使当前账号 permission=0)
      expect(hasChargeSignal({ live_validate_resp: { permission: 0 } })).toBe(true);
    });
  });

  describe("assertStreamUrlSafe", () => {
    it("正常 CDN 的 http/https 地址放行", () => {
      expect(() =>
        assertStreamUrlSafe("https://live-bj-m3.douyincdn.com/live/123.flv?auth=1"),
      ).not.toThrow();
      expect(() => assertStreamUrlSafe("http://cdn.example.com/stream")).not.toThrow();
    });

    it("非 http/https 协议拒绝", () => {
      expect(() => assertStreamUrlSafe("ftp://cdn.example.com/stream")).toThrow("协议");
      expect(() => assertStreamUrlSafe("file:///etc/passwd")).toThrow("协议");
    });

    it("环回/私有/保留地址拒绝", () => {
      const blocked = [
        "http://localhost/stream",
        "http://127.0.0.1/stream",
        "http://10.0.0.5/stream",
        "http://192.168.1.1/stream",
        "http://172.16.0.1/stream",
        "http://169.254.10.10/stream",
        "http://0.0.0.0/stream",
        "http://[::1]/stream",
        "http://[fe80::1]/stream",
        "http://example.local/stream",
      ];
      for (const url of blocked) {
        expect(() => assertStreamUrlSafe(url)).toThrow("已拒绝");
      }
    });

    it("172 段仅 172.16-31 为私有(172.32 放行)", () => {
      expect(() => assertStreamUrlSafe("http://172.32.0.1/stream")).not.toThrow();
    });

    it("IPv4 变体字面量与 IPv4-mapped IPv6 拒绝", () => {
      const blocked = [
        // URL 构造器会把 0x/八进制变体归一化为环回(127.0.0.1)后由既有判定拒绝
        "http://0x7f.0.0.1/stream",
        "http://0177.0.0.1/stream",
        // IPv4-mapped IPv6：URL 构造器归一化为十六进制组形式 [::ffff:7f00:1]
        "http://[::ffff:127.0.0.1]/stream",
        "http://[::ffff:10.0.0.1]/stream",
        "http://[::ffff:7f00:1]/stream",
      ];
      for (const url of blocked) {
        expect(() => assertStreamUrlSafe(url)).toThrow("已拒绝");
      }
    });

    it("公网 IPv4 放行", () => {
      expect(() => assertStreamUrlSafe("http://8.8.8.8/stream")).not.toThrow();
      expect(() => assertStreamUrlSafe("http://1.1.1.1/stream")).not.toThrow();
    });

    it("无法解析的 URL 拒绝", () => {
      expect(() => assertStreamUrlSafe("not a url")).toThrow("无法解析");
    });
  });

  describe("isBlockedHost(变体形态直调)", () => {
    it("十六进制/八进制变体 IPv4 保守拒绝", () => {
      expect(isBlockedHost("0x7f.0.0.1")).toBe(true);
      expect(isBlockedHost("0177.0.0.1")).toBe(true);
      expect(isBlockedHost("010.0.0.1")).toBe(true);
      expect(isBlockedHost("0xff.0.0.1")).toBe(true);
    });

    it("IPv4-mapped IPv6 保守拒绝(点分与十六进制组形式)", () => {
      expect(isBlockedHost("[::ffff:127.0.0.1]")).toBe(true);
      expect(isBlockedHost("[::ffff:7f00:1]")).toBe(true);
      expect(isBlockedHost("::ffff:10.0.0.1")).toBe(true);
    });

    it("正常 dot-decimal 与域名不受变体检查影响", () => {
      expect(isBlockedHost("1.2.3.4")).toBe(false);
      expect(isBlockedHost("8.8.8.8")).toBe(false);
      expect(isBlockedHost("cn-hls-live.bilivideo.com")).toBe(false);
      expect(isBlockedHost("example.com")).toBe(false);
    });
  });

  describe("buildCdnStreamUrl", () => {
    it("host(scheme://host) + base_url + extra 归一化拼接", () => {
      const url = buildCdnStreamUrl(
        "https://cn-hls-live-player.bilivideo.com",
        "/live-bvc/123456",
        "?protocol=0&exp=1&auth_key=xx",
      );
      expect(url).toBe(
        "https://cn-hls-live-player.bilivideo.com/live-bvc/123456?protocol=0&exp=1&auth_key=xx",
      );
    });

    it("SSRF host 拒绝", () => {
      expect(() => buildCdnStreamUrl("http://127.0.0.1", "/stream", "")).toThrow("已拒绝");
    });
  });

  describe("classifyRoom", () => {
    const base = {
      living: true,
      isLocked: false,
      isHidden: false,
      encrypted: false,
      pwdVerified: false,
      allSpecialTypes: [] as number[],
      streamDRM: false,
      hasStream: false,
    };

    it.each([
      ["未在播 → normal 等待", { ...base, living: false }, "normal", false],
      ["封禁 → banned", { ...base, isLocked: true }, "banned", false],
      ["隐藏 → hidden", { ...base, isHidden: true }, "hidden", false],
      ["密码未验证 → password", { ...base, encrypted: true }, "password", false],
      [
        "密码已验证且有流 → normal 可录",
        { ...base, encrypted: true, pwdVerified: true, hasStream: true },
        "normal",
        true,
      ],
      ["密码已验证但无流 → guard", { ...base, encrypted: true, pwdVerified: true }, "guard", false],
      ["取流异常 → 放行 normal", { ...base, playInfoError: true }, "normal", true],
      ["商业DRM(203) → paid", { ...base, allSpecialTypes: [203] }, "paid", false],
      ["codec DRM → paid", { ...base, streamDRM: true }, "paid", false],
      ["无流 → guard", base, "guard", false],
      ["有流 → normal 可录", { ...base, hasStream: true }, "normal", true],
    ])("%s", (_name, facts, liveType, canRecord) => {
      const r = classifyRoom(facts as RoomFacts);
      expect(r.liveType).toBe(liveType);
      expect(r.canRecord).toBe(canRecord);
    });

    it("不变式：canRecord=true ⇔ liveType 为 normal 且 living", () => {
      const cases: RoomFacts[] = [
        base,
        { ...base, living: false },
        { ...base, isLocked: true },
        { ...base, isHidden: true },
        { ...base, encrypted: true },
        { ...base, encrypted: true, pwdVerified: true, hasStream: true },
        { ...base, allSpecialTypes: [203] },
        { ...base, streamDRM: true },
        { ...base, playInfoError: true },
      ];
      for (const facts of cases) {
        const r = classifyRoom(facts);
        expect(r.canRecord).toBe(r.liveType === "normal" && facts.living);
      }
    });
  });

  describe("getStream 错误文案", () => {
    it("房间未返回任何流时应提示等待重试而非引导改参数", async () => {
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [],
        playurl_info: { playurl: { g_qn_desc: [], stream: [] } },
      } as any);

      await expect(
        getStream({
          channelId: "123",
          quality: 10000,
          formatName: "auto",
          codecName: "auto",
        }),
      ).rejects.toThrow(/暂无可用视频流，稍后自动重试/);
    });

    it("参数组合命不中时应提示调整参数(含编码解码建议)", async () => {
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [],
        playurl_info: {
          playurl: {
            g_qn_desc: [{ desc: "原画", qn: 10000 }],
            stream: [
              {
                protocol_name: "http_stream",
                format: [
                  {
                    format_name: "flv",
                    codec: [
                      {
                        codec_name: "avc",
                        accept_qn: [10000],
                        current_qn: 10000,
                        base_url: "",
                        url_info: [],
                      },
                    ],
                  },
                ],
              },
            ],
          },
        },
      } as any);

      await expect(
        getStream({
          channelId: "123",
          quality: 10000,
          formatName: "fmp4_only",
          codecName: "auto",
        }),
      ).rejects.toThrow(/请尝试更换画质\/协议\/编码参数/);
    });
  });

  // describe("getStream", () => {
  //   it("应该正确返回直播流信息", async () => {
  //     const mockRoomInit = {
  //       room_id: 12345,
  //       short_id: 0,
  //       uid: 12345,
  //       live_status: 1 as LiveStatus,
  //       live_time: 1704067200,
  //       encrypted: false,
  //       is_sp: 0 as 0 | 1,
  //     };
  //     const mockLiveInfo = {
  //       current_qn: 10000,
  //       accept_qn: [10000],
  //       base_url: "/stream",
  //       sources: [
  //         {
  //           host: "https://example.com/",
  //           extra: "?key=value",
  //           name: "主线",
  //           stream_ttl: 300,
  //         },
  //       ],
  //       name: "原画",
  //     };
  //     vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);
  //     vi.mocked(getRoomPlayInfo).mockResolvedValue({
  //       uid: 12345,
  //       room_id: 12345,
  //       short_id: 0,
  //       live_status: 1 as LiveStatus,
  //       live_time: 1704067200,
  //       playurl_info: {
  //         conf_json: "{}",
  //         playurl: {
  //           g_qn_desc: [],
  //           stream: [
  //             {
  //               protocol_name: "http_stream" as const,
  //               format: [
  //                 {
  //                   format_name: "flv",
  //                   codec: [
  //                     {
  //                       codec_name: "avc",
  //                       accept_qn: [10000],
  //                       current_qn: 10000,
  //                       url_info: [
  //                         {
  //                           host: "https://example.com/",
  //                           extra: "?key=value",
  //                           stream_ttl: 300,
  //                         },
  //                       ],
  //                       base_url: "/stream",
  //                     },
  //                   ],
  //                 },
  //               ],
  //             },
  //           ],
  //         },
  //       },
  //     });
  //     const stream = await getStream({
  //       channelId: "12345",
  //       quality: 10000,
  //       formatName: "flv",
  //       codecName: "avc",
  //     });
  //     expect(stream.currentStream).toEqual({
  //       name: "原画",
  //       source: "主线",
  //       url: "https://example.com/stream?key=value",
  //     });
  //   });
  //   it("当直播间未开播时应该抛出错误", async () => {
  //     const mockRoomInit = {
  //       room_id: 12345,
  //       short_id: 0,
  //       uid: 12345,
  //       live_status: 0 as LiveStatus,
  //       live_time: 1704067200,
  //       encrypted: false,
  //       is_sp: 0 as 0 | 1,
  //     };
  //     vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);
  //     await expect(
  //       getStream({
  //         channelId: "12345",
  //         quality: 10000,
  //         formatName: "flv",
  //         codecName: "avc",
  //       }),
  //     ).rejects.toThrow("It must be called getStream when living");
  //   });
  // });
});
