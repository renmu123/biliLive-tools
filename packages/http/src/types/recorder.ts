import type {
  Recorder,
  // RecorderManagerCreateOpts,
  RecordHandle,
} from "@bililive-tools/manager";
import type {
  StreamerDetailQueryArgs as SharedStreamerDetailQueryArgs,
  StreamerDetailResult as StreamerDetailResponse,
} from "@biliLive-tools/shared/db/service/streamerDetailService.js";

import type { Recorder as RecoderConfig } from "@biliLive-tools/types";

export interface PagedArgs {
  page: number;
  pageSize: number;
}
export interface PagedResp extends PagedArgs {
  total: number;
  totalPage: number;
}

export type ClientRecorder = Omit<
  Recorder<RecoderConfig["extra"]>,
  | "all"
  | "getChannelURL"
  | "checkLiveStatusAndRecord"
  | "recordHandle"
  | "toJSON"
  | "getLiveInfo"
  | "appendTimeline"
> & {
  channelURL: string;
  recordHandle?: Omit<RecordHandle, "stop">;
};

export type ClientRecord = { isFileExists?: boolean };

export interface GetLiveInfoArgs {
  ids: string;
}
export interface LiveInfo {
  owner: string;
  title: string;
  avatar: string;
  cover: string;
  channelId: string;
  living: boolean;
  area?: string;
}
export type GetLiveInfoResp = LiveInfo[];

export type GetRecordersArgs = {
  platform?: string;
  status?: "recording" | "idle" | "check-error" | "title-blocked" | "charge-skipped";
  name?: string;
  autoCheck?: string;
  page?: number;
  pageSize?: number;
  sortField?: "living" | "state" | "monitorStatus" | "recordTime";
  sortDirection?: "asc" | "desc";
};

export type GetRecordersResp = {
  data: Pick<
    ClientRecorder,
    | "id"
    | "channelId"
    | "remarks"
    | "disableAutoCheck"
    | "providerId"
    | "channelURL"
    | "recordHandle"
    | "liveInfo"
    | "state"
    | "usedSource"
    | "usedStream"
    | "tempStopIntervalCheck"
    | "extra"
  >[];
  pagination: {
    total: number;
    page: number;
    pageSize: number;
  };
};

export interface GetRecorderArgs {
  id: RecoderConfig["id"];
}
export type GetRecorderResp = RecoderConfig;
export type GetRecorderInfoResp = ClientRecorder;

export type AddRecorderArgs = Omit<RecoderConfig, "id">;
export type AddRecorderResp = ClientRecorder;

export type UpdateRecorderArgs = Pick<
  RecoderConfig,
  | "id"
  | "remarks"
  | "disableAutoCheck"
  | "quality"
  | "streamPriorities"
  | "sourcePriorities"
  | "noGlobalFollowFields"
  | "line"
  | "disableProvideCommentsWhenRecording"
  | "saveGiftDanma"
  | "saveSCDanma"
  | "saveDanmaStats2DB"
  | "segment"
  | "sendToWebhook"
  | "uid"
  | "saveCover"
  | "convert2Mp4"
  | "qualityRetry"
  | "formatName"
  | "useM3U8Proxy"
  | "customHost"
  | "codecName"
  | "titleKeywords"
  | "segmentOnTitleChange"
  | "liveStartNotification"
  | "chargeLiveNotification"
  | "liveEndNotification"
  | "source"
  | "videoFormat"
  | "recorderType"
  | "cookie"
  | "proxy"
  | "doubleScreen"
  | "onlyAudio"
  | "useServerTimestamp"
  | "handleTime"
  | "weight"
  | "debugLevel"
  | "api"
  | "cookieMode"
>;
export type UpdateRecorderResp = ClientRecorder;

export interface RemoveRecorderArgs {
  id: RecoderConfig["id"];
  removeHistory?: boolean;
}
export type RemoveRecorderResp = null;

export interface StartRecordArgs {
  id: RecoderConfig["id"];
}
export type StartRecordResp = ClientRecorder;

export interface StopRecordArgs {
  id: RecoderConfig["id"];
}
export type StopRecordResp = ClientRecorder;

export interface CutRecordArgs {
  id: RecoderConfig["id"];
}
export type CutRecordResp = ClientRecorder;

export interface GetManagerArgs {}
// export type GetManagerResp = Omit<RecorderManagerCreateOpts, "providers">;

// export type UpdateManagerArgs = Omit<RecorderManagerCreateOpts, "providers">;
// export type UpdateManagerResp = Omit<RecorderManagerCreateOpts, "providers">;

export interface ResolveChannelArgs {
  channelURL: string;
}
export type ResolveChannelResp = {
  providerId: RecoderConfig["providerId"];
  channelId: string;
  owner: string;
  uid?: number;
  avatar?: string;
} | null;

export interface BatchResolveChannelArgs {
  channelURLs: string[];
}
export interface BatchResolveChannelResult {
  url: string;
  success: boolean;
  data?: Omit<RecoderConfig, "id">;
  error?: string;
}
export type BatchResolveChannelResp = {
  results: BatchResolveChannelResult[];
  successCount: number;
  failedCount: number;
};

