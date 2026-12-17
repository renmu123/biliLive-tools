import path from "node:path";
import fs from "fs-extra";
import Router from "@koa/router";
import { parseSync, stringifySync, type NodeList } from "subtitle";

import {
  handleStartTask,
  handlePauseTask,
  handleResumeTask,
  handleKillTask,
  hanldeInterruptTask,
  handleListTask,
  handleRemoveTask,
  handleQueryTask,
  taskQueue,
  handleRestartTask,
} from "@biliLive-tools/shared/task/task.js";
import { convertXml2Ass } from "@biliLive-tools/shared/task/danmu.js";
import {
  mergeVideos,
  VideoMergeOutputConflictError,
  transcode,
  burn,
  readVideoMeta,
  cut,
  checkMergeVideos,
} from "@biliLive-tools/shared/task/video.js";
import { biliApi, validateBiliupConfig } from "@biliLive-tools/shared/task/bili.js";
import log from "@biliLive-tools/shared/utils/log.js";
import {
  trashItem,
  parseSavePath,
  uuid,
  getTempPath,
  timemarkToSeconds,
} from "@biliLive-tools/shared/utils/index.js";
import {
  testVirtualRecordConfig,
  executeVirtualRecordConfig,
} from "@biliLive-tools/shared/task/virtualRecord.js";
import { flvRepair } from "@biliLive-tools/shared/task/flvRepair.js";
import { generateWaveformData } from "@biliLive-tools/shared/task/audiowaveform.js";
import { musicDetect } from "@biliLive-tools/shared/musicDetector/index.js";
import { fileCache, appConfig } from "../index.js";

import type { DanmuPreset, DanmaOptions } from "@biliLive-tools/types";
import type { MusicDetectionConfig as DetectionConfig } from "@biliLive-tools/types/musicDetection.js";

const router = new Router({
  prefix: "/task",
});

const getSingleQueryValue = (value: string | string[] | undefined) => {
  if (Array.isArray(value)) {
    return value[0];
  }
  return value;
};

router.get("/", async (ctx) => {
  const type = getSingleQueryValue(ctx.request.query.type);
  const status = getSingleQueryValue(ctx.request.query.status);
  const page = getSingleQueryValue(ctx.request.query.page);
  const pageSize = getSingleQueryValue(ctx.request.query.pageSize);
  let data = handleListTask();
  if (type) {
    data = data.filter((item) => item.type === type);
  }
  if (status) {
    data = data.filter((item) => item.status === status);
  }

  const currentPage = page ? Number(page) : 1;
  const currentPageSize = pageSize ? Number(pageSize) : data.length || 1;
  if (!Number.isInteger(currentPage) || currentPage < 1) {
    ctx.status = 400;
    ctx.body = "page must be a positive integer";
    return;
  }
  if (!Number.isInteger(currentPageSize) || currentPageSize < 1) {
    ctx.status = 400;
    ctx.body = "pageSize must be a positive integer";
    return;
  }

  const total = data.length;
  const start = (currentPage - 1) * currentPageSize;
  const list = data.slice(start, start + currentPageSize);

  ctx.body = {
    list,
    runningTaskNum: data.filter((item) => item.status === "running").length,
    pagination: {
      total,
      page: currentPage,
      pageSize: currentPageSize,
    },
  };
});

router.get("/:id", async (ctx) => {
  const { id } = ctx.params;
  ctx.body = handleQueryTask(id);
});

router.post("/:id/pause", async (ctx) => {
  const { id } = ctx.params;
  console.log(id);
  handlePauseTask(id);
  ctx.body = { code: 0 };
});

router.post("/:id/resume", async (ctx) => {
  const { id } = ctx.params;
  handleResumeTask(id);
  ctx.body = { code: 0 };
});

router.post("/:id/kill", async (ctx) => {
  const { id } = ctx.params;
  handleKillTask(id);
  ctx.body = { code: 0 };
});

router.post("/:id/interrupt", async (ctx) => {
  const { id } = ctx.params;
  hanldeInterruptTask(id);
  ctx.body = { code: 0 };
});

router.post("/:id/removeRecord", async (ctx) => {
  const { id } = ctx.params;
  handleRemoveTask(id);
  ctx.body = { code: 0 };
});

router.post("/:id/restart", async (ctx) => {
  const { id } = ctx.params;
  handleRestartTask(id);
  ctx.body = { code: 0 };
});

