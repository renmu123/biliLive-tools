import path, { join, parse } from "node:path";
import { spawn } from "node:child_process";
import { stat } from "node:fs/promises";

import fs from "fs-extra";
import ffmpeg from "@renmu/fluent-ffmpeg";
import { sumBy } from "lodash-es";

import { container } from "../index.js";
import { appConfig } from "../config.js";
import {
  escaped,
  genFfmpegParams,
  pathExists,
  deleteFile,
  trashItem,
  uuid,
  executeCommand,
  getHardwareAcceleration,
  timemarkToSeconds,
  readLines,
  getTempPath,
  parseSavePath,
  getUnusedFileName,
  replaceExtName,
  calculateFileQuickHash,
  RGB2BGR,
} from "../utils/index.js";
import log from "../utils/log.js";
import { taskQueue, FFmpegTask, AbstractTask } from "./task.js";
import { isEmptyDanmu, convertXml2Ass, genHotProgress } from "./danmu.js";
import { recordHistoryService } from "../db/index.js";

import type {
  FfmpegOptions,
  VideoMergeOptions,
  DanmuConfig,
  HotProgressOptions,
  SubtitleOptions,
} from "@biliLive-tools/types";
import type Ffmpeg from "@biliLive-tools/types/ffmpeg.js";

export const getBinPath = () => {
  const config = appConfig.getAll();
  let ffmpegPath = config.ffmpegPath;
  let ffprobePath = config.ffprobePath;
  let danmuFactoryPath = config.danmuFactoryPath;
  let mesioPath = config.mesioPath;
  let bililiveRecorderPath = config.bililiveRecorderPath;
  let audiowaveformPath = config.audiowaveformPath;

  if (!config.customExecPath) {
    const globalConfig = container.resolve("globalConfig");
    ffmpegPath = globalConfig.defaultFfmpegPath;
    ffprobePath = globalConfig.defaultFfprobePath;
    mesioPath = globalConfig.defaultMesioPath;
    bililiveRecorderPath = globalConfig.defaultBililiveRecorderPath;
    audiowaveformPath = globalConfig.defaultAudioWaveformPath;
    danmuFactoryPath = globalConfig.defaultDanmakuFactoryPath;
  }
  return {
    ffmpegPath,
    ffprobePath,
    mesioPath,
    bililiveRecorderPath,
    audiowaveformPath,
    danmuFactoryPath,
  };
};

export const setFfmpegPath = async () => {
  const { ffmpegPath, ffprobePath } = getBinPath();

  ffmpeg.setFfmpegPath(ffmpegPath);
  ffmpeg.setFfprobePath(ffprobePath);
};

export const readVideoMeta = async (
  input: string,
  options: {
    json?: boolean;
  } = {},
): Promise<Ffmpeg.FfprobeData> => {
  await setFfmpegPath();
  return new Promise((resolve, reject) => {
    const lastOptions = Object.assign({ json: false }, options);
    // @ts-ignore
    ffmpeg.ffprobe(input, lastOptions, function (err, metadata) {
      if (err) {
        reject(err);
      } else {
        resolve(metadata);
      }
    });
  });
};

export const readNbFrames = async (input: string): Promise<number> => {
  const config = appConfig.getAll();
  const command = `${config.ffprobePath} -v error -count_packets -select_streams v:0 -show_entries stream=nb_read_packets -of csv=p=0 "${input}"`;
  const nbFrames = await executeCommand(command);
  return Number(nbFrames) || 0;
};

export const getAvailableEncoders = async () => {
  await setFfmpegPath();
  return new Promise((resolve, reject) => {
    ffmpeg.getAvailableEncoders(function (err, codecs) {
      if (err) {
        reject(err);
      } else {
        resolve(codecs);
      }
    });
  });
};

interface Resolution {
  width: number;
  height: number;
}

/**
 * 分析视频分辨率变化
 * @param filePath 视频文件路径
 * @returns 分辨率变化
 */
export async function analyzeResolutionChanges(filePath: string): Promise<Resolution[]> {
  const { ffprobePath } = getBinPath();
  const command = `${ffprobePath}`;
  const args = [
    "-v",
    "error",
    "-skip_frame",
    "nokey",
    "-select_streams",
    "v:0",
    "-show_entries",
    "frame=width,height",
    "-of",
    "csv=p=0",
    filePath,
  ];

  const ffprobe = spawn(command, args, { windowsHide: true });

  const resolutions: Resolution[] = [];

  ffprobe.stdout.on("data", (data) => {
    const lines = data.toString().trim().split("\n");
    lines.forEach((line: string) => {
      const [width, height] = line.split(",");
      if (!width || !height) {
        return;
      }

      // 不要添加重复的分辨率
      const resolution = {
        width: parseInt(width, 10),
        height: parseInt(height, 10),
      };
      if (
        !resolutions.some((r) => r.width === resolution.width && r.height === resolution.height)
      ) {
        resolutions.push(resolution);
      }
    });
  });

  ffprobe.stderr.on("data", (data) => {
    console.error(`Stderr: ${data}`);
  });

  return new Promise((resolve, reject) => {
    ffprobe.on("close", (code) => {
      if (code !== 0) {
        reject(`ffprobe process exited with code ${code}`);
      } else {
        resolve(resolutions);
      }
    });
  });
}

/**
 * 判断是否需要缩放以及缩放方式
 */
export const selectScaleMethod = (
  ffmpegOptions: FfmpegOptions,
): "none" | "auto" | "before" | "after" => {
  if (!ffmpegOptions.resetResolution) {
    return "none";
  }
  if (
    ffmpegOptions.resetResolution &&
    ffmpegOptions.resolutionWidth &&
    ffmpegOptions.resolutionHeight
  ) {
    return ffmpegOptions.scaleMethod || "auto";
  } else {
    return "none";
  }
};

export class ComplexFilter {
  private filters: {
    filter: string;
    options?: string;
    inputs?: string | string[];
    outputs?: string | string[];
  }[] = [];
  private streamIndex: number = 0;
  private latestOutputStream: string;

  constructor(initialInputStream: string = "0:v") {
    this.latestOutputStream = initialInputStream;
  }

  private getNextStream(): string {
    return `${this.streamIndex++}:video`;
  }

  addFilter(filter: string, options: string, inputs?: string[], outputs?: string) {
    const inputStream = inputs || [this.latestOutputStream];
    const outputStream = outputs || this.getNextStream();
    this.filters.push({
      filter,
      options,
      inputs: inputStream,
      outputs: outputStream,
    });
    this.latestOutputStream = outputStream;
    return outputStream;
  }

