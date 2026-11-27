import os from "node:os";
import path from "node:path";
import fs from "fs-extra";
import JSZip from "jszip";

import Router from "@koa/router";
import { appConfig, container } from "../index.js";
import multer from "../middleware/multer.js";
import { _send } from "@biliLive-tools/shared/notify.js";
import { createConfigBackup } from "@biliLive-tools/shared/backup.js";
import { reconnectDB, closeDB } from "@biliLive-tools/shared/db/index.js";

const router = new Router({
  prefix: "/config",
});

const upload = multer({ dest: os.tmpdir() });

type VerifyBiliKeyReason = "missing" | "mismatch" | "error" | "ok";

interface VerifyBiliKeyResponse {
  configured: boolean;
  valid: boolean;
  matched: boolean;
  reason: VerifyBiliKeyReason;
}

router.get("/", async (ctx) => {
  const config = appConfig.getAll();
  ctx.body = config;
});

router.post("/", async (ctx) => {
  const data = ctx.request.body;
  // @ts-ignore
  appConfig.setAll(data);
  ctx.body = "success";
});

router.get("/get", async (ctx) => {
  const key = ctx.query.key as string;
  if (!key) {
    ctx.body = "key is required";
    return;
  }
  const value = appConfig.get(key);
  ctx.body = value;
});

router.post("/set", async (ctx) => {
  const data = ctx.request.body;
  if (!data.key || !data.value) {
    ctx.body = "key and value is required";
    return;
  }
  // @ts-ignore
  appConfig.set(data.key, data.value);
  ctx.body = "success";
});

router.post("/verifyBiliKey", async (ctx) => {
  try {
    const serverKey = process.env.BILILIVE_TOOLS_BILIKEY;
    const configured = typeof serverKey === "string" && serverKey.trim().length > 0;

    const requestBody = ctx.request.body as { key?: unknown };
    const rawInput = typeof requestBody?.key === "string" ? requestBody.key : "";
    const inputKey = rawInput.trim();

    let response: VerifyBiliKeyResponse;
    if (!configured) {
      response = {
        configured: false,
        valid: false,
        matched: false,
        reason: "missing",
      };
    } else if (inputKey === serverKey) {
      response = {
        configured: true,
        valid: true,
        matched: true,
        reason: "ok",
      };
    } else {
      response = {
        configured: true,
        valid: false,
        matched: false,
        reason: "mismatch",
      };
    }

    ctx.body = response;
  } catch {
    const response: VerifyBiliKeyResponse = {
      configured: false,
      valid: false,
      matched: false,
      reason: "error",
    };
    ctx.body = response;
  }
});

router.post("/reset-bin", async (ctx) => {
  const data = ctx.request.body;
  const type = data.type;
  if (!type) {
    ctx.body = "type is required";
    return;
  }

  const globalConfig = container.resolve("globalConfig");

  if (type === "ffmpeg") {
    ctx.body = globalConfig.defaultFfmpegPath;
  } else if (type === "ffprobe") {
    ctx.body = globalConfig.defaultFfprobePath;
  } else if (type === "danmakuFactory") {
    ctx.body = globalConfig.defaultDanmakuFactoryPath;
  } else {
    ctx.body = "type should be ffmpeg, ffprobe or danmakuFactory";
  }
});

router.get("/export", async (ctx) => {
  try {
    ctx.body = await createConfigBackup(
      container.resolve("globalConfig"),
      container.resolve("videoPreset"),
    );
  } catch (e) {
    console.log(e);
    ctx.status = 500;
    ctx.body = "export error";
  }
});

router.post("/import", upload.single("file"), async (ctx) => {
  const file = ctx.request?.file?.path as string;
  if (!file) {
    ctx.status = 400;
    ctx.body = "No file selected";
    return;
  }

  const globalConfig = container.resolve("globalConfig");
  const { configPath, userDataPath } = globalConfig;

  await fs.ensureDir(path.join(userDataPath, "cover"));

  const zip = new JSZip();
  const data = await zip.loadAsync(await fs.readFile(file));
  await Promise.all(
    Object.keys(data.files).map(async (filename) => {
      const file = data.files[filename];
      if (!file.dir) {
        const content = await file.async("nodebuffer");
        const filePath = path.join(userDataPath, filename);

        if (
          ["appConfig.json", "presets.json", "danmu_presets.json", "ffmpeg_presets.json"].includes(
            filename,
          )
        ) {
          // 备份文件
          if (await fs.pathExists(filePath))
            await fs.copyFile(filePath, path.join(userDataPath, `${filename}.backup`));

          await fs.writeFile(filePath, content);
          // 如果filename是 appConfig.json，那么替换掉ffmpegPath、ffprobePath、danmuFactoryPath配置
          if (filename === "appConfig.json") {
            const data = await fs.readJSON(path.join(userDataPath, `${filename}.backup`));
            const importedConfig = await fs.readJSON(configPath);
            importedConfig.ffmpegPath = data.ffmpegPath;
            importedConfig.ffprobePath = data.ffprobePath;
            importedConfig.danmuFactoryPath = data.danmuFactoryPath;
            importedConfig.mesioPath = data.mesioPath;
            importedConfig.bililiveRecorderPath = data.bililiveRecorderPath;
            importedConfig.audiowaveformPath = data.audiowaveformPath;
            importedConfig.webhook.recoderFolder = data.webhook.recoderFolder;
            importedConfig.recorder.savePath = data.recorder.savePath;
            importedConfig.losslessCutPath = data.losslessCutPath;
            await fs.writeJSON(filePath, importedConfig);
            appConfig.getAll();
          }
        } else if (filename === "app.db") {
          // 备份文件
          closeDB();
          if (await fs.pathExists(filePath)) {
            await fs.move(filePath, path.join(userDataPath, `${filename}.backup`), {
              overwrite: true,
            });
          }
          await fs.writeFile(filePath, content);
          reconnectDB();
        } else if (filename.startsWith("cover/")) {
          await fs.writeFile(filePath, content);
        } else {
          console.log(`不支持导入的文件: ${filename}`);
        }
      }
    }),
  );

  ctx.body = "success";
});

router.post("/notifyTest", async (ctx) => {
  const { title, desp, options, notifyType } = ctx.request.body;
  await _send(title, desp, options, notifyType, {
    context: {
      event: "notify_test",
      eventLabel: "测试通知",
      roomId: "123456",
      platform: "Bilibili",
      username: "测试主播",
      liveTitle: "这是一条测试直播标题",
      liveId: "live_test_001",
      roomUrl: "https://live.bilibili.com/123456",
      taskName: "上传视频：测试文件.mp4",
      taskType: "upload",
      taskStatus: "success",
      taskId: "task_test_001",
      filename: "test-file.mp4",
      filePath: "D:/record/test-file.mp4",
      mediaTitle: "测试稿件",
      aid: 123456789,
      startedAt: new Date().toISOString(),
      endedAt: new Date().toISOString(),
      durationMs: 3000,
      error: "",
      output: "测试输出内容",
    },
  });
  ctx.body = "success";
});

export default router;
