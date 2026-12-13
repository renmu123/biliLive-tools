import path from "node:path";

import fs from "fs-extra";
import axios from "axios";
import { live, video } from "douyu-api";
import filenamify from "filenamify";
import { provider as providerForDouYu } from "@bililive-tools/douyu-recorder";

import { videoSubService, videoSubDataService } from "../db/index.js";
import { appConfig } from "../config.js";
import logger from "../utils/log.js";
import douyu from "./douyu.js";
import huya from "./huya.js";
import { sleep } from "../utils/index.js";

import type { VideoSubItem } from "../db/model/videoSub.js";

type ItemScanState = {
  running: boolean;
  lastScanTime: number;
  lastResult: "success" | "error" | null;
  lastError: string | null;
};

const itemScanStates = new Map<number, ItemScanState>();
const itemRuns = new Map<number, Promise<void>>();
let globalScanPromise: Promise<void> | null = null;
let lastGlobalScanTime = 0;
let nextScanTime = 0;

export function getStatus() {
  const items = videoSubService.list();
  return {
    running: globalScanPromise !== null,
    lastScanTime: lastGlobalScanTime,
    nextScanTime,
    intervalMinutes: Math.max(1, appConfig?.data?.video?.subCheckInterval ?? 60),
    totalCount: items.length,
    activeCount: items.filter((item) => item.enable).length,
    items: items.map((item) => {
      const state = itemScanStates.get(item.id);
      const summary = videoSubDataService.getSummary({
        platform: item.platform,
        subId: item.subId,
      });
      return {
        id: item.id,
        running: state?.running ?? false,
        lastScanTime: state?.lastScanTime ?? item.lastRunTime,
        lastResult: state?.lastResult ?? (item.lastRunTime ? "success" : null),
        lastError: state?.lastError ?? null,
        ...summary,
      };
    }),
  };
}

/**
 * 保存订阅
 */
export function add(data: Parameters<typeof videoSubService.add>[0]) {
  const item = videoSubService.query({
    platform: data.platform,
    subId: data.subId,
  });
  if (item) throw new Error("已存在相同订阅");

  const id = Number(videoSubService.add(data));
  void check(id).catch((error) => logger.error(`初始化订阅${data.name}失败`, error));
  return id;
}

/**
 * 删除订阅
 */
export function remove(id: number) {
  return videoSubService.delete(id);
}

/**
 * 更新订阅
 */
export function update(data: Parameters<typeof videoSubService.update>[0]) {
  return videoSubService.update(data);
}

/**
 * 解析url，查看是否支持
 * @param url
 */
export async function parse(url: string): Promise<Parameters<typeof videoSubService.add>[0]> {
  const douyuMathReg = /https?:\/\/(?:.*?\.)?douyu.com\//;
  const huyaMathReg = /https?:\/\/(?:.*?\.)?huya.com\//;
  if (douyuMathReg.test(url)) {
    const res = await providerForDouYu.resolveChannelInfoFromURL(url);
    if (!res) {
      throw new Error("解析失败，请检查链接");
    }
    const room_id = res.id;
    const roomInfo = await live.getRoomInfo(Number(room_id));
    return {
      name: roomInfo.room.nickname,
      subId: roomInfo.room.up_id,
      platform: "douyu",
      enable: true,
      roomId: room_id,
      options: {
        danma: true,
        sendWebhook: false,
        quality: "highest",
      },
    };
  } else if (huyaMathReg.test(url)) {
    const res = await axios.get<string>(url);
    const html = res.data;
    const match = html.match(/var hyPlayerConfig = ({[^]+?};)/);
    const hyPlayerConfigString = match?.[1];
    if (!hyPlayerConfigString) {
      throw new Error(`解析失败，请检查链接: ${url}`);
    }

    const hyPlayerConfig = new Function(`return ${hyPlayerConfigString}`)();
    const gameLiveInfo = hyPlayerConfig?.stream?.data?.[0]?.gameLiveInfo;
    if (!gameLiveInfo) {
      throw new Error(`解析失败，请检查链接: ${url}`);
    }
    return {
      name: gameLiveInfo.nick,
      subId: gameLiveInfo.uid,
      platform: "huya",
      enable: true,
      roomId: String(gameLiveInfo.profileRoom),
      options: {
        danma: false,
        sendWebhook: false,
        quality: "highest",
      },
    };
  } else {
    throw new Error("不支持的平台");
  }
}

