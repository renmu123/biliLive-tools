<template>
  <div class="container">
    <n-spin :show="loading">
      <h2>
        支持斗鱼、虎牙录播订阅
        <n-icon
          :size="24"
          style="vertical-align: middle; cursor: pointer"
          @click="showHelpModal = true"
        >
          <HelpCircleOutline />
        </n-icon>
      </h2>
      <div class="input">
        <n-input
          v-model:value="url"
          :style="{ width: '80%' }"
          placeholder="请输入斗鱼或虎牙直播间链接，比如：https://www.douyu.com/93589、https://www.huya.com/910323"
          @keyup.enter="subscribe"
        />
        <n-button type="primary" :disabled="!url.trim()" @click="subscribe">订阅</n-button>
      </div>

      <SubVideoList :list="subVideoList" @remove="getSubscribeList" @edit="handleEdit" />
      <SubscribeModal
        v-model:visible="subscribeVisible"
        :data="subData"
        @update="getSubscribeList"
        @add="getSubscribeList"
      />

      <n-modal v-model:show="showHelpModal">
        <n-card
          style="width: 600px"
          title="订阅示例"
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

const url = ref("");
const loading = ref(false);
const subscribeVisible = ref(false);
const showHelpModal = ref(false);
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
const getSubscribeList = async () => {
  subVideoList.value = await videoApi.listSub();
};
getSubscribeList();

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
  margin: 60px auto 0;
}

.input {
  display: flex;
  align-items: center;
}
</style>
