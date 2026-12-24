import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import type { Client } from "@renmu/bili-api";
import { createClient } from "./bili.js";
import {
  parseChapters,
  type Chapter,
  type ChapterPage,
  type ChapterSaveResult,
} from "../utils/chapters.js";

type Target = { uid: number; aid: number; cid?: number };
type RuleResponse = { chapters: ChapterPage["rules"] };
type Catalog = { catalog: { type: number; cards: Chapter[] }[] | null } | null;
const CHAPTER_CARD_TYPE = 2;
const origin = "https://member.bilibili.com";
const base = origin + "/x/web/";
const options = {
  timeout: 15000,
  maxRedirects: 0,
  headers: { Origin: origin, Referer: origin + "/" },
};
const submitting = new Set<number>();

function isPositiveInteger(value: number) {
  return Number.isSafeInteger(value) && value > 0;
}

// bili-api 的原始异常可能带有认证请求头，不能直接交给 HTTP 日志。
function readFailed(): never {
  throw new Error("无法读取创作中心数据，请检查账号和稿件");
}

async function readCards(
  platform: Client["platform"],
  aid: number,
  cid: number,
): Promise<Chapter[]> {
  const data = await platform.request
    .get<unknown, Catalog>(base + "allcards", {
      ...options,
      params: { aid, cid },
    })
    .catch(readFailed);
  // 创作中心用 null 表示空目录。未知格式不能当作空目录，否则可能覆盖已有章节。
  if (data === null || data?.catalog === null) return [];
  if (!Array.isArray(data?.catalog)) throw new Error("无法识别章节目录");
  const groups = data.catalog.filter((group) => Number(group.type) === CHAPTER_CARD_TYPE);
  if (!groups.length) return [];
  if (groups.length > 1 || !Array.isArray(groups[0].cards)) throw new Error("无法识别已有章节");
  return groups[0].cards.map(({ from, to, content }) => {
    if (!Number.isInteger(from) || !Number.isInteger(to) || typeof content !== "string")
      throw new Error("已有章节格式异常");
    return { from, to, content };
  });
}

// 版本绑定投稿账号和分 P，防止旧草稿覆盖其他目标或新编辑的章节。
function revisionFor(uid: number, page: Pick<ChapterPage, "aid" | "cid" | "duration" | "cards">) {
  const { aid, cid, duration, cards } = page;
  return createHash("sha256")
    .update(JSON.stringify([uid, aid, cid, duration, cards]))
    .digest("hex");
}

async function loadChapters({ uid, aid, cid }: Target) {
  if (!isPositiveInteger(uid) || !isPositiveInteger(aid)) throw new Error("账号或稿件参数错误");
  const { auth, platform } = await createClient(uid).catch(readFailed);
  const csrf = auth.cookieObj?.bili_jct;
  if (!csrf || Number(auth.uid) !== uid || Number(auth.cookieObj.DedeUserID) !== uid)
    throw new Error("请重新登录投稿账号");
  const { archive, videos } = await platform.getArchive({ aid }).catch(readFailed);
  if (Number(archive.aid) !== aid || archive.state !== 0)
    throw new Error("请选择当前账号已过审的稿件");

  const parts = videos.map((v) => ({
    cid: Number(v.cid),
    title: v.title,
    duration: Number(v.duration),
  }));
  const part = cid === undefined ? parts[0] : parts.find((p) => p.cid === cid);
  if (!part || !isPositiveInteger(part.cid) || !isPositiveInteger(part.duration))
    throw new Error("找不到有效分 P");

  const params = { aid, bvid: archive.bvid, cid: part.cid };
  const [data, cards] = await Promise.all([
    platform.request
      .get<unknown, RuleResponse>(base + "viewpoint/rule", { ...options, params })
      .catch(readFailed),
    readCards(platform, aid, part.cid),
  ]);
  const { limit, stay, first_min_duration = 0 } = data?.chapters ?? {};
  if (
    !isPositiveInteger(limit) ||
    ![stay, first_min_duration].every((n) => Number.isInteger(n) && n >= 0)
  ) {
    throw new Error("无法获取章节限制");
  }
  const partData = { ...params, duration: part.duration, cards };
  const page: ChapterPage = {
    ...partData,
    title: archive.title,
    parts,
    rules: { limit, stay, first_min_duration },
    revision: revisionFor(uid, partData),
  };
  return { page, platform, csrf };
}

export async function getChapters(target: Target) {
  return (await loadChapters(target)).page;
}

export async function saveChapters(
  target: Required<Target>,
  text: string,
  revision: string,
): Promise<ChapterSaveResult> {
  const { aid, cid } = target;
  if (!isPositiveInteger(cid) || !revision) throw new Error("请先选择分 P 并读取章节");
  if (submitting.has(cid)) throw new Error("该分 P 正在提交章节");
  submitting.add(cid);
  try {
    const { page, platform, csrf } = await loadChapters(target);
    if (page.revision !== revision) throw new Error("章节或分 P 已变化，请刷新后核对");
    const cards = JSON.stringify(parseChapters(text, page));
    if (cards === JSON.stringify(page.cards)) return { status: "unchanged", page };

    const form = new URLSearchParams({
      aid: String(aid),
      cid: String(cid),
      type: String(CHAPTER_CARD_TYPE),
      permanent: "0",
      cards,
      csrf,
    });
    await platform.request.post(base + "card/submit", form, options).catch(() => {
      throw new Error("无法确认提交结果，请先重新读取章节");
    });
    // 提交不可重复执行，只重试回读。
    for (const ms of [500, 1500, 3000]) {
      await delay(ms);
      const current = await readCards(platform, aid, cid).catch(() => null);
      if (current && JSON.stringify(current) === cards) {
        page.cards = current;
        page.revision = revisionFor(target.uid, page);
        return { status: "verified", page };
      }
    }
    return { status: "pending" };
  } finally {
    submitting.delete(cid);
  }
}
