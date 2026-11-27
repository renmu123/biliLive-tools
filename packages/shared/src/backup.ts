import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { pipeline } from "node:stream/promises";
import fs from "fs-extra";
import JSZip from "jszip";
import { backupDB, statisticsService } from "./db/index.js";
import logger from "./utils/log.js";

import type { AppConfig } from "./config.js";
import type { VideoPreset } from "./presets/videoPreset.js";
import type { GlobalConfig } from "@biliLive-tools/types";

const LAST_BACKUP_TIME_KEY = "auto_backup_last_time";

/** 手动导出与自动备份使用相同的归档格式，可通过导入配置恢复。 */
export async function createConfigBackup(config: GlobalConfig, preset: Pick<VideoPreset, "list">) {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "bililive-backup-"));
  try {
    const dbPath = path.join(tempDir, "app.db");
    await backupDB(dbPath);
    const zip = new JSZip();
    await Promise.all(
      [
        config.configPath,
        config.videoPresetPath,
        config.danmuPresetPath,
        config.ffmpegPresetPath,
        dbPath,
      ].map(async (file) => {
        if (await fs.pathExists(file)) zip.file(path.basename(file), await fs.readFile(file));
      }),
    );
    const usedImages = new Set(
      (await preset.list())
        .map((item) => item.config.cover)
        .filter((cover) => cover && !path.isAbsolute(cover)),
    );
    const coverPath = path.join(config.userDataPath, "cover");
    if (await fs.pathExists(coverPath)) {
      for (const entry of await fs.readdir(coverPath, { withFileTypes: true })) {
        if (entry.isFile() && usedImages.has(entry.name)) {
          zip
            .folder("cover")
            ?.file(entry.name, await fs.readFile(path.join(coverPath, entry.name)));
        }
      }
    }
    return zip.generateNodeStream({ type: "nodebuffer" });
  } finally {
    await fs.remove(tempDir);
  }
}

/** 每小时检查一次，避免备份间隔超过 Node 定时器上限，并在重启后继续计时。 */
export async function startAutoBackup(
  appConfig: AppConfig,
  config: Pick<GlobalConfig, "userDataPath" | "version">,
  createBackup: () => ReturnType<typeof createConfigBackup>,
) {
  let running = false;
  let stopped = false;
  let retryAfter = 0;
  const saveTime = (time: number) => {
    statisticsService.addOrUpdate({
      where: { stat_key: LAST_BACKUP_TIME_KEY },
      create: { stat_key: LAST_BACKUP_TIME_KEY, value: time.toString() },
    });
  };
  const check = async () => {
    if (running || stopped) return;
    running = true;
    let partialPath: string | undefined;
    try {
      const settings = appConfig.get("autoBackup");
      if (!settings?.enabled) return;
      const interval = settings.interval * 60 * 60 * 1000;
      if (!Number.isSafeInteger(settings.interval) || settings.interval < 1) return;
      const now = Date.now();
      if (now < retryAfter) return;
      const directory = settings.directory.trim() || path.join(config.userDataPath, "backup");
      if (!path.isAbsolute(directory)) throw new Error("自动备份目录必须是绝对路径");
      const lastBackupTime = Number(statisticsService.query(LAST_BACKUP_TIME_KEY)?.value);
      if (!Number.isFinite(lastBackupTime) || lastBackupTime <= 0) {
        saveTime(now);
        return;
      }
      if (now - lastBackupTime < interval) return;

      await fs.ensureDir(directory);
      const filename = `biliLive-tools-${config.version}-${now}-${randomUUID()}-配置备份.zip`;
      const destination = path.join(directory, filename);
      partialPath = `${destination}.tmp`;
      await pipeline(await createBackup(), fs.createWriteStream(partialPath, { flags: "wx" }));
      await fs.rename(partialPath, destination);
      partialPath = undefined;
      saveTime(Date.now());
      logger.info(`自动备份完成：${destination}`);
    } catch (error) {
      retryAfter = Date.now() + 60 * 60 * 1000;
      logger.error("自动备份失败，一小时后重试", error);
    } finally {
      if (partialPath) {
        await fs.remove(partialPath).catch((error) => logger.error("清理备份临时文件失败", error));
      }
      running = false;
    }
  };
  const onUpdate = (newData: AppConfig["data"], oldData: AppConfig["data"]) => {
    if (JSON.stringify(newData.autoBackup) !== JSON.stringify(oldData.autoBackup)) retryAfter = 0;
    void check();
  };
  const timer = setInterval(() => void check(), 60 * 60 * 1000);
  timer.unref();
  appConfig.on("update", onUpdate);
  await check();
  return () => {
    stopped = true;
    clearInterval(timer);
    appConfig.off("update", onUpdate);
  };
}