  addScaleFilter({
    resolutionWidth,
    resolutionHeight,
    swsFlags,
    encoder,
    useHardware,
    forceOriginalAspectRatio,
  }: {
    resolutionWidth: number;
    resolutionHeight: number;
    swsFlags: string;
    encoder: FfmpegOptions["encoder"];
    useHardware: boolean;
    forceOriginalAspectRatio: "auto" | "decrease" | "increase";
  }) {
    let scaleFilter = `${resolutionWidth}:${resolutionHeight}`;

    const hardware = getHardwareAcceleration(encoder);
    if (useHardware) {
      if (hardware === "nvenc") {
        if (swsFlags && swsFlags !== "auto" && swsFlags !== "neighbor") {
          scaleFilter += `:interp_algo=${swsFlags}:passthrough=1`;
        }
        return this.addFilter("hwupload_cuda,scale_cuda", scaleFilter);
      } else if (hardware === "qsv") {
        return this.addFilter("hwupload,scale_qsv", scaleFilter);
      }
      // else if (hardware === "amf") {
      //   if (resolutionHeight === -1) {
      //     scaleFilter = `${resolutionWidth}:-2`;
      //   }
      //   if (resolutionWidth === -1) {
      //     scaleFilter = `-2:${resolutionHeight}`;
      //   }
      //   if (["bilinear", "bicubic"].includes(swsFlags)) {
      //     scaleFilter += `:scale_type=${swsFlags}`;
      //   }
      //   return this.addFilter("vpp_amf", scaleFilter);
      // }
    }
    if (swsFlags && swsFlags !== "auto") {
      scaleFilter += `:flags=${swsFlags}`;
    }
    if (forceOriginalAspectRatio && forceOriginalAspectRatio !== "auto") {
      scaleFilter += `:force_original_aspect_ratio=${forceOriginalAspectRatio}`;
    }
    return this.addFilter("scale", scaleFilter);
  }

  addSubtitleFilter(assFile: string, options?: SubtitleOptions) {
    let filter = escaped(assFile);
    if (options) {
      let forceStyle: string[] = [];

      if (options.fontName) {
        forceStyle.push(`FontName=${options.fontName}`);
      }
      if (options.fontSize) {
        forceStyle.push(`FontSize=${options.fontSize}`);
      }
      if (options.primaryColour) {
        forceStyle.push(`PrimaryColour=&H${RGB2BGR(options.primaryColour).replace("#", "")}`);
      }
      if (options.outlineColour) {
        forceStyle.push(`OutlineColour=&H${RGB2BGR(options.outlineColour).replace("#", "")}`);
      }
      if (options.backColour) {
        forceStyle.push(`BackColour=&H${RGB2BGR(options.backColour).replace("#", "")}`);
      }
      if (options.bold !== undefined) {
        forceStyle.push(`Bold=${options.bold}`);
      }
      if (options.italic !== undefined) {
        forceStyle.push(`Italic=${options.italic}`);
      }
      if (options.underline !== undefined) {
        forceStyle.push(`Underline=${options.underline}`);
      }
      if (options.outline) {
        forceStyle.push(`Outline=${options.outline}`);
      }
      if (options.shadow) {
        forceStyle.push(`Shadow=${options.shadow}`);
      }
      if (options.alignment) {
        forceStyle.push(`Alignment=${options.alignment}`);
      }
      if (options.marginL) {
        forceStyle.push(`MarginL=${options.marginL}`);
      }
      if (options.marginR) {
        forceStyle.push(`MarginR=${options.marginR}`);
      }
      if (options.marginV) {
        forceStyle.push(`MarginV=${options.marginV}`);
      }

      if (options)
        if (forceStyle.length > 0) {
          filter += `:force_style='${forceStyle.join(",")}'`;
        }
    }
    return this.addFilter("subtitles", filter);
  }

  addColorkeyFilter(inputs?: string[]) {
    return this.addFilter("colorkey", "black:0.1:0.1", inputs);
  }

  addOverlayFilter(inputs: string[]) {
    return this.addFilter("overlay", "W-w-0:H-h-0", inputs);
  }

  addHotProgressFilter(video: string, { duration, steps }: HotProgressOverlay) {
    // 只解码一次 PNG。先转为带透明通道的全分辨率平面格式，避免裁剪奇数高度时串色。
    const top = this.getNextStream();
    const bottom = this.getNextStream();
    this.filters.push({
      filter: "format=gbrap,loop=loop=-1:size=1,split",
      inputs: ["1:v"],
      outputs: [top, bottom],
    });
    const unplayed = this.addFilter("crop", "iw:ih/2:0:0", [top]);
    const played = this.addFilter("crop", "iw:ih/2:0:ih/2", [bottom]);
    // 输入帧率为 steps，在一秒内完成擦除，再将时间戳展开到实际视频时长。
    const progress = this.addFilter(
      "xfade",
      `transition=wiperight:duration=1,settb=AVTB,setpts=N*${duration}/${steps}/TB`,
      [unplayed, played],
    );
    // 进度层循环播放，以主视频结束时间为准。
    return this.addFilter("overlay", "0:H-h:shortest=1:eval=init", [video, progress]);
  }

  addFpsFilter(fps: number) {
    return this.addFilter("fps", `${fps}`);
  }

  addDrawtextFilter({
    startTimestamp,
    fontColor,
    fontSize,
    x,
    y,
    font,
    format,
    extraOptions,
  }: {
    startTimestamp: number;
    fontColor: string;
    fontSize: number;
    x: number;
    y: number;
    font?: string;
    format?: string;
    extraOptions?: string;
  }) {
    if (!format) {
      format = "%Y-%m-%d %T";
    }
    let options = `text='%{pts\\:localtime\\:${startTimestamp}\\:${format}}':fontcolor=${fontColor}:fontsize=${fontSize}:x=${x}:y=${y}`;
    if (font) {
      options += `:font=${font}`;
    }
    if (extraOptions) {
      options += `:${extraOptions}`;
    }

    return this.addFilter("drawtext", options);
  }

  getFilters() {
    return this.filters;
  }

  getLatestOutputStream() {
    return this.latestOutputStream;
  }
}

/**
 * 弹幕元数据开始时间匹配
 * @param {string} str 需要匹配的字符串
 */
