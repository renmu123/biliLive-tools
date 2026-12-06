import path from "node:path";
import mitt from "mitt";
import {
  defaultFromJSON,
  defaultToJSON,
  genRecorderUUID,
  genRecordUUID,
  getFFMPEGPath,
  utils,
  createDownloader,
} from "@bililive-tools/manager";

import { getInfo, getStream, getLiveStatus, getStrictStream } from "./stream.js";
import { ChargeDownloader } from "./charge-engine.js";
import { getOrCreateProxy } from "./charge-playback.js";
import DanmaClient from "./danma.js";

import type {
  Recorder,
  RecorderCreateOpts,
  RecorderProvider,
  RecordHandle,
  VideoFileCreatedPayload,
  FormatName,
  GetSavePath,
} from "@bililive-tools/manager";

function createRecorder(opts: RecorderCreateOpts): Recorder {
  // 内部实现时，应该只有 proxy 包裹的那一层会使用这个 recorder 标识符，不应该有直接通过
  // 此标志来操作这个对象的地方，不然会跳过 proxy 的拦截。
  const recorder: Recorder = {
    id: opts.id ?? genRecorderUUID(),
    extra: opts.extra ?? {},
    // @ts-ignore
    ...mitt(),
    ...opts,
    cache: null as any,
    appendTimeline: null as any,

    availableStreams: [],
    availableSources: [],
    state: "idle",
    qualityRetry: opts.qualityRetry ?? 0,
    useM3U8Proxy: opts.useM3U8Proxy ?? false,
    customHost: opts.customHost,
    useServerTimestamp: opts.useServerTimestamp ?? true,
    m3u8ProxyUrl: opts.m3u8ProxyUrl,
    chargeHlsProxyUrl: opts.chargeHlsProxyUrl,
    formatName: opts.formatName ?? "auto",
    codecName: opts.codecName ?? "auto",
    recorderType: opts.recorderType ?? "ffmpeg",

    getChannelURL() {
      return `https://live.bilibili.com/${this.channelId}`;
    },
    checkLiveStatusAndRecord: utils.singleton(checkLiveStatusAndRecord),

    toJSON() {
      return defaultToJSON(provider, this);
    },
    async getLiveInfo() {
      const channelId = this.channelId;
      const info = await getInfo(channelId);
      return {
        channelId,
        ...info,
      };
    },
    async getStream(opts: { formatName?: FormatName } = {}) {
      // 充电专属直播：普通取流接口返回空流，识别后分流到本地解密观看代理
      // (观看是低频用户动作，多一次 getInfo 探测可接受，WBI 密钥已缓存)
      const info = await getInfo(this.channelId, { cookie: this.auth });
      if (info.liveType === "charge") {
        if (!info.canRecord) {
          throw new Error(
            `充电专属直播：需开通充电后观看${info.chargeLink ? "，开通入口: " + info.chargeLink : ""}`,
          );
        }
        if (!this.chargeHlsProxyUrl) {
          throw new Error("充电专属直播观看代理未配置(chargeHlsProxyUrl)");
        }
        const proxy = getOrCreateProxy(this.id, {
          recorderId: this.id,
          roomId: info.roomId,
          cookie: this.auth,
          ffmpegPath: getFFMPEGPath(),
          debugLevel: this.debugLevel ?? "none",
          proxyBaseUrl: this.chargeHlsProxyUrl,
        });
        await proxy.start();
        return {
          name: "充电直播(本地解密)",
          source: "charge-proxy",
          url: proxy.playlistUrl,
        };
      }
      const res = await getStream({
        channelId: this.channelId,
        quality: this.quality,
        formatName: opts.formatName || this.formatName,
        codecName: this.codecName,
        cookie: this.auth,
        strictQuality: false,
        onlyAudio: this.onlyAudio,
        customHost: this.customHost,
      });
      return res.currentStream;
    },
    // batchLiveStatusCheck: async function (channels: string[]) {
    //   const data = await getStatusInfoByUIDs([roomInit.uid]);
    // },
  };

  const recorderWithSupportUpdatedEvent = new Proxy(recorder, {
    set(obj, prop, value) {
      Reflect.set(obj, prop, value);

      if (typeof prop === "string") {
        obj.emit("Updated", [prop]);
      }

      return true;
    },
  });

  return recorderWithSupportUpdatedEvent;
}

