import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { _send, sendByServer } from "../src/notify.js";
import type { AppConfig } from "@biliLive-tools/types";

describe("sendByServer (Server酱)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ code: 0, message: "", data: { pushid: "1" } }),
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("key 为空时抛出错误且不发起请求", async () => {
    await expect(sendByServer("标题", "内容", { key: "" })).rejects.toThrow("Server酱key不能为空");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("支持 Server酱 Max (scx-) 并保留大小写路由到 max.ft07.com", async () => {
    const key = "scx-12345-AbCdEfGhIjKlMnOpQrStUvWx";
    const res = await sendByServer("开播通知", "主播开播了", { key });

    expect(res).toEqual({ code: 0, message: "", data: { pushid: "1" } });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://12345.max.ft07.com/scx-12345-AbCdEfGhIjKlMnOpQrStUvWx.send");
    expect(init.method).toBe("POST");
    expect(init.headers["Content-Type"]).toContain("application/json");
    expect(JSON.parse(init.body)).toEqual({
      title: "开播通知",
      desp: "主播开播了",
    });
  });

  it("支持 Server酱³ (sctp) 路由到 push.ft07.com", async () => {
    const key = "sctp12345tAbCdEf";
    await sendByServer("上传完成", "视频已上传", { key });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://12345.push.ft07.com/send/sctp12345tAbCdEf.send");
    expect(init.method).toBe("POST");
    expect(init.headers["Content-Type"]).toContain("application/json");
    expect(JSON.parse(init.body)).toEqual({
      title: "上传完成",
      desp: "视频已上传",
    });
  });

  it("支持 Server酱 Turbo (SCT) 路由到 sctapi.ftqq.com", async () => {
    const key = "SCT12345TAbCdEf";
    await sendByServer("测试标题", "测试内容", { key });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://sctapi.ftqq.com/SCT12345TAbCdEf.send");
    expect(init.method).toBe("POST");
    expect(init.headers["Content-Type"]).toContain("application/json");
    expect(JSON.parse(init.body)).toEqual({
      title: "测试标题",
      desp: "测试内容",
    });
  });

  it.each(["scx-0-abc", "scx-abc-def", "scx-1-", "scx-1"])(
    "拒绝非法 scx- SendKey (%s)，不回退到 sctapi.ftqq.com 且不泄露密钥",
    async (invalidKey) => {
      let caughtError: unknown;
      try {
        await sendByServer("标题", "内容", { key: invalidKey });
      } catch (err) {
        caughtError = err;
      }

      expect(caughtError).toBeInstanceOf(Error);
      expect((caughtError as Error).message).not.toContain(invalidKey);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("_send 在 notifyType 为 server 时应等待发送并传播非法 SendKey 错误", async () => {
    const mockConfig = {
      notification: {
        setting: {
          type: "server",
          server: { key: "scx-0-abc" },
        },
      },
    } as unknown as AppConfig;

    await expect(_send("测试", "内容", mockConfig, "server")).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
