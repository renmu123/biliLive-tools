import { app } from "electron";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import fs from "fs-extra";

export const __dirname2 = dirname(fileURLToPath(import.meta.url));

export const getConfigPath = async () => {
  const binPath = join(process.resourcesPath || "", "app.asar.unpacked", "resources", "bin");

  let userDataPath = app.getPath("userData");
  let APP_CONFIG_PATH = join(userDataPath, "appConfig.json");
  let VIDEO_PRESET_PATH = join(userDataPath, "presets.json");
  let DANMU_PRESET_PATH = join(userDataPath, "danmu_presets.json");
  let FFMPEG_PRESET_PATH = join(userDataPath, "ffmpeg_presets.json");
  const LOG_PATH = join(app.getPath("logs"), `main.log`);

  const portablePath = dirname(app.getPath("exe"));
  const isPortable = await fs.pathExists(join(portablePath, "portable"));
  if (isPortable) {
    APP_CONFIG_PATH = join(portablePath, "appConfig.json");
    VIDEO_PRESET_PATH = join(portablePath, "presets.json");
    DANMU_PRESET_PATH = join(portablePath, "danmu_presets.json");
    FFMPEG_PRESET_PATH = join(portablePath, "ffmpeg_presets.json");
    userDataPath = portablePath;
  }

  // 二进制依赖
  let FFMPEG_PATH = join(binPath, "ffmpeg.exe");
  let FFPROBE_PATH = join(binPath, "ffprobe.exe");
  let DANMUKUFACTORY_PATH = join(binPath, "DanmakuFactory.exe");
  let MESIO_PATH = join(binPath, "mesio.exe");
  let BILILIVERECORDER_PATH = join(binPath, "BililiveRecorder.Cli.exe");
  let AUDIOWAVEFORM_PATH = join(binPath, "audiowaveform.exe");
  if (process.platform === "linux" || process.platform === "darwin") {
    FFMPEG_PATH = join(binPath, "ffmpeg");
    FFPROBE_PATH = join(binPath, "ffprobe");
    DANMUKUFACTORY_PATH = join(binPath, "DanmakuFactory");
    MESIO_PATH = join(binPath, "mesio");
    BILILIVERECORDER_PATH = join(binPath, "BililiveRecorder.Cli");
    AUDIOWAVEFORM_PATH = join(binPath, "audiowaveform");

    if (process.platform === "darwin") {
      // 这两个环境没有二进制文件，直接使用环境变量中
      AUDIOWAVEFORM_PATH = "audiowaveform";
    }
  }

  // dev 模式没有打包资源目录：二进制缺失时回退到 PATH 上的可执行文件，
  // 避免录制动辄 ENOENT(由调用方按需 fallback，不影响打包版行为)
  if (!app.isPackaged) {
    if (!fs.existsSync(FFMPEG_PATH)) FFMPEG_PATH = "ffmpeg";
    if (!fs.existsSync(FFPROBE_PATH)) FFPROBE_PATH = "ffprobe";
  }

  return {
    APP_CONFIG_PATH,
    VIDEO_PRESET_PATH,
    DANMU_PRESET_PATH,
    FFMPEG_PRESET_PATH,
    userDataPath,
    LOG_PATH,
    FFMPEG_PATH,
    FFPROBE_PATH,
    DANMUKUFACTORY_PATH,
    MESIO_PATH,
    BILILIVERECORDER_PATH,
    AUDIOWAVEFORM_PATH,
  };
};
