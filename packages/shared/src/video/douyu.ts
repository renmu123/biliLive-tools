import path from "node:path";
import fs from "fs-extra";

import { video, convert2Xml } from "douyu-api";
import M3U8Downloader from "@renmu/m3u8-downloader";

import { taskQueue, DouyuDownloadVideoTask } from "../task/task.js";
import { getBinPath, transcode } from "../task/video.js";
import { uuid } from "../utils/index.js";
import { getTempPath, replaceExtName, sleep } from "../utils/index.js";
import logger from "../utils/log.js";

import type { Video } from "douyu-api";

/**
 * 获取所有清晰度的视频流
 */
const getAvailableStreams = async (data: string) => {
  const res = await video.getStreamUrls(data);
  const streams = Object.values(res.thumb_video);
  streams.sort((a, b) => {
    return b.bit_rate - a.bit_rate;
  });
  return streams;
};

/**
 * 获取视频流
 */
const getStream = async (
  data: string,
  resoltion: "highest" | string,
): Promise<undefined | string> => {
  const streams = await getAvailableStreams(data);
  if (resoltion === "highest") {
    return streams[0].url;
  } else {
    return streams.find((item) => item.stream_type === resoltion)?.url;
  }
};

/**
 * 下载斗鱼录播视频
 */
async function download(
  output: string,
  decodeData: string,
  options: {
    danmu: "none" | "xml" | "ass";
    resoltion: "highest" | string;
    override?: boolean;
    vid?: string;
    danmuMeta?: {
      user_name?: string;
      room_id?: string;
      room_title?: string;
      live_start_time?: string;
      video_start_time?: string;
      platform?: "douyu";
    };
  },
) {
  const mp4Output = replaceExtName(output, ".mp4");
  if ((await fs.pathExists(mp4Output)) && !options.override) throw new Error(`${mp4Output}已存在`);
  if (options.danmu !== "none" && !options.vid) throw new Error("下载弹幕时vid不能为空");

  const { dir, name } = path.parse(output);
  const tsOutput = path.join(dir, `${name}.ts`);
  if (await fs.pathExists(tsOutput)) {
    throw new Error(`${tsOutput}已存在，您可以直接执行转封装命令，或者删除后重新下载`);
  }

  let m3u8Url = await getStream(decodeData, options.resoltion);
  if (!m3u8Url) {
    // 如果没有分辨率对应的流，那么获取最大分辨率的视频
    m3u8Url = await getStream(decodeData, "highest");
  }
  if (!m3u8Url) throw new Error("无法找到对应的流");

  const { ffmpegPath } = getBinPath();
  const downloader = new M3U8Downloader(m3u8Url, tsOutput, {
    convert2Mp4: false,
    ffmpegPath: ffmpegPath,
    segmentsDir: path.join(getTempPath(), uuid()),
  });

  const task = new DouyuDownloadVideoTask(
    downloader,
    {
      name: `下载任务：${path.parse(output).name}`,
    },
    {
      onEnd: async () => {
        if (options.danmu !== "none" && options.vid) {
          try {
            const danmu = await video.getVideoDanmu(options.vid);
            const xml = convert2Xml(danmu, options.danmuMeta || {});
            await fs.writeFile(
              path.join(path.dirname(output), `${path.parse(output).name}.xml`),
              xml,
            );
          } catch (error) {
            logger.error(`下载弹幕失败: ${error}`);
          }
        }

        const outputName = `${name}.mp4`;
        await sleep(2000);
        await transcode(
          tsOutput,
          outputName,
          { encoder: "copy", audioCodec: "copy" },
          {
            saveType: 2,
            savePath: dir,
            override: true,
            removeOrigin: true,
            autoRun: true,
          },
        );
      },
    },
  );
  taskQueue.addTask(task, false);

  return task;
}

/**
 * 构建视频页链接
 */
const buildVideoUrl = (videoId: string) => {
  return `https://v.douyu.com/show/${videoId}`;
};

/**
 * 解析视频
 */
const parseVideo = async (url: string) => {
  const videoData = await video.parseVideo(url);
  const res = await video.getVideos(videoData.ROOM.vid, videoData.ROOM.up_id);

  let videoList: Video[] = [];
  if (!res?.list?.length) {
    return [videoData];
  }

  await Promise.all(
    res.list.map(async (item) => {
      const videoData = await video.parseVideo(buildVideoUrl(item.hash_id));
      videoList.push(videoData);
    }),
  );
  videoList = videoList.sort((a, b) => a?.DATA?.content?.start_time - b?.DATA?.content?.start_time);
  return videoList;
};

const downloadDanmu = async (
  vid: string,
  output: string,
  override: boolean,
  meta?: {
    user_name?: string;
    room_id?: string;
    room_title?: string;
    live_start_time?: string;
    video_start_time?: string;
    platform?: "douyu";
  },
) => {
  if ((await fs.pathExists(output)) && !override) throw new Error(`${output}已存在`);
  const danmu = await video.getVideoDanmu(vid);
  const xml = convert2Xml(danmu, meta || {});
  await fs.writeFile(output, xml);
  return output;
};

export async function getReplayList(
  subId: string,
  opts: {
    page?: number;
    limit?: number;
  },
) {
  const replayList = await video.getReplayList({
    up_id: subId,
    page: opts.page ?? 1,
    limit: opts.limit ?? 20,
  });
  return replayList;
}

export default { download, parseVideo, getAvailableStreams, downloadDanmu, getReplayList };