router.post("/:id/removeFile", async (ctx) => {
  const { id } = ctx.params;
  const task = taskQueue.queryTask(id);
  if (!task) {
    throw new Error("任务不存在");
  }
  if (task.status !== "completed" && task.status !== "error") {
    throw new Error("任务状态错误");
  }
  if (task.type !== "ffmpeg") {
    throw new Error("不支持的任务");
  }
  if (task.output && !(await fs.pathExists(task?.output))) {
    throw new Error("文件不存在");
  }

  await trashItem(task.output!);
  ctx.body = { code: 0 };
});

router.post("/:id/start", async (ctx) => {
  const { id } = ctx.params;
  handleStartTask(id);
  ctx.body = { code: 0 };
});

router.post("/removeBatch", async (ctx) => {
  const { ids } = ctx.request.body as { ids: string[] };
  ids.forEach((id) => handleRemoveTask(id));
  ctx.body = { code: 0 };
});

router.post("/videoMeta", async (ctx) => {
  const { file } = ctx.request.body as { file: string };
  console.log(ctx.params);
  if (!file) {
    ctx.status = 400;
    ctx.body = "file is required";
    return;
  }
  const data = await readVideoMeta(file, {});
  ctx.body = data;
});

router.post("/convertXml2Ass", async (ctx) => {
  const { input, output, preset, options } = ctx.request.body as {
    input: string;
    output: string;
    preset: DanmuPreset["config"];
    options: DanmaOptions & {
      sync?: boolean;
    };
  };
  if (!input || !output) {
    ctx.status = 400;
    ctx.body = "input and output are required";
    return;
  }
  if (!preset) {
    ctx.status = 400;
    ctx.body = "preset is required";
    return;
  }

  const task = await convertXml2Ass(
    {
      input,
      output,
    },
    preset,
    {
      removeOrigin: false,
      ...options,
    },
  );
  if (options.sync) {
    const outputFile = await new Promise((resolve, reject) => {
      task.on("task-end", () => {
        resolve(task.output);
      });
      task.on("task-error", (err) => {
        reject(err);
      });
    });
    ctx.body = { taskId: task.taskId, output: outputFile };
  } else {
    ctx.body = { taskId: task.taskId, output: task.output };
  }
});

router.post("/checkMergeVideos", async (ctx) => {
  const { inputVideos } = ctx.request.body as {
    inputVideos: string[];
  };
  const result = await checkMergeVideos(inputVideos);
  ctx.body = result;
});

router.post("/mergeVideo", async (ctx) => {
  const { inputVideos, options } = ctx.request.body as {
    inputVideos: string[];
    options: {
      output?: string;
      saveOriginPath: boolean;
      keepFirstVideoMeta: boolean;
    };
  };
  if (!inputVideos || inputVideos.length < 2) {
    ctx.status = 400;
    ctx.body = "inputVideos length must be greater than 1";
    return;
  }
  if (!options.output && !options.saveOriginPath) {
    ctx.status = 400;
    ctx.body = "output is required or saveOriginPath should be true";
    return;
  }

  try {
    const task = await mergeVideos(inputVideos, {
      ...options,
      removeOrigin: false,
    });
    ctx.body = { taskId: task.taskId };
  } catch (error) {
    if (!(error instanceof VideoMergeOutputConflictError)) throw error;
    ctx.status = 400;
    ctx.body = error.message;
  }
});

router.post("/transcode", async (ctx) => {
  const { input, outputName, ffmpegOptions, options } = ctx.request.body as {
    input: string;
    outputName: string;
    ffmpegOptions: any;
    options: {
      override?: boolean;
      removeOrigin?: boolean;
      /** 支持绝对路径和相对路径 */
      savePath?: string;
      /** 1: 保存到原始文件夹，2：保存到特定文件夹 */
      saveType: 1 | 2;
    };
  };
  if (!input) {
    ctx.status = 400;
    ctx.body = "inputVideos length must be greater than 1";
    return;
  }
  if (!outputName) {
    ctx.status = 400;
    ctx.body = "outputName is required";
    return;
  }

  const task = await transcode(input, outputName, ffmpegOptions, options);
  ctx.body = { taskId: task.taskId };
});

/**
 * 烧录
 */