export const matchDanmaTimestamp = (str: string): number | null => {
  const bililiveRecorderRegex = /start_time="(.+?)"/;
  const blrecRegex = /<record_start_time>(.+?)<\/record_start_time>/;
  const douyuRegex = /<video_start_time>(.+?)<\/video_start_time>/;
  const bililiveRecorderVideoRegex = /录制时间: (.+)/;
  const oneLiveRecVideoRegex = /start_time: (.+)/;

  const regexes = [
    bililiveRecorderRegex,
    blrecRegex,
    douyuRegex,
    bililiveRecorderVideoRegex,
    oneLiveRecVideoRegex,
  ];
  for (const regex of regexes) {
    const timestamp = matchTimestamp(str, regex);
    if (timestamp) {
      return timestamp;
    }
  }
  return null;
};

/**
 * 元数据房间号匹配
 * @param {string} str 需要匹配的字符串
 */
export const matchRoomId = (str: string): string | null => {
  const bililiveRecorderRegex = /roomid="(.+?)"/;
  // douyu的和blrec的参数一致
  const blrecRegex = /<room_id>(.+?)<\/room_id>/;
  const oneLiveRecRegex = /channel: (.+)/;

  const regexes = [bililiveRecorderRegex, blrecRegex, oneLiveRecRegex];
  for (const regex of regexes) {
    const match = str.match(regex);
    if (match) {
      return match[1] || null;
    }
  }
  return null;
};

/**
 * 元数据标题匹配
 * @param {string} str 需要匹配的字符串
 */
export const matchTitle = (str: string): string | null => {
  const bililiveRecorderRegex = /title="(.+?)"/;
  // douyu的和blrec的参数一致
  const blrecRegex = /<room_title>(.+?)<\/room_title>/;
  const bililiveRecorderVideoRegex = /直播标题: (.+)/;
  const oneLiveRecVideoRegex = /title: (.+)/;

  const regexes = [
    bililiveRecorderRegex,
    blrecRegex,
    bililiveRecorderVideoRegex,
    oneLiveRecVideoRegex,
  ];
  for (const regex of regexes) {
    const match = str.match(regex);
    if (match) {
      return match[1];
    }
  }
  return null;
};

/**
 * 元数据用户名匹配
 * @param {string} str 需要匹配的字符串
 */
export const matchUser = (str: string): string | null => {
  const bililiveRecorderRegex = /name="(.+?)"/;
  // douyu的和blrec的参数一致
  const blrecRegex = /<user_name>(.+?)<\/user_name>/;
  const bililiveRecorderVideoRegex = /主播名: (.+)/;
  const oneLiveRecVideoRegex = /user_name: (.+)/;

  const regexes = [
    blrecRegex,
    bililiveRecorderRegex,
    bililiveRecorderVideoRegex,
    oneLiveRecVideoRegex,
  ];
  for (const regex of regexes) {
    const match = str.match(regex);
    if (match) {
      return match[1];
    }
  }
  return null;
};

/**
 * 元数据平台匹配
 * @param {string} str 需要匹配的字符串
 */
export const matchPlatform = (str: string): string | null => {
  // 录播姬参数
  if (str.includes("<BililiveRecorderRecordInfo")) {
    return "Bilibili";
  }
  // biliLive-tools
  const match = str.match(/<platform>(.+?)<\/platform>/);
  if (match) {
    return (match[1] || "").toLowerCase();
  }
  return "unknown";
};

/**
 * 使用正则匹配时间戳
 * param {string} str 需要匹配的字符串
 * param {RegExp} regex 匹配的正则，捕获组为时间
 */
export function matchTimestamp(str: string, regex: RegExp): number | null {
  const match = str.match(regex);
  if (match) {
    const time = match[1];
    // 检查是否是纯数字（支持毫秒时间戳）
    if (/^\d+$/.test(time)) {
      return Math.floor(parseInt(time, 10) / 1000);
    }
    // 尝试解析日期字符串
    const timestamp = Math.floor(new Date(time).getTime() / 1000);
    return timestamp || null;
  }

  return null;
}

/**
 * 读取xml文件中的时间戳
 * start_time="2024-08-20T09:48:07.7164935+08:00";
 * <record_start_time>2024-07-23T18:26:30+08:00</record_start_time>
 * <video_start_time>2024-11-06T15:14:02.000Z</video_start_time>
 */
export async function readXmlTimestamp(filePath: string, timeout = 10000): Promise<number | 0> {
  try {
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("读取xml时间戳超时")), timeout),
    );

    const result = await Promise.race([
      (async () => {
        if (!(await pathExists(filePath))) {
          return 0;
        }
        const content = await readLines(filePath, 0, 30);
        const timestamp = matchDanmaTimestamp(content.join("\n"));
        return timestamp ? timestamp : 0;
      })(),
      timeoutPromise,
    ]);

    return result as number;
  } catch (error) {
    log.error("readXmlTimestamp error", error);
    return 0;
  }
}

/**
 * 解析获取视频元数据
 * @link https://github.com/renmu123/biliLive-tools/issues/339
 * @param files
 * @param files.videoFilePath 视频文件路径
 * @param files.danmaFilePath 弹幕文件路径
 */
