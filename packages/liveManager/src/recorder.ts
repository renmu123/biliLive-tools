import { Emitter } from "mitt";
import { ChannelId, Message, Quality } from "./common.js";
import { RecorderProvider } from "./manager.js";
import { AnyObject, PickRequired, UnknownObject } from "./utils.js";
import type { NamespacedCache } from "./cache.js";

import type { DownloaderType } from "./downloader/index.js";
import type { XmlStreamStats } from "./xml_stream_controller.js";

export type FormatName = "auto" | "flv" | "hls" | "fmp4" | "flv_only" | "hls_only" | "fmp4_only";
export type CodecName = "auto" | "avc" | "hevc" | "av1" | "avc_only" | "hevc_only" | "av1_only";

export interface RecorderCreateOpts<E extends AnyObject = UnknownObject> {
  providerId: RecorderProvider<E>["id"];
  channelId: ChannelId;
  // 预期上它应该是一个系统内的唯一 id，用于操作时的目标指定
  id?: string;
  // 备注，可填入频道名、主播名等
  remarks?: string;
  // 权重，值越大，UI显示越靠前
  weight?: number;
  // 为 true 时 manager 将跳过自动检查
  disableAutoCheck?: boolean;
  // 用于性能优化的选项，为 true 时禁用弹幕录制
  disableProvideCommentsWhenRecording?: boolean;
  // 该项为用户配置，交给 recorder 作为决定使用哪个视频流的依据
  quality: Quality;
  // 该项为用户配置，不同画质的视频流的优先级，如果设置了此项，将优先根据此决定使用哪个流，除非所有的指定流无效
  streamPriorities: string[];
  // 该项为用户配置，不同源（CDN）的优先级，如果设置了此项，将优先根据此决定使用哪个源，除非所有的指定源无效
  sourcePriorities: string[];
  formatPriorities?: Array<"flv" | "hls">;
  // 指定cdn
  source?: string;
  // 该项为用户配置，指定录制的片段时长，单位为秒，如果设置了此项，将按此时长切片录制
  segment?: string;
  // 保存礼物弹幕
  saveGiftDanma?: boolean;
  // 保存高能弹幕
  saveSCDanma?: boolean;
  /** 保存封面 */
  saveCover?: boolean;
  /** 转封装为 mp4 */
  convert2Mp4?: boolean;
  /** 身份验证 */
  auth?: string;
  /** 抖音 Cookie 使用范围，默认为全部 */
  cookieMode?: "all" | "stream" | "danma";
  /** cookie所有者uid,B站弹幕录制 */
  uid?: number | string;
  /** 画质匹配重试次数 */
  qualityRetry?: number;
  /** 抖音是否使用双屏直播流，开启后如果是双屏直播，那么就使用拼接的流，默认为true */
  doubleScreen?: boolean;
  /** B站是否使用m3u8代理 */
  useM3U8Proxy?: boolean;
  /**B站m3u8代理url */
  m3u8ProxyUrl?: string;
  /** B站充电专属直播观看代理url(含鉴权query，指向本地解密HLS播放列表基址) */
  chargeHlsProxyUrl?: string;
  /** B站自定义Host，用于替换直播流链接中的host */
  customHost?: string;
  /** 流格式 */
  formatName?: FormatName;
  /** 流编码 */
  codecName?: CodecName;
  /** 选择使用的api，虎牙支持: auto,web,mp,wup，抖音支持：web,webHTML,mobile,userHTML */
  api?:
    | "auto"
    | "web"
    | "mp"
    | "wup"
    | "webHTML"
    | "mobile"
    | "userHTML"
    | "balance"
    | "random"
    | "newAPI"
    | "oldAPI"
    | string;
  /** 标题关键词，如果直播间标题包含这些关键词，则不会自动录制，支持两种格式：
   * 1. 逗号分隔的关键词：'回放,录播,重播'
   * 2. 正则表达式：'/pattern/flags'（如：'/回放|录播/i'）
   */
  titleKeywords?: string;
  /** B站直播间标题变更时分段 */
  segmentOnTitleChange?: boolean;
  /** 用于指定录制文件格式，auto时，分段使用ts，不分段使用mp4 */
  videoFormat?: "auto" | "ts" | "mkv" | "flv";
  /** 录制类型 */
  recorderType?: "auto" | "ffmpeg" | "mesio" | "bililive" | "charge";
  /** 流格式优先级 */
  formatriorities?: Array<"flv" | "hls">;
  /** 只录制音频 */
  onlyAudio?: boolean;
  /** 监控时间段 */
  handleTime?: [string | null, string | null];
  /** 控制弹幕是否使用服务端时间戳 */
  useServerTimestamp?: boolean;
  // 可持久化的额外字段，让 provider、manager 开发者可以有更多 customize 的空间
  extra?: Partial<E>;
  /** 代理 如http://127.0.0.1:7890 */
  proxy?: string;
  /** 调试等级 */
  debugLevel?: "none" | "basic" | "verbose";
}

export type SerializedRecorder<E extends AnyObject> = PickRequired<RecorderCreateOpts<E>, "id"> &
  Pick<
    Recorder<E>,
    | "id"
    | "channelId"
    | "remarks"
    | "disableAutoCheck"
    | "quality"
    | "streamPriorities"
    | "sourcePriorities"
    | "extra"
    | "segment"
    | "saveSCDanma"
    | "saveCover"
    | "convert2Mp4"
    | "saveGiftDanma"
    | "disableProvideCommentsWhenRecording"
    | "liveInfo"
    | "uid"
    | "titleKeywords"
    | "segmentOnTitleChange"
    // | "recordHandle"
  >;