export interface GetManagerDefaultArgs {}
// export type GetManagerDefaultResp = Omit<RecorderManagerCreateOpts, "providers">;

export interface ClearInvalidRecordsArgs {
  recorderId?: RecoderConfig["id"];
}
export type ClearInvalidRecordsResp = number;

export interface GetRecordsArgs extends PagedArgs {
  recorderId?: RecoderConfig["id"];
}
export interface GetRecordsResp extends PagedResp {
  items: ClientRecord[];
}

export interface GetRecordArgs {
  id: string;
}
export type GetRecordResp = ClientRecord;

export interface GetRecordExtraDataArgs {
  id: string;
}

export interface QueryStreamerDetailArgs
  extends Omit<SharedStreamerDetailQueryArgs, "room_id" | "platform"> {
  recorderId: RecoderConfig["id"];
}

export interface QueryStreamerDetailResp extends StreamerDetailResponse {
  recorderInfo: ClientRecorder | null;
}

export interface QueryRecordCalendarArgs {
  recorderId: RecoderConfig["id"];
  startTime: number;
  endTime: number;
}

export type QueryRecordCalendarResp = number[];

export interface BatchStartRecordArgs {
  ids: string[];
}
export interface BatchOperateResult {
  id: string;
  success: boolean;
  error?: string;
}
export type BatchStartRecordResp = {
  results: BatchOperateResult[];
};

export interface BatchStopRecordArgs {
  ids: string[];
}
export type BatchStopRecordResp = {
  results: BatchOperateResult[];
};

export interface GetRecentRecordFolderArgs {
  id: RecoderConfig["id"];
}

export interface GetRecentRecordFolderResp {
  folderPath: string;
}

export type RecorderAPI = {
  getLiveInfo: {
    Args: GetLiveInfoArgs;
    Resp: GetLiveInfoResp;
  };
  getRecorders: {
    Args: GetRecordersArgs;
    Resp: GetRecordersResp;
  };
  getRecorder: {
    Args: GetRecorderArgs;
    Resp: GetRecorderResp;
  };
  addRecorder: {
    Args: AddRecorderArgs;
    Resp: AddRecorderResp;
  };
  updateRecorder: {
    Args: UpdateRecorderArgs;
    Resp: UpdateRecorderResp;
  };
  removeRecorder: {
    Args: RemoveRecorderArgs;
    Resp: RemoveRecorderResp;
  };
  startRecord: {
    Args: StartRecordArgs;
    Resp: StartRecordResp;
  };
  stopRecord: {
    Args: StopRecordArgs;
    Resp: StopRecordResp;
  };
  cutRecord: {
    Args: CutRecordArgs;
    Resp: CutRecordResp;
  };
  batchStartRecord: {
    Args: BatchStartRecordArgs;
    Resp: BatchStartRecordResp;
  };
  batchStopRecord: {
    Args: BatchStopRecordArgs;
    Resp: BatchStopRecordResp;
  };
  getRecentRecordFolder: {
    Args: GetRecentRecordFolderArgs;
    Resp: GetRecentRecordFolderResp;
  };
  getRecorderInfo: {
    Args: GetRecorderArgs;
    Resp: GetRecorderInfoResp;
  };
  queryStreamerDetail: {
    Args: QueryStreamerDetailArgs;
    Resp: QueryStreamerDetailResp;
  };
  queryRecordCalendar: {
    Args: QueryRecordCalendarArgs;
    Resp: QueryRecordCalendarResp;
  };
  // getManager: {
  //   Args: GetManagerArgs;
  //   Resp: GetManagerResp;
  // };
  // updateManager: {
  //   Args: UpdateManagerArgs;
  //   Resp: UpdateManagerResp;
  // };
  resolveChannel: {
    Args: ResolveChannelArgs;
    Resp: ResolveChannelResp;
  };
  resolve: {
    Args: { url: string };
    Resp?: Omit<RecoderConfig, "id">;
  };
  batchResolveChannel: {
    Args: BatchResolveChannelArgs;
    Resp: BatchResolveChannelResp;
  };
  // getManagerDefault: {
  //   Args: GetManagerDefaultArgs;
  //   Resp: GetManagerDefaultResp;
  // };
  clearInvalidRecords: {
    Args: ClearInvalidRecordsArgs;
    Resp: ClearInvalidRecordsResp;
  };
  getRecords: {
    Args: GetRecordsArgs;
    Resp: GetRecordsResp;
  };
  getRecord: {
    Args: GetRecordArgs;
    Resp: GetRecordResp;
  };
};

export interface UpdateRecorder {
  event: "update_recorder";
  recorder: ClientRecorder;
}

export interface AddRecorder {
  event: "add_recorder";
  recorder: ClientRecorder;
}

export interface RemoveRecorder {
  event: "remove_recorder";
  id: ClientRecorder["id"];
}

export interface RecordStart {
  event: "record_start";
  recorder: ClientRecorder;
}

export type SSEMessage = UpdateRecorder | AddRecorder | RemoveRecorder | RecordStart;
