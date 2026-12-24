import axios, { type AxiosAdapter } from "axios";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.restoreAllMocks());

it("批量查询 B 站开播状态时携带直播站点请求头", async () => {
  const adapter = vi.fn<AxiosAdapter>(async (config) => ({
    config,
    status: 200,
    statusText: "OK",
    headers: {},
    data: {
      code: 0,
      data: { by_room_ids: { 42062: { live_status: 1 }, 91228: { live_status: 0 } } },
    },
  }));
  const create = axios.create;
  vi.spyOn(axios, "create").mockImplementation((options) => create({ ...options, adapter }));
  const { getBiliStatusInfoByRoomIds } = await import("../src/api.js");

  await expect(getBiliStatusInfoByRoomIds([42062, 91228])).resolves.toEqual({
    42062: true,
    91228: false,
  });
  expect(adapter.mock.calls[0][0].headers).toMatchObject({
    Referer: "https://live.bilibili.com/",
    Origin: "https://live.bilibili.com",
  });
});
