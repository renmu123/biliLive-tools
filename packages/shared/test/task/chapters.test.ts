import { beforeEach, describe, expect, it, vi } from "vitest";
import { chapterText, parseChapters } from "../../src/utils/chapters.js";
import { getChapters, saveChapters } from "../../src/task/chapters.js";

const { get, post, detail } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), detail: vi.fn() }));

vi.mock("node:timers/promises", () => ({ setTimeout: async () => {} }));
vi.mock("../../src/task/bili.js", () => ({
  createClient: async () => ({
    auth: { uid: 1, cookieObj: { bili_jct: "test", DedeUserID: "1" } },
    platform: { getArchive: detail, request: { get, post } },
  }),
}));

const rules = { limit: 10, stay: 5, first_min_duration: 1 };
const page = { duration: 11268, rules };
const input = "00:00 开场\n03:05:28 下播闲聊";
const cards = [
  { from: 0, to: 11128, content: "开场" },
  { from: 11128, to: 11268, content: "下播闲聊" },
];

describe("章节文本", () => {
  it("支持 BOM、空行、两种时间和超过一小时的录像", () => {
    expect(parseChapters("\ufeff00:00 开场\r\n\r\n03:05:28 下播闲聊", page)).toEqual(cards);
    expect(parseChapters(chapterText(cards), page)).toEqual(cards);
  });
  it.each([
    "",
    "00:01 A",
    "00:00 A\n00:00 B",
    "00:00 A\n00:60 B",
    "00:00 A\n00:04 B",
    "00:00 A\n03:07:44 B",
    "00:00 A\n03:07:48 B",
    "00:00 A\n00:10 B\n00:05 C",
    "00:00 ",
  ])("拒绝无效章节 %s", (text) => {
    expect(() => parseChapters(text, page)).toThrow();
  });
  it("使用当前分 P 的平台规则", () => {
    expect(() => parseChapters(input, { ...page, rules: { ...rules, limit: 1 } })).toThrow(/最多/);
    expect(() => parseChapters("00:00 A", { duration: 59, rules })).toThrow(/视频时长/);
  });
});

const target = { uid: 1, aid: 2, cid: 4 };
const archive = {
  archive: { aid: 2, bvid: "BVtest", state: 0, title: "录像" },
  videos: [
    { cid: 3, duration: 80, title: "P1" },
    { cid: 4, duration: 11268, title: "P2" },
  ],
};
describe("按分 P 管理章节", () => {
  let stored: unknown;
  beforeEach(() => {
    vi.resetAllMocks();
    stored = null;
    detail.mockResolvedValue(archive);
    get.mockImplementation(async (path) =>
      path.endsWith("/viewpoint/rule") ? { chapters: rules } : stored,
    );
    post.mockResolvedValue(null);
  });
  it("只提交目标分 P，回读忽略其他卡片，不重复写入", async () => {
    const before = await getChapters(target);
    expect(before.cards).toEqual([]);
    post.mockImplementationOnce(async () => {
      stored = {
        catalog: [
          { type: 1, cards: [] },
          { type: 2, cards },
        ],
      };
    });
    const result = await saveChapters(target, input, before.revision);
    const after = await getChapters(target);
    expect(result).toEqual({ status: "verified", page: after });
    expect(post.mock.calls[0][0]).toBe("https://member.bilibili.com/x/web/card/submit");
    expect(Object.fromEntries(post.mock.calls[0][1])).toEqual({
      aid: "2",
      cid: "4",
      type: "2",
      permanent: "0",
      csrf: "test",
      cards: JSON.stringify(cards),
    });
    expect((await saveChapters(target, input, after.revision)).status).toBe("unchanged");
    expect(post).toHaveBeenCalledTimes(1);
  });
  it("平台延迟更新时只重试读取，不重复提交", async () => {
    const { revision } = await getChapters(target);
    post.mockImplementationOnce(async () => {
      stored = { catalog: [{ type: 2, cards }] };
      get.mockResolvedValueOnce({ catalog: null });
    });
    const result = await saveChapters(target, input, revision);
    expect(result.status).toBe("verified");
    expect(post).toHaveBeenCalledTimes(1);
  });
  it("拒绝未知分 P、切换目标与过期版本", async () => {
    const { revision } = await getChapters(target);
    await expect(saveChapters({ ...target, cid: 9 }, input, revision)).rejects.toThrow(/分 P/);
    await expect(saveChapters({ ...target, cid: 3 }, input, revision)).rejects.toThrow(/变化/);
    stored = { catalog: [{ type: 2, cards }] };
    await expect(saveChapters(target, input, revision)).rejects.toThrow(/变化/);
    expect(post).not.toHaveBeenCalled();
  });
  it("拒绝异常响应及未过审稿件", async () => {
    stored = {};
    await expect(getChapters(target)).rejects.toThrow(/目录/);
    detail.mockResolvedValueOnce({ ...archive, archive: { aid: 2, state: -30 } });
    await expect(getChapters(target)).rejects.toThrow(/过审/);
  });
  it("回读延迟和并发提交都不会重复写入", async () => {
    const { revision } = await getChapters(target);
    const first = saveChapters(target, input, revision);
    await expect(saveChapters(target, input, revision)).rejects.toThrow(/正在提交/);
    expect((await first).status).toBe("pending");
    expect(post).toHaveBeenCalledTimes(1);
  });
  it("稿件详情错误不向日志传递认证请求", async () => {
    detail.mockRejectedValueOnce(new Error("Cookie: session"));
    await expect(getChapters(target)).rejects.toThrow(/^无法读取创作中心数据，请检查账号和稿件$/);
  });
  it("网络错误不暴露请求头，不重试提交", async () => {
    const { revision } = await getChapters(target);
    post.mockRejectedValueOnce(new Error("Cookie: session"));
    await expect(saveChapters(target, input, revision)).rejects.toThrow(
      /^无法确认提交结果，请先重新读取章节$/,
    );
    expect(post).toHaveBeenCalledTimes(1);
  });
});
