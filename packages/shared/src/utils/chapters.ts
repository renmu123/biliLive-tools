// 编辑器和服务端共用，保持浏览器兼容。
export interface Chapter {
  from: number;
  to: number;
  content: string;
}

export interface ChapterPage {
  aid: number;
  bvid: string;
  title: string;
  cid: number;
  parts: { cid: number; title: string; duration: number }[];
  duration: number;
  rules: { limit: number; stay: number; first_min_duration: number };
  cards: Chapter[];
  revision: string;
}

export type ChapterSaveResult =
  | { status: "verified" | "unchanged"; page: ChapterPage }
  | { status: "pending" };

export function chapterTime(seconds: number) {
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
}

export function chapterText(cards: Chapter[]) {
  return cards.map((card) => chapterTime(card.from) + " " + card.content).join("\n");
}

export function parseChapters(
  text: string,
  { duration, rules }: Pick<ChapterPage, "duration" | "rules">,
): Chapter[] {
  if (typeof text !== "string" || !text.trim())
    throw new Error("请填写章节，空文本不会清空已有章节");
  // 平台的最低视频时长用分钟表示，分 P 时长和每章最短停留时间均为秒。
  if (duration < rules.first_min_duration * 60) throw new Error("视频时长未达到章节要求");
  const cards: Chapter[] = [];
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line) continue;
    const match = /^(\d+:[0-5]\d(?::[0-5]\d)?)\s+(.+)$/.exec(line);
    if (!match) throw new Error(`第 ${i + 1} 行需要时间和标题，例如 00:00 开场`);
    const [, stamp, content] = match;
    const from = stamp.split(":").reduce((total, part) => total * 60 + Number(part), 0);
    if (from >= duration) throw new Error(`第 ${i + 1} 行超出分 P 时长`);
    const prev = cards.at(-1);
    if (prev) {
      if (prev.from >= from) throw new Error(`第 ${i + 1} 行时间必须晚于上一章`);
      prev.to = from;
    } else if (from !== 0) {
      throw new Error("第一章必须从 00:00 开始");
    }
    cards.push({ from, to: duration, content });
  }
  if (cards.length > rules.limit) throw new Error(`最多允许 ${rules.limit} 章`);
  const short = cards.find((c) => c.to - c.from < rules.stay);
  if (short) throw new Error(`「${short.content}」不足 ${rules.stay} 秒`);
  return cards;
}