router.post("/burn", async (ctx) => {
  const { files, output, options } = ctx.request.body as any;
  const uploadOptions = options?.uploadOptions;

  if (uploadOptions?.upload && !uploadOptions.aid) {
    const [status, msg] = validateBiliupConfig(uploadOptions.config || {});
    if (!status) {
      ctx.status = 400;
      ctx.body = msg;
      return;
    }
  }
  const task = await burn(files, output, options);

  if (uploadOptions?.upload) {
    const { aid, uid, config, removeOriginAfterUploadCheck } = uploadOptions;
    const extraOptions = {
      afterUploadDeletAction: removeOriginAfterUploadCheck === true ? "deleteAfterCheck" : "none",
    } as const;
    task.on("task-end", async () => {
      if (!task.output) return;
      try {
        if (aid) {
          await biliApi.editMedia(aid, [task.output], config, uid, extraOptions);
        } else {
          await biliApi.addMedia([task.output], config, uid, extraOptions);
        }
      } catch (error) {
        log.error("压制完成后创建投稿任务失败", error);
      }
    });
  }

  ctx.body = { taskId: task.taskId };
});

/**
 * flv修复
 */
router.post("/flvRepair", async (ctx) => {
  const { input, output, options } = ctx.request.body as any;

  const task = await flvRepair(input, output, options);

  ctx.body = { taskId: task.taskId };
});

function clipSubtitles(nodes: NodeList, start: number, end: number, timeline: "video" | "segment") {
  const startMs = Math.round(start * 1000);
  const endMs = Math.round(end * 1000);
  const offset = timeline === "segment" ? startMs : 0;
  const clipped: NodeList = [];
  for (const node of nodes) {
    if (node.type !== "cue") continue;
    const from = Math.max(node.data.start, startMs);
    const to = Math.min(node.data.end, endMs);
    if (from < to) {
      clipped.push({
        ...node,
        data: { ...node.data, start: from - offset, end: to - offset },
      });
    }
  }
  return clipped;
}

/**
 * 切片
 */
router.post("/cut", async (ctx) => {
  const { files, output, options, ffmpegOptions } = ctx.request.body as any;

  if (options?.uploadOptions?.upload) {
    const [status, msg] = validateBiliupConfig(options?.uploadOptions?.config || {});
    if (!status) {
      ctx.status = 400;
      ctx.body = msg;
      return;
    }
  }

  // 处理srt字幕切割
  const srtContent = files.srtContent;
  let subtitlePath: string | undefined;
  if (srtContent && typeof srtContent === "string") {
    const start = timemarkToSeconds(ffmpegOptions.ss || "0");
    const end = ffmpegOptions.to ? timemarkToSeconds(ffmpegOptions.to) : Infinity;
    // 压制时 FFmpeg 使用 -copyts，字幕沿用原视频时间轴。
    const segmentNodes = clipSubtitles(parseSync(srtContent), start, end, "video");
    if (segmentNodes.length !== 0) {
      subtitlePath = path.join(getTempPath(), `${uuid()}.srt`);
      await fs.writeFile(subtitlePath, stringifySync(segmentNodes, { format: "SRT" }), "utf-8");
    }
  }
  const task = await cut({ ...files, subtitlePath }, output, ffmpegOptions, {
    ...options,
    removeSubtitle: true,
  });

  if (options?.uploadOptions?.upload) {
    task.on("task-end", () => {
      const uid = options?.uploadOptions?.uid;
      const file = options?.uploadOptions?.filePath;
      biliApi.addMedia([file], options?.uploadOptions?.config, uid);
    });
  }

  ctx.body = { taskId: task.taskId };
});

/**
 * 字幕分割
 * 输入：srt字幕内容
 */
router.post("/cutSubtitle", async (ctx) => {
  const data = ctx.request.body as {
    srtContent: string;
    segments: { start: number; end: number; name: string }[];
    saveType: 1 | 2;
    savePath: string;
    videoPath: string;
  };
  const nodeList = parseSync(data.srtContent);

  let savePath = await parseSavePath(data.videoPath, {
    saveType: data.saveType,
    savePath: data.savePath,
  });
  for (const segment of data.segments) {
    const { start, end, name } = segment;
    const output = path.join(savePath, name) + ".srt";
    const segmentNodes = clipSubtitles(nodeList, start, end, "segment");
    if (segmentNodes.length === 0) continue;
    const srtContent = stringifySync(segmentNodes, { format: "SRT" });
    await fs.writeFile(output, srtContent, "utf-8");
  }
  ctx.body = "success";
});

router.post("/addExtraVideoTask", async (ctx) => {
  const { taskId, filePath, partName } = ctx.request.body as {
    taskId: string;
    filePath: string;
    partName: string;
  };
  await biliApi.addExtraVideoTask(taskId, filePath, partName);
  ctx.body = { code: 0 };
});