export async function pasrseMetadata(files: { videoFilePath: string; danmaFilePath?: string }) {
  const videoFile = files.videoFilePath;
  let danmaFile: string | undefined = files.danmaFilePath;
  const data: {
    // 秒级时间戳
    startTimestamp: number | null;
    roomId: string | null;
    title: string | null;
    username: string | null;
    platform?: string | null;
  } = {
    startTimestamp: null,
    roomId: null,
    title: null,
    username: null,
    platform: null,
  };

  if (!(await pathExists(files.videoFilePath))) {
    throw new Error("视频文件不存在");
  }
  if (!danmaFile || !(await pathExists(danmaFile))) {
    danmaFile = replaceExtName(videoFile, ".xml");
    if (!(await pathExists(danmaFile))) {
      danmaFile = undefined;
    }
  }
  // 优先计算视频哈希来从数据查找
  const videoHash = await calculateFileQuickHash(videoFile);
  let recordItem = recordHistoryService.query({
    quick_hash: videoHash,
    include: { streamer: true },
  });
  if (recordItem) {
    data.title = recordItem.title;
    data.startTimestamp = Math.floor(recordItem.record_start_time / 1000);
    data.roomId = recordItem?.streamer?.room_id ?? null;
    data.username = recordItem?.streamer?.name ?? null;
    data.platform = recordItem?.streamer?.platform?.toLowerCase() ?? null;
    if (data.title && data.startTimestamp && data.roomId && data.platform && data.username) {
      return data;
    }
  }
  // 接下来尝试从recordHistory的filename以及video_duration来匹配，这个匹配可能并不完全精准，但够用了
  let videoDuration = 0;
  let content = "";
  try {
    const meta = await readVideoMeta(videoFile, { json: true });
    videoDuration = parseInt(String(Number(meta?.format?.duration) || 0));
    content += String(meta?.format?.tags?.comment) ?? "";
  } catch (e) {
    log.error("pasrseMetadata, read video meta error", e);
  }

  recordItem = recordHistoryService.query({
    video_filename: parse(videoFile).name,
    video_duration: videoDuration,
    include: { streamer: true },
  });
  if (!recordItem) {
    // 移除掉-弹幕版等后缀再匹配一次
    const filenameWithoutSuffix = parse(videoFile).name.replace("-弹幕版", "");
    recordItem = recordHistoryService.query({
      video_filename: filenameWithoutSuffix,
      video_duration: videoDuration,
      include: { streamer: true },
    });
  }
  if (recordItem) {
    if (!data.title) data.title = recordItem.title;
    if (!data.startTimestamp) data.startTimestamp = Math.floor(recordItem.record_start_time / 1000);
    if (!data.roomId) data.roomId = recordItem?.streamer?.room_id ?? null;
    if (!data.username) data.username = recordItem?.streamer?.name ?? null;
    if (!data.platform) data.platform = recordItem?.streamer?.platform?.toLowerCase() ?? null;

    if (data.title && data.startTimestamp && data.roomId && data.platform && data.username) {
      return data;
    }
  }

  // 最后尝试从文件中读取
  if (danmaFile) {
    try {
      content += (await readLines(danmaFile, 0, 30)).join("\n");
    } catch (e) {
      log.error("pasrseMetadata, read danma file error", e);
    }
  }
  if (!content) return data;

  if (!data.title) data.title = matchTitle(content);
  if (!data.startTimestamp) data.startTimestamp = matchDanmaTimestamp(content);
  if (!data.roomId) data.roomId = matchRoomId(content);
  if (!data.username) data.username = matchUser(content);
  if (!data.platform) data.platform = matchPlatform(content);

  return data;
}

/**
 * 解析元数据
 * @param files
 * @param files.videoFilePath 视频文件路径
 * @param files.assFilePath 弹幕文件路径
 */
export async function parseMeta(files: { videoFilePath?: string; danmaFilePath?: string }) {
  const data: {
    // 秒级时间戳
    startTimestamp: number | null;
    roomId: string | null;
    title: string | null;
    username: string | null;
    duration: number;
    platform?: string | null;
  } = {
    startTimestamp: null,
    roomId: null,
    title: null,
    username: null,
    duration: 0,
  };
  let content = "";
  if (files.danmaFilePath && (await fs.pathExists(files.danmaFilePath))) {
    content += (await readLines(files.danmaFilePath, 0, 30)).join("\n");
  }

  if (files.videoFilePath && (await fs.pathExists(files.videoFilePath))) {
    try {
      const meta = await readVideoMeta(files.videoFilePath, {
        json: true,
      });
      content += String(meta?.format?.tags?.comment) ?? "";
      data.duration = parseInt(String(Number(meta?.format?.duration) || 0));
    } catch (e) {
      log.error("parseMeta, read video file error", e);
    }
  }
  if (!content) {
    return data;
  }
  data.startTimestamp = matchDanmaTimestamp(content);
  data.roomId = matchRoomId(content);
  data.title = matchTitle(content);
  data.username = matchUser(content);
  data.platform = matchPlatform(content);

  return data;
}

type HotProgressOverlay = Awaited<ReturnType<typeof genHotProgress>>;

interface MergeFiles {
  videoFilePath: string;
  assFilePath: string | undefined;
  outputPath: string;
  subtitlePath?: string;
  hotProgress?: HotProgressOverlay;
  /** 兼容直接传入的旧版黑底进度条视频。 */
  hotProgressFilePath?: string;
}