async function downloadDouyuVideo(videoId: string, item: VideoSubItem) {
  const videoData = await video.parseVideo(`https://v.douyu.com/show/${videoId}`);
  const rawName = videoData.ROOM.name;
  const name = filenamify(rawName, { replacement: "_" });
  let output = path.join(appConfig.data.video.subSavePath, `${name}.mp4`);

  const task = await douyu.download(output, videoData.decodeData, {
    danmu: item.options.danma ? "xml" : "none",
    override: false,
    resoltion: item.options.quality,
    vid: videoData.ROOM.vid,
    danmuMeta: {
      platform: "douyu",
      user_name: videoData.ROOM.author_name,
      room_id: videoData.DATA.content.room_id,
      room_title: videoData.DATA.content.title,
      live_start_time: new Date(videoData?.DATA?.liveShow?.starttime * 1000).toISOString(),
      video_start_time: new Date(videoData?.DATA?.content?.start_time * 1000).toISOString(),
    },
  });
  return new Promise((resolve, reject) => {
    task.on("task-end", async () => {
      if (item.options.sendWebhook) {
        // 发送webhook
        const webhookUrl = `http://127.0.0.1:${appConfig.data.port}/webhook/custom`;
        await axios.post(webhookUrl, {
          event: "FileOpening",
          filePath: output,
          roomId: videoData.DATA.content.room_id,
          time: new Date(videoData.DATA.content.start_time * 1000).toISOString(),
          title: rawName,
          username: videoData.ROOM.author_name,
          platform: "douyu",
          software: "biliLive-tools",
        });
        await sleep(4000);
        await axios.post(webhookUrl, {
          event: "FileClosed",
          filePath: output,
          roomId: videoData.DATA.content.room_id,
          time: new Date(
            (videoData.DATA.content.start_time +
              Math.floor(videoData.DATA.content.video_duration)) *
              1000,
          ).toISOString(),
          title: rawName,
          username: videoData.ROOM.author_name,
          platform: "douyu",
          software: "biliLive-tools",
        });
      }
      resolve(output);
    });
    task.on("task-error", (err) => {
      logger.error("下载失败", err);
      reject(err);
    });
  });
}

async function downloadHuyaVideo(videoId: string, item: VideoSubItem) {
  // 解析视频信息
  const videoData = await huya.parseVideo(videoId);
  const rawName = videoData.moment.title;
  const name = filenamify(rawName, { replacement: "_" });
  const output = path.join(appConfig.data.video.subSavePath, `${name}.mp4`);

  // 获取最高(或指定)清晰度的视频链接
  const definitions = videoData.moment.videoInfo.definitions;
  let videoUrl = "";

  if (item.options.quality === "highest") {
    // 获取最高清晰度
    videoUrl = definitions[0].m3u8;
  } else {
    // 查找指定清晰度
    const targetDef = definitions.find((def) => def.definition === item.options.quality);
    videoUrl = targetDef ? targetDef.m3u8 : definitions[0].m3u8;
  }
  if (!videoUrl) {
    throw new Error("无法找到对应的流");
  }

  // 下载视频
  const task = await huya.download(output, videoUrl, {
    override: false,
  });

  return new Promise((resolve, reject) => {
    task.on("task-end", async () => {
      if (item.options.sendWebhook) {
        // 发送webhook
        const webhookUrl = `http://127.0.0.1:${appConfig.data.port}/webhook/custom`;
        await axios.post(webhookUrl, {
          event: "FileOpening",
          filePath: output,
          roomId: item.roomId,
          time: new Date().toISOString(),
          title: rawName,
          username: item.name,
          platform: "huya",
          software: "biliLive-tools",
        });
        await sleep(4000);
        await axios.post(webhookUrl, {
          event: "FileClosed",
          filePath: output,
          roomId: item.roomId,
          time: new Date().toISOString(),
          title: rawName,
          username: item.name,
          platform: "huya",
          software: "biliLive-tools",
        });
      }
      resolve(output);
    });

    task.on("task-error", (err) => {
      logger.error("下载失败", err);
      reject(err);
    });
  });
}

