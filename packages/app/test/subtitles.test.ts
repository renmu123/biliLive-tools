import { createPinia, setActivePinia } from "pinia";
import SrtParser from "srt-parser-2";
import { expect, it } from "vitest";
import { useSubtitles } from "../src/renderer/src/stores/subtitles";

it("片段字幕裁剪到本段，跨界的全局字幕保留段外部分", () => {
  setActivePinia(createPinia());
  const store = useSubtitles();
  store.setGlobal("1\n00:00:09,000 --> 00:00:21,000\n全局\n");
  store.setForSegment(
    "clip",
    `1
00:00:09,000 --> 00:00:11,000
跨起点

2
00:00:19,000 --> 00:00:21,000
跨终点
`,
  );
  const result = store.getCombinedForSegments([{ id: "clip", start: 10.125, end: 20 }]);
  const lines = new SrtParser().fromSrt(result);
  expect(lines.map((line) => [line.startSeconds, line.endSeconds, line.text])).toEqual([
    [9, 10.125, "全局"],
    [10.125, 11, "跨起点"],
    [19, 20, "跨终点"],
    [20, 21, "全局"],
  ]);
});