/** 生成弹幕压制相关的 ffmpeg 命令 */
export const genMergeAssMp4Command = async (
  files: MergeFiles,
  ffmpegOptions: FfmpegOptions = {
    encoder: "libx264",
    audioCodec: "copy",
  },
  options: {
    startTimestamp?: number;
    timestampFont?: string;
  } = {
    // 视频录制开始的秒时间戳
    startTimestamp: 0,
    timestampFont: undefined,
  },
) => {
  const command = ffmpeg(files.videoFilePath).output(files.outputPath);
  const assFile = files.assFilePath;
  const subtitleFile = files.subtitlePath;
  const complexFilter = new ComplexFilter();

  // 获取添加drawtext的参数，为空就是不支持添加
  // 优先从视频元数据读取（如录播姬注释），如果是webhook，那么优先从webhook中读取
  async function getDrawtextParams(): Promise<number | null> {
    if (!ffmpegOptions.addTimestamp) return null;
    // webhook传递过来的参数
    if (options.startTimestamp) return options.startTimestamp;

    // 视频元数据读取（如录播姬注释）
    const data = await readVideoMeta(files.videoFilePath, {
      json: true,
    });
    const comment = String(data?.format?.tags?.comment) ?? "";
    const commentTimestamp = matchTimestamp(comment, /录制时间: (.+)/);
    return commentTimestamp;
  }

  async function addDefaultComplexFilter(scaleHardware: boolean = false) {
    if (ffmpegOptions.pkOptimize) {
      ffmpegOptions.forceOriginalAspectRatio = "decrease";
    }
    const scaleMethod = selectScaleMethod(ffmpegOptions);
    const startTimestamp = await getDrawtextParams();

    // 先缩放后渲染
    if (
      scaleMethod === "before" &&
      ffmpegOptions.resolutionWidth &&
      ffmpegOptions.resolutionHeight
    ) {
      let uesHardwareScale = false;
      if (scaleHardware) {
        uesHardwareScale = !assFile && !startTimestamp;
      }
      complexFilter.addScaleFilter({
        resolutionWidth: ffmpegOptions.resolutionWidth,
        resolutionHeight: ffmpegOptions.resolutionHeight,
        swsFlags: ffmpegOptions.swsFlags ?? "",
        encoder: ffmpegOptions.encoder,
        useHardware: ffmpegOptions.hardwareScaleFilter ? uesHardwareScale : false,
        forceOriginalAspectRatio: ffmpegOptions.forceOriginalAspectRatio ?? "auto",
      });
    }

    if (ffmpegOptions.fps) {
      complexFilter.addFpsFilter(ffmpegOptions.fps);
    }

    // 弹幕文件
    if (assFile) {
      const subtitleStream = complexFilter.addSubtitleFilter(assFile);
      if (files.hotProgress) {
        complexFilter.addHotProgressFilter(subtitleStream, files.hotProgress);
      } else if (files.hotProgressFilePath) {
        const colorkeyStream = complexFilter.addColorkeyFilter(["1"]);
        complexFilter.addOverlayFilter([subtitleStream, colorkeyStream]);
      }
    }
    // 字幕文件
    if (subtitleFile) {
      complexFilter.addSubtitleFilter(subtitleFile, ffmpegOptions.subtitleOptions);
    }

    // 先渲染后缩放
    if (
      (scaleMethod === "auto" || scaleMethod === "after") &&
      ffmpegOptions.resolutionWidth &&
      ffmpegOptions.resolutionHeight
    ) {
      let uesHardwareScale = false;
      if (scaleHardware) {
        uesHardwareScale = !startTimestamp;
      }

      complexFilter.addScaleFilter({
        resolutionWidth: ffmpegOptions.resolutionWidth,
        resolutionHeight: ffmpegOptions.resolutionHeight,
        swsFlags: ffmpegOptions.swsFlags ?? "",
        encoder: ffmpegOptions.encoder,
        useHardware: ffmpegOptions.hardwareScaleFilter ? uesHardwareScale : false,
        forceOriginalAspectRatio: ffmpegOptions.forceOriginalAspectRatio ?? "auto",
      });
    }

    // 如果设置了添加时间戳
    if (startTimestamp) {
      complexFilter.addDrawtextFilter({
        startTimestamp: startTimestamp,
        fontColor: ffmpegOptions.timestampFontColor ?? "white",
        fontSize: ffmpegOptions.timestampFontSize ?? 24,
        x: ffmpegOptions.timestampX ?? 10,
        y: ffmpegOptions.timestampY ?? 10,
        font: options.timestampFont,
        format: ffmpegOptions.timestampFormat,
        extraOptions: ffmpegOptions.timestampExtra,
      });
    }
    // pk优化
    if (ffmpegOptions.pkOptimize) {
      complexFilter.addFilter(
        "pad",
        `${ffmpegOptions.resolutionWidth}:${ffmpegOptions.resolutionHeight}:(ow-iw)/2:(oh-ih)/2`,
      );
    }
  }

  if (ffmpegOptions.vf) {
    const vfArray = ffmpegOptions.vf.split(";").filter((vf) => vf);
    for (const vf of vfArray) {
      if (vf === "$origin") {
        await addDefaultComplexFilter();
      } else {
        const vfOptions = vf.split("=");
        complexFilter.addFilter(vfOptions[0], vfOptions.slice(1).join("="));
      }
    }
  } else {
    // 添加默认滤镜
    await addDefaultComplexFilter(true);
  }

  // 切片
  if (ffmpegOptions.ss) {
    command.inputOptions(`-ss ${ffmpegOptions.ss}`);
    if (ffmpegOptions.encoder !== "copy") {
      command.inputOptions("-copyts");
    }
  }
  if (ffmpegOptions.to) {
    command.inputOptions(`-to ${ffmpegOptions.to}`);
  }

  // 如果不存在滤镜，但存在硬件编码，添加硬件解码
  if (!complexFilter.getFilters().length && ffmpegOptions.decode) {
    const hardware = getHardwareAcceleration(ffmpegOptions.encoder);
    if (hardware === "nvenc") {
      command.inputOptions("-hwaccel cuda");
      command.inputOptions("-hwaccel_output_format cuda");
    } else if (hardware === "qsv") {
      command.inputOptions("-init_hw_device qsv=hw");
      command.inputOptions("-filter_hw_device hw");
    }
  }

  // 如果存在scale_qsv滤镜，添加硬件相关代码
  if (complexFilter.getFilters().some((filter) => filter.filter === "hwupload,scale_qsv")) {
    command.inputOptions("-init_hw_device qsv=hw");
    command.inputOptions("-filter_hw_device hw");
  }

  // 当存在filter存在hwupload_cuda,scale_cuda且在第一个时，需要硬件解码
  if (complexFilter.getFilters()?.[0]?.filter === "hwupload_cuda,scale_cuda") {
    command.inputOptions("-hwaccel cuda");
    command.inputOptions("-hwaccel_output_format cuda");
    complexFilter.getFilters()[0].filter = "scale_cuda";
  } else if (complexFilter.getFilters()?.[0]?.filter === "scale_qsv") {
    // 仅在第一个时，需要硬件解码，其他情况不需要
    command.inputOptions("-hwaccel qsv");
  } else if (complexFilter.getFilters()?.[0]?.filter === "vpp_amf") {
    command.inputOptions("-hwaccel amf");
    command.inputOptions("-init_hw_device amf=amf");
    command.inputOptions("-filter_hw_device amf");
  }

  // 所有主视频输入参数（尤其是 -ss 和 -to）都应放在进度条输入之前。
  if (assFile && files.hotProgress) {
    command
      .input(files.hotProgress.filePath)
      .inputOptions("-framerate", String(files.hotProgress.steps));
  } else if (assFile && files.hotProgressFilePath) {
    command.input(files.hotProgressFilePath);
  }

  // 构建最后的输出内容
  if (complexFilter.getFilters().length) {
    command.complexFilter(complexFilter.getFilters(), complexFilter.getLatestOutputStream());
    command.outputOptions("-map 0:a");
  }
  const ffmpegParams = genFfmpegParams(ffmpegOptions);
  ffmpegParams.forEach((param) => {
    command.outputOptions(param);
  });

  // 编码线程数
  if (ffmpegOptions.encoderThreads && ffmpegOptions.encoderThreads > 0) {
    command.outputOptions(`-threads ${ffmpegOptions.encoderThreads}`);
  }

  return command;
};

