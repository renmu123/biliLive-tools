import request from "./request";

import type { ChapterPage, ChapterSaveResult } from "@biliLive-tools/shared/utils/chapters.js";
import type { BiliupConfig, PartTitleFormatOptions } from "@biliLive-tools/types";
import type { BiliApi } from "../../../types";

const validUploadParams = async (data: BiliupConfig) => {
  const res = await request.post("/bili/validUploadParams", data);
  return res.data;
};

const getArchives = async (
  params: Parameters<BiliApi["getArchives"]>[0],
  uid: number,
): Promise<ReturnType<BiliApi["getArchives"]>> => {
  const res = await request.get("/bili/archives", {
    params: { ...params, uid },
  });
  return res.data;
};

const getArchiveDetail = async (
  bvid: string,
  uid?: number,
): Promise<ReturnType<BiliApi["getArchiveDetail"]>> => {
  const res = await request.get(`/bili/user/archive/${bvid}`, {
    params: { uid },
  });
  return res.data;
};

const checkTag = async (tag: string, uid: number) => {
  const res = await request.post("/bili/checkTag", {
    tag,
    uid,
  });
  return res.data;
};

const searchTopic = async (keyword: string, uid: number) => {
  const res = await request.get("/bili/searchTopic", {
    params: { keyword, uid },
  });
  return res.data;
};

const getSeasonList = async (uid: number): Promise<ReturnType<BiliApi["getSeasonList"]>> => {
  const res = await request.get("/bili/seasons", {
    params: { uid },
  });
  return res.data;
};
const getReserveList = async (uid: number) => {
  const res = await request.get("/bili/reserveList", {
    params: { uid },
  });
  return res.data;
};

const searchStaffUser = async (kw: string, uid: number) => {
  const res = await request.get("/bili/searchStaff", {
    params: { kw, uid },
  });
  return res.data;
};

const getStaffRemaining = async (uid: number) => {
  const res = await request.get("/bili/staffRemaining", {
    params: { uid },
  });
  return res.data;
};

const getSessionId = async (aid: number, uid: number) => {
  const res = await request.get(`/bili//season/${aid}`, {
    params: { uid },
  });
  return res.data;
};

const getPlatformArchiveDetail = async (aid: number, uid: number) => {
  const res = await request.get("/bili/platformArchiveDetail", {
    params: { aid, uid },
  });
  return res.data;
};

const qrcode = async (): Promise<{
  url: string;
  id: string;
}> => {
  const res = await request.post("/bili/login");
  return res.data;
};

const loginCancel = async (id: string) => {
  const res = await request.post("/bili/login/cancel", {
    id,
  });
  return res.data;
};

const loginPoll = async (
  id: string,
): Promise<
  { res: string; failReason: string } & (
    | { status: "completed"; uid: number }
    | { status: "scan" | "error" }
  )
> => {
  const res = await request.get("/bili/login/poll", {
    params: { id },
  });
  return res.data;
};

const upload = async (options: {
  uid: number;
  vid?: number;
  videos:
    | string[]
    | {
        path: string;
        title?: string;
      }[];
  config: BiliupConfig;
  options?: {
    removeOriginAfterUploadCheck: boolean;
  };
}): Promise<{
  taskId: string;
}> => {
  const res = await request.post("/bili/upload", options);
  return res.data;
};

export const formatWebhookTitle = async (
  template: string,
  options?: {
    title: string;
    username: string;
    time: string;
    roomId: string | number;
    filename: string;
  },
): Promise<string> => {
  const res = await request.post(`/bili/formatTitle`, {
    template,
    options: options || {
      title: "标题",
      username: "主播名",
      time: new Date().toISOString(),
      roomId: 123456,
      filename: "文件名",
    },
  });
  return res.data;
};

export const formatWebhookSeasonTitle = async (
  template: string,
  mediaTitleTemplate: string,
): Promise<string> => {
  const res = await request.post("/bili/formatSeasonTitle", {
    template,
    mediaTitleTemplate,
  });
  return res.data;
};

export const formatWebhookPartTitle = async (
  template: string,
  options?: PartTitleFormatOptions,
): Promise<string> => {
  const res = await request.post(`/bili/formatPartTitle`, {
    template,
    options: options,
  });
  return res.data;
};

export const formatWebhookDesc = async (
  template: string,
  options?: {
    title: string;
    username: string;
    time: string;
    roomId: string | number;
    filename: string;
  },
): Promise<string> => {
  const res = await request.post(`/bili/formatDesc`, {
    template,
    options: options || {
      title: "标题",
      username: "主播名",
      time: new Date().toISOString(),
      roomId: 123456,
      filename: "文件名",
    },
  });
  return res.data;
};

const bili = {
  async getChapters(uid: number, aid: number, cid?: number) {
    return (await request.get<ChapterPage>("/bili/chapters", { params: { uid, aid, cid } })).data;
  },
  async saveChapters(uid: number, page: ChapterPage, text: string) {
    const { aid, cid, revision } = page;
    const body = { uid, aid, cid, text, revision };
    return (await request.post<ChapterSaveResult>("/bili/chapters", body)).data;
  },
  validUploadParams,
  getArchives,
  getReserveList,
  searchStaffUser,
  getStaffRemaining,
  checkTag,
  searchTopic,
  getSeasonList,
  getArchiveDetail,
  getSessionId,
  getPlatformArchiveDetail,
  qrcode,
  loginCancel,
  loginPoll,
  upload,
  formatWebhookTitle,
  formatWebhookSeasonTitle,
  formatWebhookPartTitle,
  formatWebhookDesc,
};

export default bili;
