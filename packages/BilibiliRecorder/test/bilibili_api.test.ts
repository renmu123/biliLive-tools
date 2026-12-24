import axios, { type AxiosAdapter } from "axios";
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => vi.restoreAllMocks());

it("检查直播状态和获取播放信息时均携带直播站点请求头", async () => {
  const adapter = vi.fn<AxiosAdapter>(async (config) => ({
    config,
    status: 200,
    statusText: "OK",
    headers: {},
    data: { code: 0, data: { by_room_ids: {} } },
  }));
  const create = axios.create;
  vi.spyOn(axios, "create").mockImplementation((options) => create({ ...options, adapter }));
  const { getRoomBaseInfo, getRoomInit, getRoomPlayInfo } = await import("../src/bilibili_api.js");

  await getRoomBaseInfo(42062);
  await getRoomInit(42062);
  await getRoomPlayInfo(42062, { cookie: "SESSDATA=test" });

  expect(adapter).toHaveBeenCalledTimes(3);
  for (const [config] of adapter.mock.calls) {
    expect(config.headers).toMatchObject({
      Referer: "https://live.bilibili.com/",
      Origin: "https://live.bilibili.com",
    });
  }
  expect(adapter.mock.calls[2][0].headers.get("Cookie")).toBe("SESSDATA=test");
});