/**
 * 弹幕压制
 * @param {object} files 文件相关
 * @param {string} files.videoFilePath 视频文件路径
 * @param {string} files.assFilePath 弹幕文件路径
 * @param {string} files.outputPath 输出文件路径
 * @param {object} files.hotProgress 高能进度条图片和时间信息
 * @param {string} files.hotProgressFilePath 旧版高能进度条视频路径
 * @param {string} files.subtitlePath 字幕文件路径
 * @param {string} files.sourceXmlPath 用于生成临时 ASS 的原始弹幕 XML 路径
 * @param {object} options
 * @param {boolean} options.removeOrigin 是否删除原始文件
 * @param {number} options.startTimestamp 视频录制开始的秒时间戳，默认为0
 * @param {object} ffmpegOptions ffmpeg参数
 */
export const mergeAssMp4 = async (
  files: MergeFiles & { sourceXmlPath?: string },
  options: {
    removeOrigin: boolean;
    startTimestamp?: number;
    override?: boolean;
    timestampFont?: string;
    limitTime?: [] | [string, string];
    autoRun?: boolean;
    removeSubtitle?: boolean;
  } = {
    removeOrigin: false,
    startTimestamp: 0,
    override: true,
    autoRun: false,
  },
  ffmpegOptions: FfmpegOptions = {
    encoder: "libx264",
    audioCodec: "copy",
  },
) => {
  const defaultOptions = {
    removeOrigin: false,
    startTimestamp: 0,
    override: true,
    autoRun: false,
  };
  options = { ...defaultOptions, ...options };
  const videoInput = files.videoFilePath;
  const output = files.outputPath;

  if (!(await pathExists(videoInput))) {
    log.error("mergrAssMp4, file not exist", videoInput);
    throw new Error("输入文件不存在");
  }
  if (!options.override && (await pathExists(output))) {
    log.error("mergrAssMp4, 文件已存在，跳过", output);
    throw new Error(`${output}文件已存在`);
  }

  const assFile = files.assFilePath;
  const progressPath = files.hotProgress?.filePath ?? files.hotProgressFilePath;
  const startTimestamp = options.startTimestamp || 0;
  log.debug("genMergeAssMp4Command start", startTimestamp);
  const command = await genMergeAssMp4Command(files, ffmpegOptions, {
    startTimestamp: startTimestamp,
    timestampFont: options.timestampFont,
  });
  log.debug("mergrAssMp4, command");

  await setFfmpegPath();
  const task = new FFmpegTask(
    command,
    {
      output,
      name: `压制任务:${parse(output).name}`,
      limitTime: options.limitTime,
    },
    {
      onProgress(progress) {
        if (ffmpegOptions.ss) {
          // 单独计算进度条，根据timemark
          const currentTime = timemarkToSeconds(progress.timemark);
          const duration = ffmpegOptions.to
            ? Number(ffmpegOptions.to) - Number(ffmpegOptions.ss)
            : 0;
          return { ...progress, percentage: Math.round((currentTime / duration) * 100) };
        }
        return progress;
      },
      onEnd: async () => {
        if (progressPath) await deleteFile(progressPath);
        // XML 转换出的 ASS 仅供本次压制使用，清理时不受移除源文件开关影响。
        if (files.sourceXmlPath && assFile) {
          await deleteFile(assFile);
        }
        if (options.removeOrigin) {
          await trashItem(videoInput);
          const sourceDanmu = files.sourceXmlPath ?? assFile;
          if (sourceDanmu) {
            await trashItem(sourceDanmu);
          }
        }
        if (files.subtitlePath && options.removeSubtitle) {
          log.info("mergrAssMp4, remove subtitle origin file", files.subtitlePath);
          await fs.unlink(files.subtitlePath);
        }
      },
      onError: async () => {
        if (progressPath) await deleteFile(progressPath);
      },
    },
  );
  if (progressPath) {
    task.emitter.once("task-cancel", () => deleteFile(progressPath));
    task.emitter.once("task-removed-queue", () => {
      if (task.status === "pending") void deleteFile(progressPath);
    });
  }
  log.debug("mergeAssMp4 start task", task.taskId);
  taskQueue.addTask(task, options.autoRun ?? false);

  return task;
};

/**
 * 切割视频
 */
export const cut = async (
  files: { videoFilePath: string; assFilePath?: string; subtitlePath?: string },
  output: string,
  ffmpegOptions: FfmpegOptions,
  option: {
    override?: boolean;
    /** 支持绝对路径和相对路径 */
    savePath?: string;
    /** 1: 保存到原始文件夹，2：保存到特定文件夹 */
    saveType: 1 | 2;
    /** 是否删除字幕文件 */
    removeSubtitle?: boolean;
  },
) => {
  const options = Object.assign(
    {
      override: false,
      removeOrigin: false,
      saveType: 1,
      savePath: "",
    },
    option,
  );
  let outputFile = output;
  if (!path.isAbsolute(output)) {
    let savePath = await parseSavePath(files.videoFilePath, {
      saveType: options.saveType,
      savePath: options.savePath,
    });
    outputFile = path.join(savePath, output);
  }
  log.debug("Cut function call", outputFile);

  return mergeAssMp4(
    {
      videoFilePath: files.videoFilePath,
      assFilePath: files.assFilePath,
      outputPath: outputFile,
      hotProgressFilePath: undefined,
      subtitlePath: files.subtitlePath,
    },
    {
      removeOrigin: false,
      override: options.override,
      removeSubtitle: options.removeSubtitle,
    },
    ffmpegOptions,
  );
};

/**
 * 转码
 */
export const transcode = async (
  input: string,
  /** 文件名非绝对路径，包含后缀 */
  outputName: string,
  ffmpegOptions: FfmpegOptions,
  option: {
    override?: boolean;
    removeOrigin?: boolean;
    /** 支持绝对路径和相对路径 */
    savePath?: string;
    /** 1: 保存到原始文件夹，2：保存到特定文件夹 */
    saveType: 1 | 2;
    /** 限制处理时间 */
    limitTime?: [string, string];
    /** 自动运行 */
    autoRun?: boolean;
  },
) => {
  const options = Object.assign(
    {
      override: false,
      removeOrigin: false,
      saveType: 1,
      savePath: "",
    },
    option,
  );
  let savePath = await parseSavePath(input, options);
  const output = path.join(savePath, outputName);
  return mergeAssMp4(
    {
      videoFilePath: input,
      assFilePath: undefined,
      outputPath: output,
      hotProgressFilePath: undefined,
    },
    {
      removeOrigin: options.removeOrigin,
      override: options.override,
      limitTime: options.limitTime,
      autoRun: options.autoRun ?? false,
    },
    ffmpegOptions,
  );
};

/**
 * 检查无损合并视频文件是否符合要求
 * @param inputFiles 输入文件
 * @returns 检查结果
 */