/** 录制状态，idle: 空闲中，recording: 录制中，stopping-record: 停止录制中，check-error: 检查错误，title-blocked: 标题黑名单，charge-skipped: 特殊直播(付费/权限/未开通充电等)已跳过 */
export type RecorderState =
  | "idle"
  | "recording"
  | "stopping-record"
  | "check-error"
  | "title-blocked"
  | "charge-skipped";
export type Progress = { time: string | null };

export interface RecorderTimelineItem {
  startTime: number;
  text: string;
  endTime?: number;
}

export interface AppendRecorderTimelineArgs {
  startTime?: number;
  text: string;
}

export interface StreamRetryHint {
  liveId: string;
  preferAlternativeStream: boolean;
}

export interface RecordHandle {
  // 表示这一次录制操作的唯一 id
  id: string;
  stream: string;
  source: string;
  recorderType?: DownloaderType;
  url: string;
  downloaderArgs?: string[];
  progress?: Progress;

  savePath: string;

  stop: (this: RecordHandle, reason?: string) => Promise<void>;
  cut: (this: RecordHandle) => Promise<void>;
}

export interface DebugLog {
  type: string | "common" | "ffmpeg" | "error";
  text: string;
}

export type GetSavePath = (data: {
  owner: string;
  title: string;
  startTime: number;
  liveStartTime: Date;
  recordStartTime: Date;
  extraMs?: boolean;
}) => string;

export interface Recorder<E extends AnyObject = UnknownObject>
  extends Emitter<{
      RecordStart: RecordHandle;
      RecordSegment?: RecordHandle;
      videoFileCreated: { filename: string; cover?: string; rawFilename?: string };
      stateChange: {
        state: RecorderState;
        msg?: string;
      };
      videoFileCompleted: { filename: string; stats?: XmlStreamStats };
      progress: Progress;
      RecordStop: { recordHandle: RecordHandle; reason?: string };
      Updated: (string | keyof Recorder)[];
      Message: Message;
      DebugLog: DebugLog;
      // 检测到充电直播(付费/DRM 加密直播)
      ChargeLive: { channelId: string };
    }>,
    RecorderCreateOpts<E> {
  // 这里 id 设计成 string 而不是 string | number，主要是为了方便调用方少做一些类型处理，
  // 如果确实需要 number 类型的 id，可以先转为 string 的，在查询、存储时转回 number。
  id: string;
  extra: Partial<E>;
  // 该项由 recorder 自身控制，决定有哪些可用的视频流
  availableStreams: string[];
  // 该项由 recorder 自身控制，决定有哪些可用的源（CDN）
  availableSources: string[];
  usedStream?: string;
  usedSource?: string;
  state: RecorderState;
  // 画质重试次数上限
  qualityRetry: number;
  // B站弹幕录制，cookie拥有者的uid，抖音的sec_uid
  uid?: number | string;
  liveInfo?: {
    living: boolean;
    owner: string;
    title: string;
    liveStartTime: Date;
    avatar: string;
    cover: string;
    liveId?: string;
    recordStartTime: Date;
    area?: string;
    // 房间号(B站等平台；用于展示与录制参数回填)
    roomId?: number;
    // 直播类型(各平台可选填，目前仅 B站)：normal/paid/charge/guard/password/banned 等
    liveType?: string;
    liveTypeDesc?: string;
    // 能否录制(在播 && 普通直播 && 可拿到非加密流；charge 房 = 带 cookie 取流探测非空流)
    canRecord?: boolean;
    // 封禁截止时间戳(秒级，仅 B站 is_locked 房间有值，0=未指明)
    lockTill?: number;
    // 充电专属房的开通/购买跳转链接(B站 charge 类型未开通时用于引导)
    chargeLink?: string;
  };
  tempStopIntervalCheck?: boolean;
  timeline?: RecorderTimelineItem[];
  appendTimeline: (args: AppendRecorderTimelineArgs) => RecorderTimelineItem[];
  /** 缓存实例（命名空间） */
  cache: NamespacedCache;
  getChannelURL: (this: Recorder<E>) => string;

  // TODO: 这个接口以后可能会拆成两个，因为要考虑有些网站可能会提供批量检查直播状态的接口，比如斗鱼
  checkLiveStatusAndRecord: (
    this: Recorder<E>,
    opts: {
      getSavePath: GetSavePath;
      banLiveId?: string;
      isManualStart?: boolean;
      /** 上一次使用的流疑似不可用，录制器可在同一场直播中优先尝试备用流 */
      streamRetryHint?: StreamRetryHint;
    },
  ) => Promise<RecordHandle | null>;
  // 正在进行的录制的操作接口
  recordHandle?: RecordHandle;

  // 提取需要序列化存储的数据到扁平的 json 数据结构
  toJSON: (this: Recorder<E>) => SerializedRecorder<E>;

  getLiveInfo: (this: Recorder<E>) => Promise<{
    owner: string;
    title: string;
    avatar: string;
    cover: string;
    channelId: ChannelId;
    living: boolean;
    liveStartTime: Date;
    area: string;
  }>;
  getStream: (
    this: Recorder<E>,
    opts?: { formatName?: FormatName; formatPriorities?: Array<"flv" | "hls"> },
  ) => Promise<{
    source: string;
    name: string;
    url: string;
  }>;
}
