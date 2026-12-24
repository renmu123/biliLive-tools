import { describe, expect, it, vi } from "vitest";
import router from "../src/routes/bili.js";

const { getChapters, saveChapters } = vi.hoisted(() => ({
  getChapters: vi.fn(),
  saveChapters: vi.fn(),
}));
vi.mock("@biliLive-tools/shared/task/chapters.js", () => ({ getChapters, saveChapters }));
vi.mock("@biliLive-tools/shared/task/bili.js", () => ({}));
vi.mock("@biliLive-tools/shared/utils/index.js", () => ({}));

async function run(method: string, request: object) {
  const route = router.stack.find(
    (r) => r.path === "/bili/chapters" && r.methods.includes(method),
  )!;
  const ctx = { request } as any;
  await route.stack[0](ctx, async () => {});
  return ctx.body;
}

describe("稿件章节路由", () => {
  it("将查询参数转换为数字并保留省略的分 P", async () => {
    getChapters.mockResolvedValue({ revision: "v1" });
    expect(await run("GET", { query: { uid: "1", aid: "2" } })).toEqual({ revision: "v1" });
    expect(getChapters).toHaveBeenCalledWith({ uid: 1, aid: 2, cid: undefined });
    await run("GET", { query: { uid: "1", aid: "2", cid: "4" } });
    expect(getChapters).toHaveBeenCalledWith({ uid: 1, aid: 2, cid: 4 });
  });
  it("只转发目标、文本与版本，忽略客户端传入的规则和时长", async () => {
    const target = { uid: 1, aid: 2, cid: 4 };
    saveChapters.mockResolvedValue({ status: "verified" });
    const body = {
      ...target,
      text: "00:00 开场",
      revision: "v1",
      duration: 500,
      rules: { limit: 500 },
    };
    expect(await run("POST", { body })).toEqual({ status: "verified" });
    expect(saveChapters).toHaveBeenCalledWith(target, body.text, body.revision);
  });
});
