import mitt from "mitt";
import {
  defaultFromJSON,
  defaultToJSON,
  genRecorderUUID,
  genRecordUUID,
  utils,
  createDownloader,
} from "@bililive-tools/manager";

import { getInfo, getStream, getLiveStatus, getStrictStream } from "./stream.js";
import { getRoomIdFromURL, isShortURL, resolveShortURL } from "./url.js";
import DanmaClient from "./danma.js";

import type {
  Recorder,
  RecorderCreateOpts,
  RecorderProvider,
  RecordHandle,
  VideoFileCreatedPayload,
  FormatName,
  Message,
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
    formatName: opts.formatName ?? "auto",
    codecName: opts.codecName ?? "auto",
    recorderType: opts.recorderType ?? "ffmpeg",

    getChannelURL() {
      return `https://live.bilibili.com/${this.channelId}`;
    },
    async subscribeComments(listener: (message: Message) => void) {
      // 外部订阅使用独立连接，不受录制开始、分段或停止的影响。
      const client = new DanmaClient(Number(this.channelId), {
        auth: this.auth,
        uid: Number(this.uid) || 0,
        useServerTimestamp: this.useServerTimestamp,
      });
      client.on("Message", listener);
      const unsubscribe = () => {
        client.off("Message", listener);
        client.stop();
      };
      try {
        await client.start();
      } catch (error) {
        unsubscribe();
        throw error;
      }
      return unsubscribe;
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
    this.emit("stateChange", { state: "idle" });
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

  // 特殊直播间无法录制(付费/DRM 加密、大航海权限专属、密码房等)：识别后跳过并告知用户。
  // - 付费直播流为 DRM(SAMPLE-AES + Widevine/FairPlay/com.bilidrm)加密，ffmpeg 无法解密；
  // - 大航海/权限专属、密码房无观看权限时拿不到可用流。
  // 如需强行尝试(例如后续接入其它录制方式)，可设置 recorder.recordCharge = true。
  if (!liveInfo.canRecord && (this as any).recordCharge !== true) {
    this.emit("DebugLog", {
      type: "error",
      text: `检测到${liveInfo.liveTypeDesc}(room ${roomId})，无法录制，已跳过：${title}`,
    });
    // 通知上层：检测到无法录制的特殊直播(供推送通知使用，由 manager 按场次去重)
    this.emit("ChargeLive", { channelId: this.channelId });
    // 持续状态标识：特殊直播已跳过。仅在状态变化时 emit，避免每个检查周期重复写时间线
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
  // 本次录制对应的 handle；旧代的事件不得读写新代的 recorder/handle 状态
  let recordHandle: RecordHandle | undefined;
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
        if (recordHandle && this.recordHandle === recordHandle) {
          recordHandle.url = url;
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
  const stopRecord = (reason?: string) => {
    if (!recordHandle || this.recordHandle !== recordHandle) return;
    void recordHandle.stop(reason).catch((err) => {
      this.emit("DebugLog", {
        type: "error",
        text: `stop record error: ${String(err)}`,
      });
    });
  };
  const onEnd = (...args: unknown[]) => {
    if (isEnded) return;
    isEnded = true;
    this.emit("DebugLog", {
      type: "common",
      text: `record end, reason: ${JSON.stringify(args, (_, v) => (v instanceof Error ? v.stack : v))}`,
    });
    const reason = args[0] instanceof Error ? args[0].message : String(args[0]);
    stopRecord(reason);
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
    if (!recordHandle || this.recordHandle !== recordHandle) return;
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
    if (!recordHandle || this.recordHandle !== recordHandle) return;
    recordHandle.progress = progress;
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
    if (!recordHandle || this.recordHandle !== recordHandle) return;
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
        stopRecord("直播间标题包含关键词");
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
      stopRecord("标题变更分段");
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
    if (!recordHandle || this.recordHandle !== recordHandle) return;
    downloader.cut();
  });

  const stop = utils.singleton<RecordHandle["stop"]>(async (reason?: string) => {
    const handle = recordHandle;
    if (!handle || this.recordHandle !== handle) return;

    this.emit("stateChange", { state: "stopping-record" });
    intervalId && clearInterval(intervalId);

    try {
      danmaClient.stop();
    } catch (err) {
      this.emit("DebugLog", {
        type: "error",
        text: `danma stop error: ${String(err)}`,
      });
    }
    try {
      await downloader.stop();
    } catch (err) {
      this.emit("DebugLog", {
        type: "error",
        text: `stop record error: ${String(err)}`,
      });
      // 下载器 stop 抛错时保留 handle，避免清空后自动重试再启动新 FFmpeg
      throw err;
    }

    if (this.recordHandle !== handle) return;
    this.usedStream = undefined;
    this.usedSource = undefined;
    this.emit("RecordStop", { recordHandle: handle, reason });
    this.recordHandle = undefined;
    this.liveInfo = undefined;
    this.emit("stateChange", { state: "idle" });
    this.cache.set("qualityRetryLeft", this.qualityRetry);
  });

  recordHandle = {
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
  this.recordHandle = recordHandle;
  this.emit("RecordStart", recordHandle);

  return recordHandle;
};

export const provider: RecorderProvider<Record<string, unknown>> = {
  id: "Bilibili",
  name: "Bilibili",
  siteURL: "https://live.bilibili.com/",

  matchURL(channelURL) {
    return isShortURL(channelURL) || !!getRoomIdFromURL(channelURL);
  },

  async resolveChannelInfoFromURL(channelURL) {
    if (!this.matchURL(channelURL)) return null;

    const id = getRoomIdFromURL(await resolveShortURL(channelURL));
    if (!id) throw new Error("请输入正确的 B 站直播间链接");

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
