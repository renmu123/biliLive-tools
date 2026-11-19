<template>
  <div class="container">
    <n-spin :show="loading">
      <h2>
        录播订阅
        <n-icon
          :size="24"
          style="vertical-align: middle; cursor: pointer"
          @click="showHelpModal = true"
        >
          <HelpCircleOutline />
        </n-icon>
      </h2>
      <p class="description">
        定时检查斗鱼、虎牙直播间的新录播，并下载到设置中的“视频订阅”保存文件夹。开启自动监听的订阅会参与定时扫描；也可以随时手动扫描。
      </p>

      <n-card class="scan-overview" size="small">
        <div class="overview-content">
          <div class="overview-info">
            <span>上次扫描：{{ formatTime(scanStatus?.lastScanTime) }}</span>
            <span
              >下次预计：{{
                scanStatus?.running ? "扫描中" : formatTime(scanStatus?.nextScanTime)
              }}</span
            >
            <span
              >自动监听：{{ scanStatus?.activeCount ?? 0 }}/{{ scanStatus?.totalCount ?? 0 }}</span
            >
            <span>间隔：{{ scanStatus?.intervalMinutes ?? 60 }} 分钟</span>
          </div>
          <n-button
            type="primary"
            :loading="scanningAll"
            :disabled="scanStatus?.running || !scanStatus?.activeCount"
            @click="scanAll"
          >
            立即扫描
          </n-button>
        </div>
      </n-card>

      <h3 class="section-title">添加订阅</h3>
      <div class="input">
        <n-input
          v-model:value="url"
          :style="{ width: '80%' }"
          placeholder="请输入斗鱼或虎牙直播间链接，比如：https://www.douyu.com/93589、https://www.huya.com/910323"
          @keyup.enter="subscribe"
        />
        <n-button type="primary" :disabled="!url.trim()" @click="subscribe">订阅</n-button>
      </div>

      <div class="list-heading">
        <h3>监控列表</h3>
        <span>{{ subVideoList.length }} 项</span>
      </div>
      <SubVideoList
        :list="subVideoList"
        :status="scanStatus?.items ?? []"
        @remove="refresh"
        @update="refresh"
        @scanned="refresh"
        @edit="handleEdit"
      />
      <SubscribeModal
        v-model:visible="subscribeVisible"
        :data="subData"
        @update="refresh"
        @add="refresh"
      />

      <n-modal v-model:show="showHelpModal">
        <n-card
          style="width: 600px; max-width: 90vw"
          title="录播订阅说明"
          :bordered="false"
          size="huge"
          role="dialog"
          aria-modal="true"
        >
          <template #header-extra>
            <n-button quaternary circle @click="showHelpModal = false">
              <n-icon size="24"><CloseOutline /></n-icon>
            </n-button>
          </template>
          <p>
            支持斗鱼和虎牙直播间链接。添加订阅后，可在监控卡片中开启或关闭自动监听、手动检查、修改下载选项。
          </p>
          <p>
            首次检查会尝试下载平台当前最新的录播，不会补齐全部历史录播。自动检查间隔和保存文件夹可在“设置
            → 视频订阅”中修改。
          </p>
          <p>
            “已记录”是发现并尝试处理的录播数量，不保证每条都已下载完成；下载任务和错误请结合任务队列与日志查看。
          </p>
          <n-table :bordered="false" :single-line="false">
            <thead>
              <tr>
                <th>平台</th>
                <th>示例</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>斗鱼录播</td>
                <td>https://www.douyu.com/93589</td>
              </tr>
              <tr>
                <td>虎牙录播</td>
                <td>https://www.huya.com/910323</td>
              </tr>
            </tbody>
          </n-table>
        </n-card>
      </n-modal>
    </n-spin>
  </div>
</template>

<script setup lang="ts">
defineOptions({ name: "VideoSubscribe" });

import { HelpCircleOutline, CloseOutline } from "@vicons/ionicons5";
import { videoApi } from "@renderer/apis";
import SubscribeModal from "./components/SubscribeModal.vue";
import SubVideoList from "./components/SubVideoList.vue";

import type { VideoAPI } from "@biliLive-tools/http/types/video.js";

const notice = useNotice();
const url = ref("");
const loading = ref(false);
const scanningAll = ref(false);
const subscribeVisible = ref(false);
const showHelpModal = ref(false);
const scanStatus = ref<VideoAPI["SubStatus"]["Resp"] | null>(null);
const subData = ref<VideoAPI["SubList"]["Resp"][0]>({
  id: 0,
  platform: "douyu",
  enable: true,
  lastRunTime: 0,
  roomId: "",
  options: {
    quality: "highest",
    danma: false,
    sendWebhook: false,
  },
  name: "",
  subId: "",
});

const subscribe = async () => {
  if (!url.value.trim()) return;
  loading.value = true;
  try {
    subData.value = await videoApi.subParse(url.value);
    subscribeVisible.value = true;
  } finally {
    loading.value = false;
  }
};

const subVideoList = ref<VideoAPI["SubList"]["Resp"]>([]);
const refresh = async () => {
  const [list, status] = await Promise.all([videoApi.listSub(), videoApi.getSubStatus()]);
  subVideoList.value = list;
  scanStatus.value = status;
};

let refreshTimer: ReturnType<typeof setInterval> | undefined;
onActivated(() => {
  void refresh().catch(() => {});
  refreshTimer = setInterval(() => {
    void refresh().catch(() => {});
  }, 10000);
});
onDeactivated(() => {
  if (refreshTimer) clearInterval(refreshTimer);
});
onUnmounted(() => {
  if (refreshTimer) clearInterval(refreshTimer);
});

const scanAll = async () => {
  scanningAll.value = true;
  try {
    const result = await videoApi.checkAllSubs();
    await refresh();
    notice.success(result.started ? "扫描已启动，请查看各项结果" : "扫描正在进行");
  } finally {
    scanningAll.value = false;
  }
};

const formatTime = (timestamp?: number) =>
  timestamp ? new Date(timestamp).toLocaleString("zh-CN", { hour12: false }) : "暂无";

const handleEdit = (item: VideoAPI["SubList"]["Resp"][0]) => {
  subData.value = {
    id: item.id,
    platform: item.platform,
    options: item.options,
    name: item.name,
    subId: item.id.toString(),
    enable: item.enable,
    lastRunTime: item.lastRunTime,
    roomId: item.roomId,
  };
  subscribeVisible.value = true;
};
</script>

<style scoped lang="less">
.container {
  width: 80%;
  margin: 32px auto 0;
}

.description {
  color: var(--text-secondary);
  line-height: 1.6;
}

.scan-overview {
  margin: 20px 0;
}

.overview-content,
.overview-info {
  display: flex;
  align-items: center;
  gap: 16px;
  flex-wrap: wrap;
}

.overview-content {
  justify-content: space-between;
}

.section-title {
  margin: 20px 0 12px;
}

.list-heading {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 24px;

  h3 {
    margin: 0;
  }
}

.input {
  display: flex;
  align-items: center;
  gap: 10px;
}

@media (max-width: 768px) {
  .container {
    width: 100%;
    margin-top: 16px;
  }
}
</style>
