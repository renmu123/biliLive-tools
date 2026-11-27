import dns from "node:dns";
import fs from "fs-extra";
import { createContainer, asValue, asClass } from "awilix";
import { default as checkDiskSpace } from "check-disk-space";

export * from "./presets/index.js";
import { taskQueue, TaskQueue } from "./task/task.js";
import { appConfig, AppConfig } from "./config.js";
import { DanmuPreset, VideoPreset, FFmpegPreset, SubtitleStylePreset } from "./presets/index.js";
import { setFfmpegPath } from "./task/video.js";
import logger, { initLogger, setLogLevel } from "./utils/log.js";
import { migrateBiliUser, checkBiliAccountLoop } from "./task/bili.js";
import { checkDouyuAccountLoop } from "./recorder/douyu.js";
import BiliCheckQueue from "./task/BiliCheckQueue.js";
import { createInterval as checkSubLoop } from "./video/videoSub.js";
import { check as checkVirtualRecordLoop } from "./task/virtualRecord.js";
import { createRecorderManager } from "./recorder/index.js";
import { sendNotify } from "./notify.js";
import { initDB } from "./db/index.js";
import { statisticsService } from "./db/index.js";
import { createConfigBackup, startAutoBackup } from "./backup.js";

import type { GlobalConfig } from "@biliLive-tools/types";

dns.setDefaultResultOrder("ipv4first");

export interface GlobalContainer {
  appConfig: AppConfig;
  logger: Console;
  globalConfig: GlobalConfig;
  taskQueue: TaskQueue;
  commentQueue: BiliCheckQueue;
  danmuPreset: DanmuPreset;
  videoPreset: VideoPreset;
  ffmpegPreset: FFmpegPreset;
  subtitleStylePreset: SubtitleStylePreset;
  recorderManager: Awaited<ReturnType<typeof createRecorderManager>>;
}

const container = createContainer<GlobalContainer>();

const init = async (config: GlobalConfig) => {
  appConfig.init(config.configPath, {
    ffmpegPath: config.defaultFfmpegPath,
    ffprobePath: config.defaultFfprobePath,
    danmuFactoryPath: config.defaultDanmakuFactoryPath,
    mesioPath: config.defaultMesioPath,
    bililiveRecorderPath: config.defaultBililiveRecorderPath,
    audiowaveformPath: config.defaultAudioWaveformPath,
  });
  const logLevel = appConfig.get("logLevel");
  initLogger(config.logPath, logLevel);

  appConfig.on("update", (newData, oldData) => {
    if (newData.logLevel !== oldData.logLevel) {
      setLogLevel(newData.logLevel);
    }
  });

  initDB(config.userDataPath);

  container.register({
    appConfig: asValue(appConfig),
    logger: asValue(console),
    globalConfig: asValue(config),
    taskQueue: asValue(taskQueue),
    commentQueue: asClass(BiliCheckQueue).singleton(),
    danmuPreset: asClass(DanmuPreset).singleton(),
    videoPreset: asClass(VideoPreset).singleton(),
    ffmpegPreset: asClass(FFmpegPreset).singleton(),
    subtitleStylePreset: asClass(SubtitleStylePreset).singleton(),
  });
  const recorderManager = await createRecorderManager(appConfig);
  container.register({
    recorderManager: asValue(recorderManager),
  });

  await migrate();
  void startAutoBackup(appConfig, config, () =>
    createConfigBackup(config, container.resolve("videoPreset")),
  ).catch((error) => logger.error("初始化自动备份失败", error));
  setFfmpegPath();
  try {
    const commentQueue = container.resolve("commentQueue");
    commentQueue.checkLoop();
    checkBiliAccountLoop();
    void checkDouyuAccountLoop();
    checkDiskSpaceLoop();
    checkSubLoop();
    checkVirtualRecordLoop();
  } catch (error) {
    logger.error("初始化失败", error);
  }
  // 设置开始时间
  statisticsService.addOrUpdate({
    where: { stat_key: "start_time" },
    create: { stat_key: "start_time", value: Date.now().toString() },
  });
  return container;
};

// 迁移数据
const migrate = async () => {
  await migrateBiliUser();
};

const checkDiskSpaceLoop = async () => {
  setInterval(
    async () => {
      const config = appConfig.getAll();
      const threshold = config?.notification?.task?.diskSpaceCheck?.threshold ?? 10;
      if (config?.notification?.task?.diskSpaceCheck?.values?.includes("bilirecorder")) {
        if (
          config?.webhook?.recoderFolder &&
          (await fs.pathExists(config?.webhook?.recoderFolder))
        ) {
          // @ts-ignore
          const diskInfo = await checkDiskSpace(config?.webhook?.recoderFolder);
          if (diskInfo.free < threshold * 1024 * 1024 * 1024) {
            console.warn("录播姬磁盘空间不足，请及时处理");
            sendNotify("空间不足", "录播姬磁盘空间不足，请及时处理", {
              type: "diskSpaceCheck",
              context: {
                event: "disk_space_low",
                eventLabel: "磁盘空间不足",
                diskTarget: "bilirecorder",
                thresholdGb: threshold,
                path: config?.webhook?.recoderFolder,
              },
            });
          }
        }
      }
      if (config?.notification?.task?.diskSpaceCheck?.values?.includes("bililiveTools")) {
        if (config?.recorder?.savePath && (await fs.pathExists(config?.recorder?.savePath))) {
          // @ts-ignore
          const diskInfo = await checkDiskSpace(config?.recorder?.savePath);
          if (diskInfo.free < threshold * 1024 * 1024 * 1024) {
            console.warn("biliLiveTools录制磁盘空间不足，请及时处理");
            sendNotify("空间不足", "biliLiveTools录制磁盘空间不足，请及时处理", {
              type: "diskSpaceCheck",
              context: {
                event: "disk_space_low",
                eventLabel: "磁盘空间不足",
                diskTarget: "bililiveTools",
                thresholdGb: threshold,
                path: config?.recorder?.savePath,
              },
            });
          }
        }
      }
    },
    1000 * 60 * 60 * 2,
  );
};

export { init, AppConfig, appConfig, TaskQueue, migrate, container };