const ffmpegOutputOptions: string[] = [];
const ffmpegInputOptions: string[] = [
  "-rw_timeout",
  "10000000",
  "-timeout",
  "10000000",
  "-headers",
  "Referer:https://live.bilibili.com/",
];

// 权限受限(guard)判定观察期：开播后该时段内取流为空视为"流尚未就绪"，
// 不定性为权限受限(大航海等)，避免误跳导致漏录
const GUARD_PENDING_MS = 5 * 60 * 1000;

/**
 * 充电专属直播解密录制(BiliDRM)：以 ChargeDownloader 替代通用下载器。
 * 产物为解密后的标准 mp4 分段(60s 窗口)；弹幕互联/元数据注入暂不支持
 * (引擎无 XmlStreamController，getExtraDataController 为 null)。
 */
interface StartChargeRecordArgs {
  roomId: number;
  owner: string;
  title: string;
  liveStartTime: Date;
  recordStartTime: Date;
  getSavePath: GetSavePath;
}

async function startChargeRecord(
  this: Recorder,
  args: StartChargeRecordArgs,
): Promise<RecordHandle> {
  const {
    roomId,
    owner,
    title,
    liveStartTime,
    recordStartTime,
    getSavePath: getSavePathFromArgs,
  } = args;
  const buildSavePath = (opts: { startTime: number; title?: string; extraMs?: boolean }) =>
    getSavePathFromArgs({
      owner,
      title: opts.title ?? title,
      startTime: opts.startTime,
      liveStartTime,
      recordStartTime,
      extraMs: opts.extraMs,
    });

  this.emit("stateChange", { state: "recording" });
  const downloader = new ChargeDownloader({
    roomId,
    cookie: this.auth,
    getSavePath: buildSavePath,
    title,
    debugLevel: this.debugLevel ?? "none",
    // 与通用下载器共用 setFFMPEGPath 注入的路径，避免引擎回退 PATH 上的 ffmpeg
    ffmpegPath: getFFMPEGPath(),
  });
  downloader.on("videoFileCreated", (data) => {
    // 录制句柄的 savePath 在构造时引擎尚未开窗，需在首个文件创建时回填
    if (this.recordHandle && data.filename) {
      this.recordHandle.savePath = data.filename;
    }
    this.emit("videoFileCreated", data);
  });
  downloader.on("videoFileCompleted", (data) => {
    this.emit("videoFileCompleted", data);
  });
  downloader.on("DebugLog", (data) => {
    this.emit("DebugLog", data);
  });
  downloader.on("progress", (progress) => {
    if (this.recordHandle) {
      this.recordHandle.progress = progress;
    }
    this.emit("progress", progress);
  });

  const stop = utils.singleton(async (reason?: string): Promise<void> => {
    if (!this.recordHandle) return;
    this.emit("stateChange", { state: "stopping-record" });
    try {
      await downloader.stop();
    } catch (err) {
      this.emit("DebugLog", {
        type: "common",
        text: `stop record error: ${String(err)}`,
      });
    }
    this.usedStream = undefined;
    this.usedSource = undefined;
    this.emit("RecordStop", { recordHandle: this.recordHandle, reason });
    this.recordHandle = undefined;
    this.liveInfo = undefined;
    this.emit("stateChange", { state: "idle" });
    this.cache.set("qualityRetryLeft", this.qualityRetry);
  });
  downloader.on("ended", (reason: unknown) => {
    // 引擎异常/下播终止 → 走统一 stop 流程
    void stop(String(reason ?? ""));
  });

  const cut = utils.singleton(async (): Promise<void> => {
    if (!this.recordHandle) return;
    downloader.cut();
  });

  const recordHandle: RecordHandle = {
    id: genRecordUUID(),
    stream: "charge_hls",
    source: "bilibili-charge",
    recorderType: downloader.type,
    url: "",
    downloaderArgs: [],
    savePath: downloader.videoFilePath,
    stop,
    cut,
  };
  this.recordHandle = recordHandle;
  this.emit("RecordStart", recordHandle);
  downloader.run();

  return recordHandle;
}

