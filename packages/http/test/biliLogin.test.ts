import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebQrcodeLogin } from "@renmu/bili-api";

const mocks = vi.hoisted(() => ({ addWebUser: vi.fn(), nextId: 0 }));
vi.mock("@biliLive-tools/shared/task/bili.js", () => ({
  biliApi: { addWebUser: mocks.addWebUser },
  validateBiliupConfig: vi.fn(),
}));
vi.mock("@biliLive-tools/shared/biliLogin.js", () => import("../../shared/src/biliLogin.js"));
vi.mock("@biliLive-tools/shared/utils/index.js", () => ({
  uuid: () => `login-${++mocks.nextId}`,
  formatTitle: vi.fn(),
  formatSeasonTitle: vi.fn(),
  formatPartTitle: vi.fn(),
  formatDesc: vi.fn(),
}));

import router from "../src/routes/bili.js";

const call = async (path: string, body: Record<string, unknown> = {}) => {
  const handler = router.stack.find((layer) => layer.path === `/bili${path}`)!.stack[0];
  const ctx = { request: { body }, query: body, body: undefined as any, status: 200 };
  await handler(ctx as any, async () => {});
  return ctx;
};
const completed = {
  DedeUserID: "123",
  DedeUserID__ckMd5: "checksum",
  SESSDATA: "session%2Cvalue",
  bili_jct: "csrf",
  refresh_token: "refresh",
  expires: "1924992000",
  buvid3: "device3",
  buvid4: "device4",
};
const response = (code: 86101 | 86090 | 86038, message: string) => ({
  code: 0,
  message: "0",
  ttl: 1,
  data: { code, message, url: "", refresh_token: "", timestamp: 0 },
});

describe("biliAPI WebQrcodeLogin 路由适配", () => {
  let client: WebQrcodeLogin;
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.addWebUser.mockReset().mockResolvedValue(undefined);
    vi.spyOn(WebQrcodeLogin.prototype, "login").mockImplementation(async function () {
      client = this;
      return "https://example.com/qr";
    });
  });
  afterEach(() => {
    client?.interrupt();
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("使用库生成二维码，并将 completed 事件转换为账号保存，不返回凭据", async () => {
    const login = await call("/login");
    expect(login.body.url).toBe("https://example.com/qr");
    expect(client).toBeInstanceOf(WebQrcodeLogin);
    client.emitter.emit("completed", completed);
    await Promise.resolve();
    expect(mocks.addWebUser).toHaveBeenCalledWith(
      expect.objectContaining({
        mid: 123,
        expires: 1924992000000,
        cookie: expect.objectContaining({ buvid3: "device3", buvid4: "device4" }),
      }),
    );
    const poll = await call("/login/poll", { id: login.body.id });
    expect(poll.body).toEqual({ res: "", failReason: "", status: "completed", uid: 123 });
  });

  it.each([
    [86101, "等待扫码"],
    [86090, "已扫码，请在手机上确认"],
  ] as const)("转换扫码状态 %s", async (code, message) => {
    const login = await call("/login");
    client.emitter.emit("scan", response(code, ""));
    expect((await call("/login/poll", { id: login.body.id })).body).toMatchObject({
      status: "scan",
      res: message,
    });
  });

  it("读取内层过期错误信息", async () => {
    const login = await call("/login");
    client.emitter.emit("error", response(86038, "二维码已失效"));
    expect((await call("/login/poll", { id: login.body.id })).body).toMatchObject({
      status: "error",
      failReason: "二维码已失效",
    });
  });

  it("取消时调用库 interrupt，后续完成事件不保存账号", async () => {
    const login = await call("/login");
    const interrupt = vi.spyOn(client, "interrupt");
    await call("/login/cancel", { id: login.body.id });
    expect(interrupt).toHaveBeenCalledOnce();
    client.emitter.emit("completed", completed);
    expect(mocks.addWebUser).not.toHaveBeenCalled();
    expect((await call("/login/poll", { id: login.body.id })).body.status).toBe("error");
  });

  it("保存账号失败时返回错误状态", async () => {
    mocks.addWebUser.mockRejectedValue(new Error("保存失败"));
    const login = await call("/login");
    client.emitter.emit("completed", completed);
    await Promise.resolve();
    expect((await call("/login/poll", { id: login.body.id })).body).toMatchObject({
      status: "error",
      failReason: "保存失败",
    });
  });
});