export const checkMergeVideos = async (
  inputFiles: string[],
): Promise<{
  warnings: string[];
  errors: string[];
}> => {
  if (inputFiles.length < 2) {
    return { warnings: [], errors: [] };
  }
  const videoMetas = await Promise.all(inputFiles.map((file) => readVideoMeta(file)));
  const errors: string[] = [];
  const warnings: string[] = [];

  const videoStream0 = videoMetas[0].streams.find((stream) => stream.codec_type === "video");
  const audioStream0 = videoMetas[0].streams.find((stream) => stream.codec_type === "audio");
  for (const meta of videoMetas) {
    if (meta.format.format_name !== videoMetas[0].format.format_name) {
      errors.push("输入视频容器不一致");
    }
    const videoStream = meta.streams.find((stream) => stream.codec_type === "video");
    const audioStream = meta.streams.find((stream) => stream.codec_type === "audio");

    if (videoStream?.codec_name !== videoStream0?.codec_name) {
      errors.push("输入视频编码器不一致");
    }
    if (audioStream?.codec_name !== audioStream0?.codec_name) {
      errors.push("输入视频音频编码器不一致");
    }
    if (videoStream?.width !== videoStream0?.width) {
      errors.push("输入视频分辨率宽不一致");
    }
    if (videoStream?.height !== videoStream0?.height) {
      errors.push("输入视频分辨率高不一致");
    }
    if (audioStream?.sample_rate !== audioStream0?.sample_rate) {
      errors.push("输入视频音频采样率不一致");
    }
    if (videoStream?.r_frame_rate !== videoStream0?.r_frame_rate) {
      warnings.push("输入视频帧率不一致");
    }
  }

  return {
    warnings,
    errors,
  };
};

export const buildConcatFileList = (inputFiles: string[]) => {
  // concat 列表中，单引号需要先结束引用，在引号外转义后再恢复引用。
  return inputFiles.map((file) => `file '${file.replaceAll("'", "'\\''")}'`).join("\n");
};

export class VideoMergeOutputConflictError extends Error {
  constructor() {
    super("合并输出不能与输入视频指向同一文件，请选择其他输出文件");
  }
}

async function checkMergeOutput(inputFiles: string[], outputFile: string) {
  // FFmpeg 也接受带 file: 前缀的本地路径。
  const outputPath = outputFile.replace(/^file:/, "");
  const inputPaths = inputFiles.map((file) => file.replace(/^file:/, ""));
  if (inputPaths.some((input) => path.relative(input, outputPath) === "")) {
    throw new VideoMergeOutputConflictError();
  }

  // stat 会跟随符号链接，通过设备号和文件编号也能识别不同路径的硬链接。
  const output = await stat(outputPath, { bigint: true }).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
  });
  if (!output) return;

  for (const file of inputPaths) {
    const input = await stat(file, { bigint: true });
    if (input.dev === output.dev && input.ino === output.ino) {
      throw new VideoMergeOutputConflictError();
    }
  }
}

/**
 * 合并视频
 * @param inputFiles 输入文件
 * @param options 选项
 */
export const mergeVideos = async (
  inputFiles: string[],
  options: VideoMergeOptions = {
    removeOrigin: false,
    saveOriginPath: false,
    keepFirstVideoMeta: false,
  },
) => {
  if (!inputFiles || inputFiles.length < 2) {
    throw new Error("inputVideos length must be greater than 1");
  }

  let outputFile: string | undefined = undefined;
  if (options.saveOriginPath) {
    const { dir, name } = path.parse(inputFiles[0]);
    const filePath = path.join(dir, `${name}-合并.mp4`);

    outputFile = await getUnusedFileName(filePath);
  } else {
    outputFile = options.output;
  }
  if (!outputFile) {
    throw new Error("output is required or saveOriginPath should be true");
  }
  await checkMergeOutput(inputFiles, outputFile);
  await setFfmpegPath();

  const fileTxtPath = join(getTempPath(), `${uuid()}.txt`);
  await fs.writeFile(fileTxtPath, buildConcatFileList(inputFiles));

  const command = ffmpeg(fileTxtPath).inputOptions("-f concat").inputOptions("-safe 0");
  if (options.keepFirstVideoMeta) {
    command.input(inputFiles[0]).outputOptions("-map 0").outputOptions(`-map_metadata 1`);
  }
  command.outputOptions("-c copy").output(outputFile);

  let duration = 1;
  let videoMetas: Awaited<ReturnType<typeof readVideoMeta>>[] = [];
  try {
    videoMetas = await Promise.all(inputFiles.map((file) => readVideoMeta(file)));
    duration = sumBy(videoMetas, (meta) => Number(meta?.format?.duration ?? 0));
  } catch (error) {
    log.error("mergeVideos, read video meta error", error);
  }
  // 时长仅用来计算进度，优先保持任务进行
  if (!duration) {
    log.error("mergeVideos, read video meta duration error", videoMetas);
    duration = 1;
  }

  const task = new FFmpegTask(
    command,
    {
      output: outputFile,
      name: `合并视频任务: ${path.dirname(inputFiles[0])}等文件`,
    },
    {
      onProgress(progress) {
        const currentTime = timemarkToSeconds(progress.timemark);

        return { ...progress, percentage: Math.round((currentTime / duration) * 100) };
      },
      onEnd: async () => {
        fs.remove(fileTxtPath);
        if (options.removeOrigin) {
          await Promise.all(inputFiles.map((videoInput) => trashItem(videoInput)));
        }
      },
      onError: async () => {
        fs.remove(fileTxtPath);
      },
    },
  );

  taskQueue.addTask(task, false);
  return {
    status: "success",
    text: "添加到任务队列",
    taskId: task.taskId,
  };
};

export const promiseTask = async (task: AbstractTask) => {
  return new Promise((resolve, reject) => {
    task.on("task-end", () => {
      resolve(task.output);
    });
    task.on("task-error", ({ error }) => {
      reject(new Error(error));
    });
    task.on("task-cancel", () => {
      reject(new Error("任务取消"));
    });
  });
};

// 先缩放后渲染时，进度条要与缩放后的画面等宽（包括自动宽度和等比缩放）。
function getHotProgressWidth(
  width: number | undefined,
  height: number | undefined,
  options: FfmpegOptions,
) {
  const { resolutionWidth: w, resolutionHeight: h } = options;
  if (selectScaleMethod(options) !== "before" || !w || !h || !width || !height) return width;
  if (h < 0) return w > 0 ? w : width;
  const scaled = (width * h) / height;
  if (w < 0) return Math.round(scaled / -w) * -w;
  if (options.pkOptimize || options.forceOriginalAspectRatio === "decrease") {
    return Math.min(w, Math.round(scaled));
  }
  if (options.forceOriginalAspectRatio === "increase") return Math.max(w, Math.round(scaled));
  return w;
}

