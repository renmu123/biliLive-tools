import Router from "@koa/router";
import { getChapters, saveChapters } from "@biliLive-tools/shared/task/chapters.js";
import { omit } from "lodash-es";

import { biliApi, validateBiliupConfig } from "@biliLive-tools/shared/task/bili.js";
import { WebQrcodeLogin } from "@renmu/bili-api";
import { parseWebLogin } from "@biliLive-tools/shared/biliLogin.js";
import {
  formatTitle,
  formatSeasonTitle,
  formatPartTitle,
  formatDesc,
  uuid,
} from "@biliLive-tools/shared/utils/index.js";
import type { BiliupConfig, PartTitleFormatOptions } from "@biliLive-tools/types";

const router = new Router({
  prefix: "/bili",
});

// 验证视频上传参数
router.post("/validUploadParams", async (ctx) => {
  const params = ctx.request.body;
  // @ts-ignore
  const [status, msg] = await validateBiliupConfig(params);
  if (status) {
    ctx.body = "success";
    return;
  }
  ctx.body = msg;
  ctx.status = 400;
});

/**
 * 投稿中心视频列表
 */
router.get("/archives", async (ctx) => {
  const params = ctx.request.query as unknown as {
    pn: number;
    ps: number;
    uid: number;
    keyword?: string;
  };
  const { uid } = params;
  const data = await biliApi.getArchives(params, uid);
  ctx.body = data;
});

/**
 * 用户视频详情
 */
router.get("/user/archive/:bvid", async (ctx) => {
  const params = ctx.request.query as unknown as { uid: number };
  const { uid } = params;
  const { bvid } = ctx.params;
  const data = await biliApi.getArchiveDetail(bvid, uid);
  ctx.body = data;
});

router.post("/checkTag", async (ctx) => {
  const {
    tag,
    uid,
  }: {
    tag: string;
    uid: number;
  } = ctx.request.body;
  const data = await biliApi.checkTag(tag, uid);
  ctx.body = data;
});

router.get("/searchTopic", async (ctx) => {
  const { keyword, uid } = ctx.request.query as unknown as {
    keyword: string;
    uid: number;
  };
  const data = await biliApi.searchTopic(keyword, uid);
  ctx.body = data;
});

router.get("/seasons", async (ctx) => {
  const { uid } = ctx.request.query as unknown as { uid: number };
  const data = await biliApi.getSeasonList(uid);
  ctx.body = data;
});
router.get("/reserveList", async (ctx) => {
  const { uid } = ctx.request.query as unknown as { uid: number };
  const data = await biliApi.getReserveList(uid);
  ctx.body = data;
});
router.get("/season/:aid", async (ctx) => {
  const { uid } = ctx.request.query as unknown as { uid: number };
  const { aid } = ctx.params;
  const data = await biliApi.getSessionId(Number(aid), uid);
  ctx.body = data;
});

router.get("/chapters", async (ctx) => {
  const { uid, aid, cid } = ctx.request.query;
  ctx.body = await getChapters({
    uid: Number(uid),
    aid: Number(aid),
    cid: cid === undefined ? undefined : Number(cid),
  });
});

router.post("/chapters", async (ctx) => {
  const { uid, aid, cid, text, revision } = ctx.request.body as {
    uid: number;
    aid: number;
    cid: number;
    text: string;
    revision: string;
  };
  ctx.body = await saveChapters({ uid, aid, cid }, text, revision);
});

router.get("/platformArchiveDetail", async (ctx) => {
  const { aid, uid } = ctx.request.query as unknown as { aid: number; uid: number };
  const data = await biliApi.getPlatformArchiveDetail(aid, uid);
  ctx.body = data;
});

/**
 * 上传以及续传视频
 */
router.post("/upload", async (ctx) => {
  const data = ctx.request.body as {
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
      removeOriginAfterUploadCheck?: boolean;
    };
  };
  if (!data.uid) {
    ctx.body = "uid required";
    ctx.status = 400;
    return;
  }
  if (!data.videos || !data.videos.length) {
    ctx.body = "videos required ";
    ctx.status = 400;
    return;
  }
  if (!data.config) {
    ctx.body = "config required when upload video";
    ctx.status = 400;
    return;
  }
  if (data.vid) {
    const task = await biliApi.editMedia(data.vid as number, data.videos, data.config, data.uid, {
      afterUploadDeletAction: data.options?.removeOriginAfterUploadCheck
        ? "deleteAfterCheck"
        : "none",
    });
    ctx.body = {
      taskId: task.taskId,
    };
  } else {
    const task = await biliApi.addMedia(data.videos, data.config, data.uid, {
      afterUploadDeletAction: data.options?.removeOriginAfterUploadCheck
        ? "deleteAfterCheck"
        : "none",
    });
    ctx.body = {
      taskId: task.taskId,
    };
  }
});

