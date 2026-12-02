import { commonApi, recordHistoryApi } from "@renderer/apis";
import { replaceExtName } from "@renderer/utils";
import type { RecorderAPI } from "@biliLive-tools/http/types/recorder.js";

export type MergeSession = RecorderAPI["queryStreamerDetail"]["Resp"]["data"][number];

export interface SessionMergeFile {
  videoPath: string;
  danmakuPath: string;
}

export async function prepareSessionMergeFiles(
  clips: MergeSession["clips"],
  mergeXml: boolean,
): Promise<SessionMergeFile[]> {
  if (clips.length < 2) {
    throw new Error(clips.length === 1 ? "只有一个视频，无需合并" : "暂无视频可合并");
  }

  const sortedClips = [...clips].sort(
    (a, b) => a.record_start_time - b.record_start_time || a.id - b.id,
  );
  const files: SessionMergeFile[] = [];
  const seen = new Set<string>();
  for (const clip of sortedClips) {
    let videoPath: string;
    try {
      // 通过历史记录接口解析实际路径，兼容录制后由 FLV 转为 MP4 的文件。
      videoPath = (await recordHistoryApi.getFileInfo(clip.id)).videoFilePath;
    } catch {
      throw new Error(
        `无法读取片段「${clip.video_file || clip.title || clip.id}」，请检查视频文件是否存在`,
      );
    }
    if (seen.has(videoPath)) continue;
    seen.add(videoPath);

    // 播放接口优先返回 ASS；合并必须使用对应的 XML。
    const danmakuPath = replaceExtName(videoPath, ".xml");
    if (mergeXml && !(await commonApi.fileExists(danmakuPath))) {
      throw new Error(
        `缺少弹幕文件：${danmakuPath}。请补齐 XML 文件，或取消勾选「合并弹幕」后重试`,
      );
    }
    files.push({ videoPath, danmakuPath });
  }
  if (files.length < 2) {
    throw new Error("只有一个视频，无需合并");
  }
  return files;
}