/**
 * 烧录字幕到视频
 */
export const burn = async (
  files: { videoFilePath: string; subtitleFilePath: string },
  output: string,
  options: {
    danmaOptions: DanmuConfig;
    ffmpegOptions: FfmpegOptions;
    hotProgressOptions: Omit<HotProgressOptions, "videoPath">;
    hasHotProgress: boolean;
    /** 跳过弹幕转换、渲染和高能进度条，仍读取 XML 时间戳 */
    ignoreDanmu?: boolean;
    override?: boolean;
    removeOrigin?: boolean;
    /** 支持绝对路径和相对路径 */
    savePath?: string;
    /** 1: 保存到原始文件夹，2：保存到特定文件夹 */
    saveType?: 1 | 2;
    limitTime?: [string, string];
  },
) => {
  if (options.ffmpegOptions.encoder === "copy") {
    throw new Error("视频编码不能为copy");
  }

  const { videoFilePath, subtitleFilePath } = files;
  let assFilePath: string | undefined = options.ignoreDanmu ? undefined : subtitleFilePath;
  let sourceXmlPath: string | undefined;
  let startTimestamp = 0;
  let timestampFont: string | undefined = undefined;

  const hasHotProgress = options.hasHotProgress || false;
  const override = options.override || false;
  const removeOrigin = options.removeOrigin || false;

  const videoMeta = await readVideoMeta(videoFilePath);
  const videoStream = videoMeta.streams.find((stream) => stream.codec_type === "video");
  const { width, height } = videoStream || {};
  const duration = videoMeta.format.duration;

  // 弹幕转换
  if (subtitleFilePath.endsWith(".xml")) {
    if (!options.ignoreDanmu) {
      if (await isEmptyDanmu(subtitleFilePath)) {
        throw new Error("弹幕文件为空，无需压制");
      }
      const name = uuid();
      const danmaOptions = options.danmaOptions;
      // 开启跟随视频分辨率
      if (danmaOptions.resolutionResponsive && width && height) {
        danmaOptions.resolution[0] = width;
        danmaOptions.resolution[1] = height;
      }
      const task = await convertXml2Ass(
        {
          input: subtitleFilePath,
          output: name,
        },
        options.danmaOptions,
        {
          saveRadio: 2,
          savePath: getTempPath(),
          // 时间戳和高能进度条仍需读取 XML，等视频压制成功后再清理。
          removeOrigin: false,
        },
      );
      log.debug("convertXml2Ass task start", task.taskId);
      await promiseTask(task);
      log.debug("convertXml2Ass task end", task.taskId);
      assFilePath = task.output!;
      sourceXmlPath = subtitleFilePath;
    }
    if (options.ffmpegOptions.addTimestamp) {
      startTimestamp = await readXmlTimestamp(subtitleFilePath);
      log.debug("readXmlTimestamp end", startTimestamp);
    }
    if (options.ffmpegOptions.timestampFollowDanmu) {
      timestampFont = options.danmaOptions.fontname;
    }
  }
  // 烧录
  let outputFile = output;
  if (!path.isAbsolute(output)) {
    let savePath = await parseSavePath(videoFilePath, {
      saveType: options.saveType,
      savePath: options.savePath,
    });
    outputFile = path.join(savePath, output);
  }
  let hotProgress: HotProgressOverlay | undefined;
  if (hasHotProgress && !options.ignoreDanmu) {
    hotProgress = await genHotProgress(subtitleFilePath, {
      ...options.hotProgressOptions,
      width: getHotProgressWidth(width, height, options.ffmpegOptions),
      duration,
    });
  }

  try {
    return await mergeAssMp4(
      {
        videoFilePath,
        assFilePath,
        sourceXmlPath,
        outputPath: outputFile,
        hotProgress,
      },
      {
        removeOrigin,
        override,
        startTimestamp,
        timestampFont,
        limitTime: options.limitTime,
      },
      options.ffmpegOptions,
    );
  } catch (error) {
    if (hotProgress) await deleteFile(hotProgress.filePath);
    throw error;
  }
};

/**
 * 提取视频
 */
export const addExtractAudioTask = async (
  videoFilePath: string,
  outputFilePath: string,
  options: {
    override?: boolean;
    /** 支持绝对路径和相对路径 */
    savePath?: string;
    /** 1: 保存到原始文件夹，2：保存到特定文件夹 */
    saveType: 1 | 2;
    limitTime?: [string, string];
    autoRun?: boolean;
    addQueue?: boolean;
    // 单位：秒
    startTime?: number;
    // 单位：秒
    endTime?: number;
    format?: "pcm_s16le" | "libmp3lame";
    audioBitrate?: number | string;
    sampleRate?: number;
    /** 音频滤镜 */
    audioFilter?: string;
  },
) => {
  const opts = Object.assign(
    {
      override: false,
      removeOrigin: false,
      saveType: 1,
      savePath: "",
      format: "pcm_s16le",
    },
    options,
  );
  let savePath = await parseSavePath(videoFilePath, opts);
  const output = path.join(savePath, outputFilePath);
  const command = ffmpeg(videoFilePath)
    .outputOptions("-vn")
    .outputOptions(`-acodec ${opts.format}`)
    .outputOptions("-ac 1")
    .output(output);
  if (opts.audioBitrate) {
    command.outputOptions(`-ab ${opts.audioBitrate}`);
  }
  if (opts.sampleRate) {
    command.outputOptions(`-ar ${opts.sampleRate}`);
  }
  if (opts.startTime) {
    command.inputOptions(`-ss ${opts.startTime}`);
  }
  if (opts.endTime) {
    command.inputOptions(`-to ${opts.endTime}`);
  }
  if (opts.audioFilter) {
    command.audioFilters(opts.audioFilter);
  }

  const task = new FFmpegTask(
    command,
    {
      output,
      name: `提取音频任务: ${path.basename(videoFilePath)}`,
    },
    {},
  );
  if (opts.addQueue ?? true) {
    taskQueue.addTask(task, opts.autoRun ?? false);
  } else {
    task.exec();
  }
  return task;
};