// 登录相关
const loginObj: {
  [id: string]: {
    client: WebQrcodeLogin;
    res: string;
    status: "scan" | "completed" | "error";
    failReason: string;
    uid?: number;
  };
} = {};
router.post("/login", async (ctx) => {
  const web = new WebQrcodeLogin();
  const id = uuid();
  loginObj[id] = {
    client: web,
    res: "",
    status: "scan",
    failReason: "",
  };
  web.on("error", (error) => {
    loginObj[id].failReason = error.data?.message || error.message || "扫码登录失败";
    loginObj[id].status = "error";
  });
  web.on("scan", (response) => {
    loginObj[id].res = response.data.code === 86090 ? "已扫码，请在手机上确认" : "等待扫码";
    loginObj[id].status = "scan";
  });
  web.on("completed", async (response) => {
    try {
      const user = parseWebLogin(response);
      await biliApi.addWebUser(user);
      loginObj[id].uid = user.mid;
      loginObj[id].status = "completed";
    } catch (error) {
      loginObj[id].failReason = error instanceof Error ? error.message : String(error);
      loginObj[id].status = "error";
    }
  });
  let url: string;
  try {
    url = await web.login();
  } catch (error) {
    web.interrupt();
    delete loginObj[id];
    throw error;
  }
  // 浏览器关闭或断网时也释放登录会话。
  setTimeout(
    () => {
      web.interrupt();
      delete loginObj[id];
    },
    10 * 60 * 1000,
  ).unref();

  ctx.body = {
    url,
    id,
  };
});

router.post("/login/cancel", async (ctx) => {
  const { id } = ctx.request.body;
  if (!id) {
    ctx.body = "id required";
    ctx.status = 400;
    return;
  }
  const loginInfo = loginObj[id];
  if (!loginInfo) {
    ctx.body = "login info not found";
    ctx.status = 400;
    return;
  }
  loginInfo.client.interrupt();
  if (loginInfo.status === "scan") {
    loginInfo.status = "error";
    loginInfo.failReason = "登录已取消";
  }
  ctx.body = "success";
});

router.get("/login/poll", async (ctx) => {
  const { id } = ctx.request.query as unknown as { id: string };
  if (!id) {
    ctx.body = "id required";
    ctx.status = 400;
    return;
  }
  const loginInfo = loginObj[id];
  if (!loginInfo) {
    ctx.body = "login info not found";
    ctx.status = 400;
    return;
  }

  ctx.body = omit(loginInfo, ["client"]);
});

router.post("/formatTitle", async (ctx) => {
  const data = ctx.request.body as {
    template: string;
    options?: any;
  };
  const template = (data.template || "") as string;

  const title = formatTitle(data.options, template);
  ctx.body = title;
});

router.post("/formatSeasonTitle", async (ctx) => {
  const { template, mediaTitleTemplate } = ctx.request.body as {
    template?: string;
    mediaTitleTemplate?: string;
  };
  const options = {
    title: "标题",
    username: "主播名",
    time: new Date().toISOString(),
    roomId: 123456,
    filename: "文件名",
  };
  ctx.body = formatSeasonTitle(
    {
      ...options,
      mediaTitle: formatTitle(options, mediaTitleTemplate || options.title),
    },
    template,
  );
});

router.post("/formatPartTitle", async (ctx) => {
  const data = ctx.request.body as {
    template: string;
    options?: PartTitleFormatOptions;
  };
  const template = (data.template || "") as string;

  const title = formatPartTitle(
    data.options ?? {
      title: "标题",
      username: "主播名",
      time: new Date().toISOString(),
      roomId: 123456,
      filename: "文件名",
      index: 1,
    },
    template,
  );
  ctx.body = title;
});

router.post("/formatDesc", async (ctx) => {
  const data = ctx.request.body as {
    template: string;
    options?: any;
  };
  const template = (data.template || "") as string;

  const desc = formatDesc(
    data.options ?? {
      title: "标题",
      username: "主播名",
      time: new Date().toISOString(),
      roomId: 123456,
      filename: "文件名",
    },
    template,
  );
  ctx.body = desc;
});

// 搜索联合投稿UP主
router.get("/searchStaff", async (ctx) => {
  const { kw, uid } = ctx.request.query as unknown as { kw: string; uid: string };
  const data = await biliApi.searchStaffUser(Number(uid), kw);
  ctx.body = data;
});

// 获取联合投稿剩余次数
router.get("/staffRemaining", async (ctx) => {
  const { uid } = ctx.request.query as unknown as { uid: string };
  const data = await biliApi.getStaffRemaining(Number(uid));
  ctx.body = data;
});

export default router;
