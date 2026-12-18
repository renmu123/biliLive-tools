<template>
  <n-modal v-model:show="showModal" :mask-closable="false" auto-focus :show-icon="false">
    <n-card
      style="width: 500px"
      :bordered="false"
      size="huge"
      role="dialog"
      aria-modal="true"
      class="card"
    >
      <n-form label-placement="left" :label-width="150">
        <h3>{{ data.name }}</h3>

        <n-form-item>
          <template #label>
            <span class="inline-flex">自动监听</span>
          </template>
          <n-switch v-model:value="data.enable" />
        </n-form-item>

        <n-form-item>
          <template #label>
            <span class="inline-flex">清晰度</span>
          </template>
          <n-select
            v-model:value="data.options.quality"
            :options="qualityOptions"
            style="width: 150px"
          />
        </n-form-item>

        <n-form-item>
          <template #label>
            <span class="inline-flex">发送至webhook</span>
          </template>
          <n-switch v-model:value="data.options.sendWebhook" />
        </n-form-item>

        <n-form-item v-if="data.platform === 'douyu' || isBili">
          <template #label>
            <span class="inline-flex">下载弹幕</span>
          </template>
          <n-switch v-model:value="data.options.danma" />
        </n-form-item>

        <n-form-item v-if="isBili" label="字幕（SRT）">
          <n-select
            :value="data.options.subtitleLang ?? null"
            :options="subtitleOptions"
            placeholder="不下载字幕"
            clearable
            filterable
            tag
            @update:value="(value) => (data.options.subtitleLang = value ?? undefined)"
          />
        </n-form-item>
      </n-form>
      <template #footer>
        <div class="footer">
          <n-button type="default" class="btn" @click="showModal = false">取消</n-button>
          <n-button type="primary" class="btn" @click="confirm">确认</n-button>
        </div>
      </template>
    </n-card>
  </n-modal>
</template>

<script setup lang="ts">
import { videoApi } from "@renderer/apis";

import type { VideoAPI } from "@biliLive-tools/http/types/video.js";

interface Props {
  data: VideoAPI["SubParse"]["Resp"] & {
    id?: number;
    lastRunTime?: number;
  };
}

const showModal = defineModel<boolean>("visible", { required: true, default: false });
const props = defineProps<Props>();
const emits = defineEmits<{
  (event: "add"): void;
  (event: "update"): void;
}>();

const notice = useNotice();
const type = computed(() => {
  return props.data.id ? "update" : "add";
});
const confirm = async () => {
  if (type.value === "add") {
    await videoApi.addSub(props.data);
    notice.success("订阅成功");
    emits("add");
  } else {
    // @ts-ignore
    await videoApi.updateSub(props.data);
    notice.success("更新成功");
    emits("update");
  }
  showModal.value = false;
};

const isBili = computed(
  () => props.data.platform === "bilibili_series" || props.data.platform === "bilibili_season",
);
const subtitleOptions = [
  { label: "自动（优先中文）", value: "auto" },
  { label: "简体中文（zh-CN）", value: "zh-CN" },
  { label: "中文（AI 生成）", value: "ai-zh" },
  { label: "繁体中文（zh-Hant）", value: "zh-Hant" },
  { label: "英语（en）", value: "en" },
  { label: "日语（ja）", value: "ja" },
];
const qualityOptions = computed(() => {
  if (isBili.value) {
    return [
      { label: "最高", value: "highest" },
      { label: "4K", value: "120" },
      { label: "1080P60", value: "116" },
      { label: "1080P+", value: "112" },
      { label: "1080P", value: "80" },
      { label: "720P", value: "64" },
      { label: "480P", value: "32" },
      { label: "360P", value: "16" },
    ];
  }
  if (props.data.platform === "douyu") {
    return [
      {
        label: "最高",
        value: "highest",
      },
      {
        label: "2k60",
        value: "1440p60a",
      },
      {
        label: "1080P60",
        value: "1080p60",
      },
      {
        label: "高清",
        value: "high",
      },
      {
        label: "标清",
        value: "normal",
      },
    ];
  } else if (props.data.platform === "huya") {
    return [
      {
        label: "最高",
        value: "highest",
      },
      { value: "4000", label: "1080P" },
      { value: "1300", label: "720P" },
      { value: "350", label: "360P" },
    ];
  } else {
    return [];
  }
});
</script>

<style scoped lang="less">
.footer {
  text-align: right;
  .btn + .btn {
    margin-left: 10px;
  }
}

.inline-flex {
  display: inline-flex;
  align-items: center;
}

.card {
  max-width: 90vw;
}

.file-container {
  height: 200px;
  overflow: auto;
  border: 1px solid #eeeeee;
  border-radius: 4px;
  padding: 10px;

  .file {
    margin-bottom: 5px;
    display: flex;
    align-items: center;
  }
}

.download-btn {
  width: 100%;
  margin-top: 10px;
}

.path {
  // border: 1px solid #eeeeee;
  border-radius: 4px;
  padding: 5px 0px;
  // margin-top: 10px;
  display: flex;
  align-items: center;
}
</style>
