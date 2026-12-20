import { HttpClient } from "@bililive-tools/stream-get";
import { afterEach, describe, expect, it, vi } from "vitest";

import { provider } from "../src/index.js";

const roomId = "570591759679662657";
const channelId = "69273e70000000003700650c";

function createRecorder(uid: string) {
  return provider.createRecorder({
    channelId,
    uid,
    quality: 0,
    streamPriorities: [],
    sourcePriorities: [],
  });
}

async function verifyPlayback(recorder: ReturnType<typeof createRecorder>) {
  const get = vi.spyOn(HttpClient.prototype, "get").mockResolvedValue({
    success: true,
    data: { room_info: { room_id: roomId, status: 2, room_title: "直播中" } },
  });

  const info = await recorder.getLiveInfo();
  const stream = await recorder.getStream();

  expect(info.channelId).toBe(channelId);
  expect(get.mock.calls.map(([url]) => new URL(url).searchParams.get("room_id"))).toEqual([
    roomId,
    roomId,
  ]);
  expect(stream.url).toContain(`/${roomId}.flv`);
}

describe("小红书观看直播", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([`${roomId}-`, `${roomId}-red123`, roomId])(
    "配置 uid 为 %s 时只用房间号查询直播信息和播放地址",
    (uid) => verifyPlayback(createRecorder(uid)),
  );

  it("缓存的 liveId 与配置不一致时，观看直播仍使用 uid 中的房间号", async () => {
    const recorder = createRecorder(`${roomId}-red123`);
    recorder.liveInfo = {
      living: true,
      liveId: "123456",
      title: "直播中",
      owner: "主播",
      avatar: "",
      cover: "",
      liveStartTime: new Date(),
      recordStartTime: new Date(),
    };

    await verifyPlayback(recorder);
  });

  it("不将主播 ID 当作房间号发给小红书", async () => {
    const get = vi.spyOn(HttpClient.prototype, "get").mockResolvedValue({});
    await expect(createRecorder(channelId).getStream()).rejects.toThrow("小红书直播间 ID 无效");
    expect(get).not.toHaveBeenCalled();
  });

  it("获取播放地址时已下播，提示没有可用的流", async () => {
    vi.spyOn(HttpClient.prototype, "get").mockResolvedValue({
      success: true,
      data: { room_info: { room_id: roomId, status: 1 } },
    });
    await expect(createRecorder(`${roomId}-`).getStream()).rejects.toThrow("没有可用的流");
  });
});