async function getReplayIds(item: VideoSubItem) {
  if (item.platform === "huya") {
    const replayList = await huya.parseReplayList(item.subId);
    return replayList.slice(0, 1).map((video) => String(video.vid));
  }
  if (item.platform !== "douyu") throw new Error("不支持的平台");

  const replayList = await video.getReplayList({
    up_id: item.subId,
    page: 1,
    limit: 1,
  });
  const videoIds = new Set<string>();
  for (const replay of replayList.list) {
    for (const { hash_id } of replay.video_list) {
      const videos = await video.getVideos(hash_id, item.subId);
      for (const segment of videos.list) videoIds.add(segment.hash_id);
    }
  }
  return [...videoIds];
}

async function runTask(item: VideoSubItem) {
  // 首次成功检查只记录基线。即使列表为空也更新时间，失败则留待下次重试。
  const baseline = item.lastRunTime === 0;
  const videoIds = await getReplayIds(item);
  const { platform, subId } = item;
  const recorded = new Set(videoSubDataService.list({ platform, subId }).map((row) => row.videoId));
  const download = platform === "douyu" ? downloadDouyuVideo : downloadHuyaVideo;
  for (const videoId of videoIds) {
    if (recorded.has(videoId)) continue;
    videoSubDataService.add({
      subId,
      platform,
      videoId,
      completed: baseline ? 0 : 1,
      retry: 0,
    });
    if (baseline) continue;
    try {
      await download(videoId, item);
    } catch (error) {
      logger.error(`下载视频${videoId}失败`, error);
      throw error;
    }
  }

  // 更新订阅时间
  videoSubService.updateLastRunTime({
    id: item.id,
    lastRunTime: new Date().getTime(),
  });
}

export async function check(id: number) {
  const item = videoSubService.query({ id });
  if (!item) {
    throw new Error("不存在的订阅");
  }
  if (item.lastRunTime && !appConfig?.data?.video?.subSavePath) {
    throw new Error("请先设置下载路径");
  }
  await runItem(item);
}

function runItem(item: VideoSubItem) {
  const existingRun = itemRuns.get(item.id);
  if (existingRun) return existingRun;

  const state: ItemScanState = itemScanStates.get(item.id) ?? {
    running: false,
    lastScanTime: item.lastRunTime,
    lastResult: item.lastRunTime ? "success" : null,
    lastError: null,
  };
  state.running = true;
  itemScanStates.set(item.id, state);
  const run = Promise.resolve().then(async () => {
    try {
      await runTask(item);
      state.lastResult = "success";
      state.lastError = null;
    } catch (error) {
      state.lastResult = "error";
      state.lastError = error instanceof Error ? error.message : String(error);
      throw error;
    } finally {
      state.running = false;
      state.lastScanTime = Date.now();
      itemRuns.delete(item.id);
    }
  });
  itemRuns.set(item.id, run);
  return run;
}

function getScanItems() {
  const items = videoSubService.list().filter((item) => item.enable);
  if (!items.length || appConfig?.data?.video?.subSavePath) return items;

  // 未设置下载目录时，仍可为首次检查失败的订阅补建基线。
  const pending = items.filter((item) => item.lastRunTime === 0);
  if (!pending.length) throw new Error("请先设置下载路径");
  return pending;
}

function runCheckAll(items: VideoSubItem[]) {
  globalScanPromise = Promise.resolve().then(async () => {
    try {
      if (items.some((item) => item.lastRunTime)) {
        await fs.ensureDir(appConfig.data.video.subSavePath);
      }

      for (const item of items) {
        try {
          await check(item.id);
        } catch (error) {
          logger.error(`订阅${item.name}失败`, error);
        }
      }
    } finally {
      lastGlobalScanTime = Date.now();
      globalScanPromise = null;
    }
  });
  return globalScanPromise;
}

export async function checkAll() {
  return globalScanPromise ?? runCheckAll(getScanItems());
}

export function startCheckAll() {
  if (globalScanPromise) return false;
  void runCheckAll(getScanItems()).catch((error) => logger.error("手动检查订阅失败", error));
  return true;
}

export async function createInterval() {
  try {
    await checkAll();
  } catch (error) {
    logger.error("检查订阅失败", error);
  } finally {
    const interval = Math.max(1, appConfig?.data?.video?.subCheckInterval ?? 60);
    nextScanTime = Date.now() + interval * 60 * 1000;
    setTimeout(
      () => {
        nextScanTime = 0;
        void createInterval();
      },
      interval * 60 * 1000,
    );
  }
}

export default {
  list: () => videoSubService.list(),
  add,
  remove,
  update,
  parse,
  check,
  checkAll,
  startCheckAll,
  getStatus,
  createInterval,
};
