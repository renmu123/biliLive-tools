import fs from "fs-extra";
import Router from "@koa/router";
import { songRecognize } from "@biliLive-tools/shared/musicDetector/index.js";
import { subtitleRecognize } from "@biliLive-tools/shared/musicDetector/subtitle.js";
import { getTempPath, uuid } from "@biliLive-tools/shared/utils/index.js";
import log from "@biliLive-tools/shared/utils/log.js";
import { addExtractAudioTask } from "@biliLive-tools/shared/task/video.js";
import { appConfig } from "@biliLive-tools/shared/config.js";
import type { SongRecognizeMode } from "@biliLive-tools/types";

const router = new Router({
  prefix: "/ai",
});

// router.post("/asr", async (ctx) => {
//   const data = ctx.request.body as {
//     file: string;
//     vendorId: string;
//     model: string;
//   };
//   const result = await asrRecognize(data.file, { vendorId: data.vendorId, model: data.model });

//   ctx.body = result;
// });

// router.post("/llm", async (ctx) => {
//   const data = ctx.request.body as {
//     message: string;
//     systemPrompt?: string;
//     enableSearch?: boolean;
//     jsonResponse?: boolean;
//     stream?: boolean;
//   };
//   const result = await llm(data.message, data.systemPrompt, {
//     enableSearch: data.enableSearch,
//     key: undefined,
//     jsonResponse: data.jsonResponse,
//     stream: data.stream,
//   });
//   ctx.body = result;
// });

router.post("/song-recognize", async (ctx) => {
  const data = ctx.request.body as {
    // file - 完整视频文件路径
    file: string;
    // startTime - 提取音频的开始时间，单位秒
    startTime: number;
    // endTime - 提取音频的结束时间，单位秒
    endTime: number;
    // mode - name 仅识别歌名，lyrics 识别歌名和歌词
    mode?: SongRecognizeMode;
  };
  if (!data.file || data.startTime == null || data.endTime == null) {
    ctx.status = 400;
    ctx.body = {
      error: "参数错误，必须包含 file、startTime 和 endTime 字段",
    };
    return;
  }
  const mode = data.mode ?? "name";
  if (mode !== "name" && mode !== "lyrics") {
    ctx.status = 400;
    ctx.body = { error: "参数错误，mode 必须为 name 或 lyrics" };
    return;
  }

  const cachePath = getTempPath();
  const fileName = `${uuid()}.mp3`;
  const task = await addExtractAudioTask(data.file, fileName, {
    startTime: data.startTime,
    endTime: data.endTime,
    saveType: 2,
    savePath: cachePath,
    autoRun: true,
    addQueue: false,
    format: "libmp3lame",
    audioBitrate: "192k",
  });
  const outputFile: string = await new Promise((resolve, reject) => {
    task.on("task-end", () => {
      resolve(task.output as string);
    });
    task.on("task-error", (err) => {
      reject(err);
    });
  });

  try {
    ctx.body = (await songRecognize(outputFile, data.startTime, mode)) || {};
  } finally {
    // 清理临时音频文件
    await fs.remove(outputFile);
  }
});

router.post("/subtitle", async (ctx) => {
  const data = ctx.request.body as {
    // file - 完整视频文件路径
    file: string;
    // modelId - AI 模型 ID
    modelId?: string;
    // startTime - 开始时间，单位秒
    startTime?: number;
    // endTime - 结束时间，单位秒
    endTime?: number;
    // offset - 时间偏移量，单位秒
    offset?: number;
    // song - 是否为音乐识别
    song?: boolean;
  };

  if (!data.file) {
    ctx.status = 400;
    ctx.body = {
      error: "参数错误，必须包含 file 字段",
    };
    return;
  }
  let asrModelId = data.modelId;

  if (!asrModelId) {
    const config = appConfig.get("ai") || {};
    asrModelId = config.subtitleRecognize.modelId;
  }
  if (!asrModelId) {
    throw new Error("请先在配置中设置字幕识别ASR模型");
  }

  let tempAudioFile: string | undefined;
  try {
    // 如果指定了时间范围，需要先提取音频片段
    if (data.startTime != null && data.endTime != null) {
      const cachePath = getTempPath();
      const fileName = `${uuid()}.mp3`;
      const task = await addExtractAudioTask(data.file, fileName, {
        startTime: data.startTime,
        endTime: data.endTime,
        saveType: 2,
        savePath: cachePath,
        autoRun: true,
        addQueue: false,
        format: "libmp3lame",
        audioBitrate: "192k",
      });

      if (!task.output || task.output === data.file) {
        throw new Error("提取音频的临时文件路径无效");
      }
      // 提取失败时也可能留下不完整的 MP3。
      tempAudioFile = task.output;
      await new Promise<void>((resolve, reject) => {
        task.on("task-end", () => resolve());
        task.on("task-error", ({ error }) => reject(new Error(error)));
        task.on("task-cancel", () => reject(new Error("音频提取已取消")));
      });
    }

    const srt = await subtitleRecognize(tempAudioFile ?? data.file, asrModelId, {
      offset: data.offset,
      disableCache: true,
      song: data.song,
    });

    ctx.body = {
      srt,
    };
  } catch (error: any) {
    ctx.status = 500;
    ctx.body = {
      error: error.message || "字幕识别失败",
    };
  } finally {
    if (tempAudioFile) {
      try {
        await fs.remove(tempAudioFile);
      } catch (error) {
        log.warn("清理字幕识别临时音频失败", tempAudioFile, error);
      }
    }
  }
});

export default router;
