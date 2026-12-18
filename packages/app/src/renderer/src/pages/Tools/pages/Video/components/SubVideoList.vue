<template>
  <div v-if="!list.length" class="empty">暂无订阅，粘贴直播间或 B 站系列、合集链接即可添加。</div>
  <div v-else class="list">
    <div v-for="item in list" :key="item.id" class="card">
      <div class="card-header">
        <div class="identity">
          <strong class="name" :title="item.name">{{ item.name }}</strong>
          <span class="platform">{{ platformNames[item.platform] }}</span>
        </div>
        <div class="toggle">
          <span>自动监听</span>
          <n-switch
            :value="item.enable"
            :loading="updatingIds.has(item.id)"
            @update:value="(value) => toggleSub(item, value)"
          />
        </div>
      </div>
      <div class="card-content">
        <div class="status-line">
          <n-tag size="small" :type="statusType(item)">{{ statusText(item) }}</n-tag>
          <span>已记录 {{ getItemStatus(item.id)?.recordedCount ?? 0 }}</span>
        </div>
        <div>
          上次检查：{{ formatTime(getItemStatus(item.id)?.lastScanTime || item.lastRunTime) }}
        </div>
        <div
          v-if="getItemStatus(item.id)?.lastError"
          class="error"
          :title="getItemStatus(item.id)?.lastError ?? ''"
        >
          {{ getItemStatus(item.id)?.lastError }}
        </div>
        <div class="links">
          <a
            v-if="getItemStatus(item.id)?.latestVideoId"
            class="link"
            target="_blank"
            rel="noopener noreferrer"
            :href="videoURL(item.platform, getItemStatus(item.id)!.latestVideoId!)"
            >最近记录的视频</a
          >
        </div>
      </div>
      <div class="card-action">
        <TextButton
          type="primary"
          :loading="loadingIds.has(item.id) || getItemStatus(item.id)?.running"
          @click="checkSub(item.id)"
          >立即检查</TextButton
        >
        <TextButton type="primary" @click="editSub(item)">配置</TextButton>
        <TextButton type="danger" @click="removeSub(item.id)">删除</TextButton>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { videoApi } from "@renderer/apis";
import { useConfirm } from "@renderer/hooks";
import TextButton from "@renderer/components/textButton.vue";

import type { VideoAPI } from "@biliLive-tools/http/types/video.js";

interface props {
  list: VideoAPI["SubList"]["Resp"];
  status: VideoAPI["SubStatus"]["Resp"]["items"];
}
const props = defineProps<props>();
const emits = defineEmits<{
  (event: "remove", value: number): void;
  (event: "edit", item: VideoAPI["SubList"]["Resp"][0]): void;
  (event: "update"): void;
  (event: "scanned"): void;
}>();

const notice = useNotice();
const confirm = useConfirm();
const loadingIds = ref<Set<number>>(new Set());
const updatingIds = ref<Set<number>>(new Set());
const getItemStatus = (id: number) => props.status.find((item) => item.id === id);
const formatTime = (timestamp?: number) =>
  timestamp ? new Date(timestamp).toLocaleString("zh-CN", { hour12: false }) : "暂无";
const statusText = (item: VideoAPI["SubList"]["Resp"][0]) => {
  const state = getItemStatus(item.id);
  if (state?.running) return "检查中";
  if (!item.enable) return "已暂停";
  if (state?.lastResult === "error") return "检查失败";
  if (state?.lastResult === "success") return "检查正常";
  return "待首次检查";
};
const statusType = (item: VideoAPI["SubList"]["Resp"][0]) => {
  const state = getItemStatus(item.id);
  if (state?.running) return "info";
  if (!item.enable) return "default";
  if (state?.lastResult === "error") return "error";
  if (state?.lastResult === "success") return "success";
  return "default";
};

const toggleSub = async (item: VideoAPI["SubList"]["Resp"][0], enable: boolean) => {
  updatingIds.value.add(item.id);
  try {
    await videoApi.updateSub({ ...item, enable });
    emits("update");
  } finally {
    updatingIds.value.delete(item.id);
  }
};

const removeSub = async (id: number) => {
  const [status] = await confirm.warning({
    content: "是否确认删除",
  });
  if (!status) return;
  await videoApi.removeSub(id);
  notice.success("取消订阅成功");
  emits("remove", id);
};

const editSub = (item: VideoAPI["SubList"]["Resp"][0]) => {
  emits("edit", item);
};

const checkSub = async (id: number) => {
  try {
    loadingIds.value.add(id);
    await videoApi.checkSub(id);
    notice.success("检查完成");
  } catch (error) {
    notice.error("检查失败");
  } finally {
    loadingIds.value.delete(id);
    emits("scanned");
  }
};

type Subscription = VideoAPI["SubList"]["Resp"][number];
const platformNames = {
  douyu: "斗鱼",
  huya: "虎牙",
  bilibili_series: "B 站系列",
  bilibili_season: "B 站合集",
};

const videoURL = (platform: Subscription["platform"], videoId: string) => {
  if (platform === "bilibili_series" || platform === "bilibili_season")
    return `https://www.bilibili.com/video/${videoId}`;
  if (platform === "douyu") return `https://v.douyu.com/show/${videoId}`;
  return `https://www.huya.com/video/play/${videoId}.html`;
};
</script>

<style scoped lang="less">
.list {
  margin-top: 12px;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 340px), 1fr));
  gap: 15px;
}

.empty {
  margin-top: 12px;
  padding: 28px;
  text-align: center;
  border: 1px dashed var(--border-secondary);
  border-radius: 8px;
  color: var(--text-secondary);
}

.card {
  border-radius: 8px;
  border: 1px solid var(--border-secondary);
  background: var(--bg-primary);
  overflow: hidden;
}

.card-header,
.identity,
.toggle,
.status-line,
.links,
.card-action {
  display: flex;
  align-items: center;
  gap: 8px;
}

.card-header {
  justify-content: space-between;
  padding: 14px 14px 0;
}

.identity {
  min-width: 0;
}

.name {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  font-size: 16px;
}

.platform {
  flex: none;
  color: var(--text-secondary);
  font-size: 12px;
}

.toggle {
  flex: none;
  color: var(--text-secondary);
  font-size: 12px;
}

.card-content {
  padding: 12px 14px;
  display: grid;
  gap: 9px;
  color: var(--text-secondary);
}

.status-line {
  justify-content: space-between;
}

.error {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  color: var(--n-error-color, #d03050);
}

.links {
  flex-wrap: wrap;
}

.card-action {
  justify-content: flex-end;
  border-top: 1px solid var(--border-secondary);
  padding: 8px 12px;
}

.link {
  text-decoration: none;
  color: var(--n-primary-color, #18a058);
}
</style>