router.post("/editVideoPartName", async (ctx) => {
  const { taskId, partName } = ctx.request.body as {
    taskId: string;
    partName: string;
  };
  await biliApi.editVideoPartName(taskId, partName);
  ctx.body = { code: 0 };
});

router.post("/queryVideoStatus", async (ctx) => {
  const { taskId } = ctx.request.body as {
    taskId: string;
  };
  const res = await biliApi.queryVideoStatus(taskId);
  ctx.body = res;
});

router.get("/:id/download", async (ctx) => {
  const { id } = ctx.params;
  const task = taskQueue.queryTask(id);
  if (!task) {
    ctx.status = 404;
    ctx.body = "任务不存在";
    return;
  }
  if (task.type !== "ffmpeg") {
    ctx.status = 400;
    ctx.body = "不支持的任务类型";
    return;
  }
  if (!task.output || !(await fs.pathExists(task.output))) {
    ctx.status = 404;
    ctx.body = "文件不存在";
    return;
  }
  const fileId = fileCache.setFile(task.output);

  ctx.body = fileId;
});

router.post("/testVirtualRecord", async (ctx) => {
  const { config, folderPath, startTime } = ctx.request.body as {
    config: any;
    folderPath: string;
    startTime?: number;
  };

  if (!config) {
    ctx.status = 400;
    ctx.body = "config is required";
    return;
  }

  if (!folderPath) {
    ctx.status = 400;
    ctx.body = "folderPath is required";
    return;
  }

  // 验证必填参数
  if (config.mode === "normal") {
    if (!config.roomId) {
      ctx.status = 400;
      ctx.body = "roomId is required for normal mode";
      return;
    }
  } else if (config.mode === "advance") {
    if (!config.roomIdRegex) {
      ctx.status = 400;
      ctx.body = "roomIdRegex is required for advance mode";
      return;
    }
  } else {
    ctx.status = 400;
    ctx.body = "invalid mode";
    return;
  }

  try {
    const result = await testVirtualRecordConfig(config, folderPath, startTime);
    ctx.body = result;
  } catch (error) {
    ctx.status = 500;
    ctx.body = error instanceof Error ? error.message : "Internal server error";
  }
});

router.post("/executeVirtualRecord", async (ctx) => {
  const { config, folderPath, startTime } = ctx.request.body as {
    config: any;
    folderPath: string;
    startTime?: number;
  };

  if (!config) {
    ctx.status = 400;
    ctx.body = "config is required";
    return;
  }

  if (!folderPath) {
    ctx.status = 400;
    ctx.body = "folderPath is required";
    return;
  }

  // 验证必填参数
  if (config.mode === "normal") {
    if (!config.roomId) {
      ctx.status = 400;
      ctx.body = "roomId is required for normal mode";
      return;
    }
  } else if (config.mode === "advance") {
    if (!config.roomIdRegex) {
      ctx.status = 400;
      ctx.body = "roomIdRegex is required for advance mode";
      return;
    }
  } else {
    ctx.status = 400;
    ctx.body = "invalid mode";
    return;
  }

  try {
    await executeVirtualRecordConfig(config, folderPath, startTime);
    ctx.body = { success: true, message: "执行成功" };
  } catch (error) {
    ctx.status = 500;
    ctx.body = error instanceof Error ? error.message : "Internal server error";
  }
});

/**
 * 生成waveform数据
 */
router.post("/extractPeaks", async (ctx) => {
  const { input } = ctx.request.body as {
    input: string;
  };
  if (!input) {
    ctx.status = 400;
    ctx.body = "input is required";
    return;
  }

  const outputPeakPath = await generateWaveformData(input);
  const data = await fs.readJSON(outputPeakPath);
  const config = appConfig.get("videoCut");
  if (!config.cacheWaveform) {
    fs.remove(outputPeakPath);
  }
  ctx.body = { output: data };
});

/**
 * 分析波形数据，主要用于检测唱歌边界点
 */
router.post("/analyzerWaveform", async (ctx) => {
  const { input, config } = ctx.request.body as {
    input: string;
    config?: Partial<DetectionConfig>;
  };
  if (!input) {
    ctx.status = 400;
    ctx.body = "input is required";
    return;
  }

  const data = await musicDetect(input, config || {});

  ctx.body = { output: data };
});

export default router;