const checkLiveStatusAndRecord: Recorder["checkLiveStatusAndRecord"] = async function ({
  getSavePath,
  isManualStart,
  banLiveId,
}) {
  if (this.recordHandle != null) return this.recordHandle;
  try {
    const { living, liveId, owner: _owner, title: _title } = await getLiveStatus(this.channelId);
    this.liveInfo = {
      living,
      owner: _owner,
      title: _title,
      avatar: "",
      cover: "",
      liveId: liveId,
      liveStartTime: new Date(),
      recordStartTime: new Date(),
    };
    // 仅从 check-error 恢复时回落 idle；charge-skipped 等持续状态不应每周期
    // 被重置为 idle 再改回(会造成状态抖动与 UI 标签闪烁)，其余状态保持原样即可
    if (this.state === "check-error") {
      this.emit("stateChange", { state: "idle" });
    }
  } catch (error) {
    this.emit("stateChange", {
      state: "check-error",
      msg: `检查失败，` + (error instanceof Error ? error.message : String(error)),
    });
    throw error;
  }

  if (this.liveInfo.liveId === banLiveId) {
    this.tempStopIntervalCheck = true;
  } else {
    this.tempStopIntervalCheck = false;
  }
  if (this.tempStopIntervalCheck) return null;
  if (!this.liveInfo.living) return null;

  // 检查标题是否包含关键词，如果包含则不自动录制
  if (utils.checkTitleKeywordsBeforeRecord(this.liveInfo.title, this, isManualStart)) return null;

  const liveInfo = await getInfo(this.channelId, { cookie: this.auth });
  const { owner, title, roomId, liveStartTime, recordStartTime } = liveInfo;
  this.liveInfo = liveInfo;

  // 权限受限(guard/forbidden)观察期：取流返回空 ≠ 真无权限——直播刚开始时流可能尚未就绪，
  // 立即定性跳过会造成漏录。观察期内(自开播起 GUARD_PENDING_MS)不做任何状态上报、
  // 留待下一检查周期重查；超过观察期仍无流才判定权限专属/被拉黑，走下方通用跳过+通知。
  // (观察期内不发状态变更：check-error/idle 来回翻转会造成 UI 抖动与时间线噪音)
  // 手动点录制不走观察期：立即出真实结果，避免点击后无任何反馈
  if (!liveInfo.canRecord && !isManualStart && ["guard", "forbidden"].includes(liveInfo.liveType)) {
    const liveId = liveInfo.liveId;
    if ((await this.cache.get("guardLiveId")) !== liveId) {
      // 新场次：重置观察起点
      await this.cache.set("guardLiveId", liveId);
      await this.cache.set("guardFirstNoStreamAt", Date.now());
    }
    const firstNoStreamAt = await this.cache.get<number>("guardFirstNoStreamAt");
    const pendingStart = Math.max(liveInfo.liveStartTime.getTime(), firstNoStreamAt ?? 0);
    if (Date.now() - pendingStart < GUARD_PENDING_MS) {
      return null;
    }
  }

  // 特殊直播间无法录制(付费/DRM 加密、充电专属、大航海权限专属、密码房等)：识别后跳过并告知用户。
  // - 付费直播流为 DRM(SAMPLE-AES + Widevine/FairPlay/com.bilidrm)加密，ffmpeg 无法解密；
  // - 充电专属(charge)：未开通账号取不到流 → 开通引导；已开通 → 走解密录制引擎
  //   (BiliDRM 密钥协商 + ffmpeg 解密，见 charge-engine.ts)；
  // - 大航海/权限专属、密码房无观看权限时拿不到可用流。
  if (liveInfo.liveType === "charge") {
    if (!liveInfo.canRecord) {
      const suffix = liveInfo.chargeLink
        ? `需开通充电专属观看，购买入口: ${liveInfo.chargeLink}`
        : "需开通充电专属观看，请在直播间页打开通充入口";
      this.emit("DebugLog", {
        type: "error",
        text: `检测到${liveInfo.liveTypeDesc}(room ${roomId})，暂无法录制(未开通充电专属)，已跳过：${title}，${suffix}`,
      });
      // 通知上层：检测到无法录制的特殊直播(供推送通知使用，由 manager 按场次去重)
      this.emit("ChargeLive", { channelId: this.channelId });
      // 持续状态标识：特殊直播已跳过。仅在状态变化时 emit，避免每个检查周期重复写时间线
      if (this.state !== "charge-skipped") {
        this.emit("stateChange", {
          state: "charge-skipped",
          msg: `${liveInfo.liveTypeDesc}，已跳过录制，${suffix}`,
        });
      }
      return null;
    }
    return startChargeRecord.call(this, {
      roomId,
      owner,
      title,
      liveStartTime,
      recordStartTime,
      getSavePath,
    });
  }

  // 其余特殊类型(付费 DRM/大航海权限/密码房等)沿用通用门：canRecord=false 即跳过
  if (!liveInfo.canRecord) {
    this.emit("DebugLog", {
      type: "error",
      text: `检测到${liveInfo.liveTypeDesc}(room ${roomId})，无法录制，已跳过：${title}`,
    });
    this.emit("ChargeLive", { channelId: this.channelId });
    if (this.state !== "charge-skipped") {
      this.emit("stateChange", {
        state: "charge-skipped",
        msg: `${liveInfo.liveTypeDesc}，已跳过录制`,
      });
    }
    return null;
  }

  const qualityRetryLeft = (await this.cache.get("qualityRetryLeft")) ?? this.qualityRetry;
  const strictQuality = utils.shouldUseStrictQuality(
    qualityRetryLeft,
    this.qualityRetry,
    isManualStart,
  );

  let res: Awaited<ReturnType<typeof getStream>>;
  try {
    res = await getStream({
      channelId: this.channelId,
      quality: this.quality,
      cookie: this.auth,
      strictQuality: strictQuality,
      formatName: this.formatName,
      codecName: this.codecName,
      onlyAudio: this.onlyAudio,
      customHost: this.customHost,
    });
  } catch (err) {
    if (qualityRetryLeft > 0) await this.cache.set("qualityRetryLeft", qualityRetryLeft - 1);
    this.emit("stateChange", {
      state: "check-error",
      msg: `检查失败，` + (err instanceof Error ? err.message : String(err)),
    });
    throw err;
  }

  this.emit("stateChange", { state: "recording" });
  const {
    streamOptions,
    currentStream: stream,
    sources: availableSources,
    streams: availableStreams,
  } = res;
  this.availableStreams = availableStreams.map((s) => s.desc);
  this.availableSources = availableSources.map((s) => s.name);
  this.usedStream = stream.name;
  this.usedSource = stream.source;
  let url = stream.url;
  let intervalId: NodeJS.Timeout | null = null;
  if (this.useM3U8Proxy && streamOptions.format_name === "ts") {
    url = `${this.m3u8ProxyUrl}?id=${this.id}&format=hls`;
    this.emit("DebugLog", {
      type: "common",
      text: `is hls stream, use proxy: ${url}`,
    });
    intervalId = setInterval(
      async () => {
        const url = await getStrictStream(Number(this.channelId), {
          qn: streamOptions.qn,
          cookie: this.auth,
          protocol_name: streamOptions.protocol_name,
          format_name: streamOptions.format_name,
          codec_name: streamOptions.codec_name,
        });
        if (this.recordHandle) {
          this.recordHandle.url = url;
        }
        this.emit("DebugLog", {
          type: "common",
          text: `update stream: ${url}`,
        });
      },
      50 * 60 * 1000,
    );
  }

  let isEnded = false;
  const onEnd = (...args: unknown[]) => {
    if (isEnded) return;
    isEnded = true;
    this.emit("DebugLog", {
      type: "common",
      text: `record end, reason: ${JSON.stringify(args, (_, v) => (v instanceof Error ? v.stack : v))}`,
    });
    const reason = args[0] instanceof Error ? args[0].message : String(args[0]);
    this.recordHandle?.stop(reason);
  };

  const downloader = createDownloader(
    this.recorderType,
    {
      url: url,
      outputOptions: ffmpegOutputOptions,
      inputOptions: ffmpegInputOptions,
      segment: this.segment ?? 0,
      getSavePath: (opts) =>
        getSavePath({
          owner,
          title: opts.title ?? title,
          startTime: opts.startTime,
          liveStartTime: liveStartTime,
          recordStartTime,
          extraMs: opts.extraMs,
        }),
      formatName: streamOptions.format_name as "flv" | "ts" | "fmp4",
      disableDanma: this.disableProvideCommentsWhenRecording,
      videoFormat: this.videoFormat,
      debugLevel: this.debugLevel ?? "none",
      headers: {
        Referer: "https://live.bilibili.com/",
        // charge 房已提前分流到解密录制引擎，不会进入本路径；普通流不携带 cookie
      },
      proxy: this.proxy,
    },
    onEnd,
    async () => {
      const info = await getInfo(this.channelId);
      return info;
    },
  );

  const handleVideoCreated = async ({
    filename,
    title,
    cover,
    rawFilename,
  }: VideoFileCreatedPayload) => {
    this.emit("videoFileCreated", { filename, cover, rawFilename });

    if (title && this?.liveInfo) {
      this.liveInfo.title = title;
    }
    if (cover && this?.liveInfo) {
      this.liveInfo.cover = cover;
    }
    const extraDataController = downloader.getExtraDataController();
    extraDataController?.setMeta({
      room_id: String(roomId),
      platform: provider?.id,
      liveStartTimestamp: liveInfo.liveStartTime?.getTime(),
      // recordStopTimestamp: Date.now(),
      title: title,
      user_name: owner,
    });
  };
  downloader.on("videoFileCreated", handleVideoCreated);
  downloader.on("videoFileCompleted", (data) => {
    this.emit("videoFileCompleted", data);
  });
  downloader.on("DebugLog", (data) => {
    this.emit("DebugLog", data);
  });
  downloader.on("progress", (progress) => {
    if (this.recordHandle) {
      this.recordHandle.progress = progress;
    }
    this.emit("progress", progress);
  });

  let danmaClient = new DanmaClient(roomId, {
    auth: this.auth,
    uid: Number(this.uid) as number,
    useServerTimestamp: this.useServerTimestamp,
  });
  // 禁用弹幕且不需要监听标题时，才完全禁止连接弹幕服务器
  const enableDanmaListen =
    !this.disableProvideCommentsWhenRecording ||
    utils.shouldCheckTitleKeywords(isManualStart, this.titleKeywords) ||
    this.segmentOnTitleChange;
  let currentTitle = title;
  danmaClient.on("Message", (msg) => {
    if (this.disableProvideCommentsWhenRecording) return;
    const extraDataController = downloader.getExtraDataController();
    if (!extraDataController) return;

    if (msg.type === "super_chat" && this.saveSCDanma === false) return;
    if ((msg.type === "give_gift" || msg.type === "guard") && this.saveGiftDanma === false) return;

    this.emit("Message", msg);
    extraDataController.addMessage(msg);
  });
  danmaClient.on("RoomInfoChange", (msg) => {
    const title = msg?.body?.title?.trim() ?? "";
    if (utils.shouldCheckTitleKeywords(isManualStart, this.titleKeywords)) {
      const hasTitleKeyword = utils.hasBlockedTitleKeywords(title, this.titleKeywords);

      if (hasTitleKeyword) {
        this.emit("stateChange", {
          state: "title-blocked",
          msg: `停止录制，直播间标题 "${title}" 包含关键词 "${this.titleKeywords}"`,
        });
        this.emit("DebugLog", {
          type: "common",
          text: `检测到标题包含关键词，停止录制：直播间标题 "${title}" 包含关键词 "${this.titleKeywords}"`,
        });

        // 停止录制
        this.recordHandle && this.recordHandle.stop("直播间标题包含关键词");
        return;
      }
    }

    if (!this.segmentOnTitleChange || !title || title === currentTitle) return;

    const previousTitle = currentTitle;
    currentTitle = title;
    if (this.liveInfo) {
      this.liveInfo.title = title;
    }

    if (downloader.type !== "bililive") {
      this.emit("DebugLog", {
        type: "common",
        text: `检测到标题由 "${previousTitle}" 变更为 "${title}"，中断录制以进行分段`,
      });
      this.appendTimeline({
        text: `检测到标题由 "${previousTitle}" 变更为 "${title}"，中断录制以进行分段`,
      });
      this.recordHandle && this.recordHandle.stop("标题变更分段");
      return;
    }

    this.emit("DebugLog", {
      type: "common",
      text: `检测到标题由 "${previousTitle}" 变更为 "${title}"，开始分段`,
    });
    this.appendTimeline({
      text: `检测到标题由 "${previousTitle}" 变更为 "${title}"，开始分段`,
    });
    downloader.cut();
  });
  danmaClient.on("open", () => {
    this.appendTimeline({
      text: "弹幕连接已建立",
    });
  });
  danmaClient.on("close", () => {
    this.appendTimeline({
      text: "弹幕连接已关闭",
    });
  });
  danmaClient.on("reconnect", ({ retryCount, maxRetry }) => {
    this.appendTimeline({
      text: `弹幕连接已断开，正在尝试重连... (重试次数: ${retryCount}/${maxRetry})`,
    });
    this.emit("DebugLog", {
      type: "common",
      text: `弹幕连接已断开，正在尝试重连... (重试次数: ${retryCount}/${maxRetry})`,
    });
  });

  if (enableDanmaListen) {
    void danmaClient.start().catch((err) => {
      this.emit("DebugLog", {
        type: "error",
        text: `弹幕连接失败，错误信息: ${String(err)}`,
      });
    });
  }

  const downloaderArgs = downloader.getArguments();
  downloader.run();

  const cut = utils.singleton<RecordHandle["cut"]>(async () => {
    if (!this.recordHandle) return;
    downloader.cut();
  });

  const stop = utils.singleton<RecordHandle["stop"]>(async (reason?: string) => {
    if (!this.recordHandle) return;

    this.emit("stateChange", { state: "stopping-record" });
    intervalId && clearInterval(intervalId);

    try {
      danmaClient.stop();
      await downloader.stop();
    } catch (err) {
      this.emit("DebugLog", {
        type: "common",
        text: `stop record error: ${String(err)}`,
      });
    }

    this.usedStream = undefined;
    this.usedSource = undefined;
    this.emit("RecordStop", { recordHandle: this.recordHandle, reason });
    this.recordHandle = undefined;
    this.liveInfo = undefined;
    this.emit("stateChange", { state: "idle" });
    this.cache.set("qualityRetryLeft", this.qualityRetry);
  });

  this.recordHandle = {
    id: genRecordUUID(),
    stream: stream.name,
    source: stream.source,
    recorderType: downloader.type,
    url: stream.url,
    downloaderArgs,
    savePath: downloader.videoFilePath,
    stop,
    cut,
  };
  this.emit("RecordStart", this.recordHandle);

  return this.recordHandle;
};

export const provider: RecorderProvider<Record<string, unknown>> = {
  id: "Bilibili",
  name: "Bilibili",
  siteURL: "https://live.bilibili.com/",

  matchURL(channelURL) {
    return /https?:\/\/(?:.*?\.)?bilibili.com\//.test(channelURL);
  },

  async resolveChannelInfoFromURL(channelURL) {
    if (!this.matchURL(channelURL)) return null;

    const id = path.basename(new URL(channelURL).pathname);
    const info = await getInfo(id);

    return {
      id: info.roomId.toString(),
      title: info.title,
      owner: info.owner,
      uid: info.uid,
      avatar: info.avatar,
    };
  },

  createRecorder(opts) {
    return createRecorder({ providerId: provider.id, ...opts });
  },

  fromJSON(recorder) {
    return defaultFromJSON(this, recorder);
  },

  setFFMPEGOutputArgs(args) {
    ffmpegOutputOptions.splice(0, ffmpegOutputOptions.length, ...args);
  },
};
