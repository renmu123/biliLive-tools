import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  getStrictStream,
  getLiveStatus,
  getInfo,
  getStream,
  resetAvatarCache,
} from "../src/stream";
import {
  getRoomInit,
  getRoomPlayInfo,
  getRoomBaseInfoRaw,
  getAnchorInRoom,
  LiveStatus,
} from "../src/bilibili_api";
import { resetBatchBackoffState } from "../src/room-status";
import { utils } from "@bililive-tools/manager";

// Mock API 调用(room-status.ts 未 mock，其退避/降级逻辑以真实代码跑在 mock 依赖上)
vi.mock("../src/bilibili_api", () => ({
  getRoomInit: vi.fn(),
  getRoomPlayInfo: vi.fn(),
  getRoomBaseInfoRaw: vi.fn(),
  getAnchorInRoom: vi.fn(),
}));

describe("stream.ts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // getRoomBaseInfoList 的批量退避状态是模块级的，防止用例间泄漏
    resetBatchBackoffState();
    // 头像缓存同为模块级，防止用例间泄漏
    resetAvatarCache();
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

    it("批量接口失败(风控)时应记录退避窗口并降级 room_init", async () => {
      const mockRoomInit = {
        room_id: 12345,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 0 as 0 | 1,
      };

      vi.mocked(getRoomBaseInfoRaw).mockRejectedValue(new Error("Unexpected resp, code 412"));
      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);

      const status = await getLiveStatus("12345");

      // 降级 room_init 单查，开播检测不中断
      expect(getRoomInit).toHaveBeenCalledWith(12345);
      expect(status.living).toBe(true);
      // 退避窗口生效：窗口内的下一次查询不再打批量接口
      expect(getRoomBaseInfoRaw).toHaveBeenCalledTimes(1);
      await getLiveStatus("12345");
      expect(getRoomBaseInfoRaw).toHaveBeenCalledTimes(1);
      expect(getRoomInit).toHaveBeenCalledTimes(2);
    });
  });

  describe("getInfo", () => {
    beforeEach(() => {
      vi.mocked(getMasterInfo).mockResolvedValue({
        info: { uname: "test_user", face: "avatar_url" },
        exp: { level: 1 },
        follower_num: 0,
        medal_name: "",
      });
    });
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

    it("批量接口失败(风控)时应降级 room_init 单查，getInfo 不中断", async () => {
      const mockRoomInit = {
        room_id: 67890,
        short_id: 0,
        uid: 12345,
        live_status: 1 as LiveStatus,
        live_time: 1704067200,
        encrypted: false,
        is_sp: 0 as 0 | 1,
        special_type: 0,
      };

      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInit);
      vi.mocked(getRoomBaseInfoRaw).mockRejectedValue(new Error("Unexpected resp, code 412"));
      vi.mocked(getAnchorInRoom).mockResolvedValue({
        info: { uname: "test_user", face: "avatar_url" },
      });
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [],
        playurl_info: { playurl: { stream: [{}] } },
      } as any);

      const info = await getInfo("67890");

      // 批量失败 → 防腐层降级 room_init 单查
      expect(getRoomBaseInfoRaw).toHaveBeenCalledWith([67890]);
      expect(getRoomInit).toHaveBeenCalledWith(67890);
      expect(info.living).toBe(true);
      // 基础字段缺失时置空，主播名/头像仍由 getAnchorInRoom 补全
      expect(info.owner).toBe("test_user");
      expect(info.avatar).toBe("avatar_url");
      expect(info.title).toBe("");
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

    const mockRoomInitForCharge = {
      room_id: 99999,
      short_id: 0,
      uid: 12345,
      live_status: 1 as LiveStatus,
      live_time: 1704067200,
      encrypted: false,
      is_sp: 0 as 0 | 1,
      special_type: 0,
    };

    beforeEach(() => {
      vi.mocked(getAnchorInRoom).mockResolvedValue({
        info: { uname: "charge_user", face: "avatar_url" },
      });
    });

    it("充电直播(is_sp=1 或 special_type=1)应判 paid 且不可录制", async () => {
      vi.mocked(getRoomInit).mockResolvedValue({
        ...mockRoomInitForCharge,
        is_sp: 1 as 0 | 1,
        special_type: 1,
      });
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [],
        playurl_info: { playurl: { stream: [{}] } },
      } as any);

      const info = await getInfo("99999");
      expect(info.isCharge).toBe(true);
      expect(info.liveType).toBe("paid");
      expect(info.canRecord).toBe(false);
      expect(info.living).toBe(true);
    });

    it("DRM 直播(all_special_types 含 203)应判 paid 且不可录制", async () => {
      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInitForCharge);
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);
      vi.mocked(getRoomPlayInfo).mockResolvedValue({
        all_special_types: [50, 203],
        playurl_info: { playurl: { stream: [{}] } },
      } as any);

      const info = await getInfo("99999");
      expect(info.liveType).toBe("paid");
      expect(info.canRecord).toBe(false);
    });

    it("权限专属直播(取流接口正常返回但无可用流)应判 guard 且不可录制", async () => {
      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInitForCharge);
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
      vi.mocked(getRoomInit).mockResolvedValue(mockRoomInitForCharge);
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);
      // 网络/瞬时错误：不应臆断为权限受限
      vi.mocked(getRoomPlayInfo).mockRejectedValue(new Error("network error"));

      const info = await getInfo("99999");
      expect(info.liveType).toBe("normal");
      expect(info.canRecord).toBe(true);
    });

    it("密码加密房(encrypted=true)应判 password 且不调取流接口", async () => {
      vi.mocked(getRoomInit).mockResolvedValue({ ...mockRoomInitForCharge, encrypted: true });
      vi.mocked(getRoomBaseInfoRaw).mockResolvedValue(mockChargeRoomBaseInfoRaw as any);
      vi.mocked(getRoomPlayInfo).mockResolvedValue({} as any);

      const info = await getInfo("99999");
      expect(info.liveType).toBe("password");
      expect(info.canRecord).toBe(false);
      expect(info.living).toBe(true);
      // 加密房直接短路，不应调用取流接口
      expect(getRoomPlayInfo).not.toHaveBeenCalled();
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
