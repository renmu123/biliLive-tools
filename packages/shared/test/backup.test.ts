import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import fs from "fs-extra";
import JSZip from "jszip";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const statistics = vi.hoisted(() => new Map<string, string>());
vi.mock("../src/db/index.js", () => ({
  backupDB: vi.fn(async (filename: string) => fs.writeFile(filename, "database snapshot")),
  statisticsService: {
    query: vi.fn((key: string) => {
      const value = statistics.get(key);
      return value === undefined ? null : { stat_key: key, value };
    }),
    addOrUpdate: vi.fn(({ create }: { create: { stat_key: string; value: string } }) => {
      statistics.set(create.stat_key, create.value);
    }),
  },
}));
vi.mock("../src/utils/log.js", () => ({
  default: { info: vi.fn(), error: vi.fn() },
}));

import { AppConfig } from "../src/config.js";
import { createConfigBackup, startAutoBackup } from "../src/backup.js";
import { backupDB, statisticsService } from "../src/db/index.js";
import type { GlobalConfig } from "@biliLive-tools/types";

describe("自动备份", () => {
  let root: string;
  let appConfig: AppConfig;
  let stop: (() => void) | undefined;
  const hour = 60 * 60 * 1000;
  const timeKey = "auto_backup_last_time";
  // 跳过中间轮询，直接验证时间边界，减少重复的文件读取。
  const advanceTime = async (duration: number) => {
    vi.setSystemTime(Date.now() + duration - hour);
    await vi.advanceTimersByTimeAsync(hour);
  };
  const archive = vi.fn(async () => Readable.from(["backup"]));
  const archives = async (directory = path.join(root, "backup")) =>
    (await fs.pathExists(directory))
      ? (await fs.readdir(directory)).filter((file) => file.endsWith(".zip"))
      : [];

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    root = await fs.mkdtemp(path.join(os.tmpdir(), "bililive-backup-test-"));
    appConfig = new AppConfig(path.join(root, "appConfig.json"));
    archive.mockClear();
    statistics.clear();
    vi.mocked(statisticsService.query).mockClear();
    vi.mocked(statisticsService.addOrUpdate).mockClear();
  });

  afterEach(async () => {
    stop?.();
    stop = undefined;
    vi.useRealTimers();
    await fs.remove(root);
  });

  const start = () => startAutoBackup(appConfig, { userDataPath: root, version: "test" }, archive);
  const enable = (interval = 168, directory = "") =>
    appConfig.set("autoBackup", { enabled: true, interval, directory });
  const waitForArchive = async (directory?: string) => {
    await vi.waitFor(async () => expect(await archives(directory)).toHaveLength(1));
    await vi.waitFor(() => {
      expect(Number(statistics.get(timeKey))).toBeGreaterThan(
        new Date("2026-01-01T00:00:00Z").getTime(),
      );
    });
  };

  it("默认关闭，间隔为 168 小时，目录为软件数据目录下的 backup", async () => {
    expect(appConfig.get("autoBackup")).toEqual({
      enabled: false,
      interval: 168,
      directory: path.join(root, "backup"),
    });
    stop = await start();
    await advanceTime(169 * hour);
    expect(archive).not.toHaveBeenCalled();
    expect(statisticsService.addOrUpdate).not.toHaveBeenCalled();
    expect(await fs.pathExists(path.join(root, "backup"))).toBe(false);
  });

  it("到达默认间隔后生成备份，开启时不立即备份", async () => {
    enable();
    stop = await start();
    expect(statisticsService.addOrUpdate).toHaveBeenCalledWith({
      where: { stat_key: timeKey },
      create: { stat_key: timeKey, value: Date.now().toString() },
    });
    await advanceTime(167 * hour);
    expect(archive).not.toHaveBeenCalled();
    await advanceTime(hour);
    await waitForArchive();
    expect(await fs.readFile(path.join(root, "backup", (await archives())[0]), "utf8")).toBe(
      "backup",
    );
    expect((await fs.readdir(root)).sort()).toEqual(["appConfig.json", "backup"]);
  });

  it("升级旧配置时补齐默认值，重启后保留自定义设置", async () => {
    const configPath = path.join(root, "appConfig.json");
    await fs.writeJSON(configPath, { host: "0.0.0.0" });
    const upgraded = new AppConfig(configPath);
    expect(upgraded.get("autoBackup")).toEqual({
      enabled: false,
      interval: 168,
      directory: path.join(root, "backup"),
    });
    const custom = { enabled: true, interval: 12, directory: path.join(root, "custom") };
    upgraded.set("autoBackup", custom);
    expect(new AppConfig(configPath).get("autoBackup")).toEqual(custom);
  });

  it("自定义间隔和目录即时生效，关闭后停止备份", async () => {
    enable();
    stop = await start();
    await advanceTime(hour);
    const directory = path.join(root, "custom", "nested");
    enable(1, directory);
    await waitForArchive(directory);
    appConfig.set("autoBackup.enabled", false);
    await advanceTime(2 * hour);
    expect(archive).toHaveBeenCalledTimes(1);
  });

  it("重启后继续计时，并补做已到期的备份", async () => {
    enable(1);
    stop = await start();
    stop();
    await advanceTime(2 * hour);
    stop = await start();
    await waitForArchive();
    expect(archive).toHaveBeenCalledTimes(1);
  });

  it("每次检查使用数据库中的备份时间", async () => {
    enable();
    stop = await start();
    statistics.set(timeKey, (Date.now() - 168 * hour).toString());
    await advanceTime(hour);
    await waitForArchive();
    expect(archive).toHaveBeenCalledTimes(1);
  });

  it("数据库读取失败时保留原有时间，下一小时重试", async () => {
    enable(1);
    stop = await start();
    const initialTime = statistics.get(timeKey);
    vi.mocked(statisticsService.query).mockImplementationOnce(() => {
      throw new Error("database unavailable");
    });
    await advanceTime(hour);
    expect(archive).not.toHaveBeenCalled();
    expect(statistics.get(timeKey)).toBe(initialTime);
    expect(statisticsService.addOrUpdate).toHaveBeenCalledTimes(1);
    await advanceTime(hour);
    await waitForArchive();
  });

  it("备份执行期间不重复启动", async () => {
    enable(1);
    let finish!: (stream: Readable) => void;
    archive.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    stop = await start();
    await advanceTime(hour);
    await vi.waitFor(() => expect(archive).toHaveBeenCalledTimes(1));
    await advanceTime(2 * hour);
    expect(archive).toHaveBeenCalledTimes(1);
    finish(Readable.from(["backup"]));
    await waitForArchive();
  });

  it("失败后清理不完整文件，保留上次备份时间并重试", async () => {
    enable(1);
    archive.mockImplementationOnce(async () =>
      Readable.from(
        (async function* () {
          yield "partial";
          throw new Error("disk failure");
        })(),
      ),
    );
    stop = await start();
    const initialTime = statistics.get(timeKey);
    await advanceTime(hour);
    await vi.waitFor(() => expect(archive).toHaveBeenCalledTimes(1));
    await vi.waitFor(async () => expect(await fs.readdir(path.join(root, "backup"))).toEqual([]));
    expect(statistics.get(timeKey)).toBe(initialTime);
    await advanceTime(hour + 60_000);
    await waitForArchive();
    expect(archive).toHaveBeenCalledTimes(2);
  });

  it("超过定时器上限的间隔不会提前执行", async () => {
    enable(24 * 365);
    stop = await start();
    await advanceTime(24 * hour);
    expect(archive).not.toHaveBeenCalled();
  });

  it("归档包含配置、预设、数据库快照和使用中的封面，清理独立临时目录", async () => {
    vi.useRealTimers();
    const config = {
      userDataPath: root,
      configPath: path.join(root, "appConfig.json"),
      videoPresetPath: path.join(root, "presets.json"),
      danmuPresetPath: path.join(root, "danmu_presets.json"),
      ffmpegPresetPath: path.join(root, "ffmpeg_presets.json"),
    } as GlobalConfig;
    for (const filename of ["presets.json", "danmu_presets.json", "ffmpeg_presets.json"]) {
      await fs.outputJSON(path.join(root, filename), []);
    }
    await fs.outputFile(path.join(root, "cover", "used.jpg"), "used");
    await fs.outputFile(path.join(root, "cover", "unused.jpg"), "unused");
    const preset = { list: vi.fn().mockResolvedValue([{ config: { cover: "used.jpg" } }]) };
    const streams = await Promise.all([
      createConfigBackup(config, preset),
      createConfigBackup(config, preset),
    ]);
    for (const stream of streams) {
      const archivePath = path.join(root, "export.zip");
      await pipeline(stream, fs.createWriteStream(archivePath));
      const zip = await JSZip.loadAsync(await fs.readFile(archivePath));
      expect(Object.keys(zip.files)).toEqual(
        expect.arrayContaining([
          "appConfig.json",
          "presets.json",
          "danmu_presets.json",
          "ffmpeg_presets.json",
          "app.db",
          "cover/used.jpg",
        ]),
      );
      expect(zip.file("cover/unused.jpg")).toBeNull();
      expect(await zip.file("app.db")!.async("string")).toBe("database snapshot");
    }
    const calls = vi.mocked(backupDB).mock.calls.slice(-2);
    expect(calls[0][0]).not.toBe(calls[1][0]);
    for (const [filename] of calls) expect(await fs.pathExists(path.dirname(filename))).toBe(false);
  });
});
