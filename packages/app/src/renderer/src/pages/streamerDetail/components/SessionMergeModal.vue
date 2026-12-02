<template>
  <n-modal
    :show="true"
    preset="card"
    title="合并场次视频"
    style="width: 580px; max-width: calc(100vw - 32px)"
    :closable="!submitting"
    :mask-closable="false"
    :close-on-esc="!submitting"
    @close="emit('close')"
    @update:show="(show) => !show && emit('close')"
  >
    <n-space vertical :size="16">
      <div>场次：{{ session.title || "未命名场次" }}</div>
      <n-alert type="info">
        <div>将按录制时间顺序合并本场的 {{ session.clips.length }} 个片段。</div>
        <div>保存到首个视频所在文件夹，自动命名为「原文件名-合并.mp4」。原始文件会保留。</div>
      </n-alert>
      <n-checkbox v-model:checked="mergeXml" :disabled="submitting || videoSubmitted">
        合并弹幕
      </n-checkbox>
      <n-text depth="3">合并弹幕需要每个视频都有同名 XML 文件，弹幕时间将随视频片段顺延。</n-text>
      <n-alert type="warning">
        合并采用流复制，不同片段的编码或分辨率可能不一致。操作完成后请打开视频，检查画面、声音及弹幕是否正常。
      </n-alert>
      <n-alert v-if="submitting" type="info" title="正在执行合并操作">
        {{ progressText }}，请稍候。
      </n-alert>
      <n-alert v-if="videoSubmitted" type="success" title="视频合并任务已提交">
        视频将在后台合并，可在任务队列查看进度和输出文件。{{ xmlMerged ? "弹幕已合并。" : "" }}
      </n-alert>
      <n-alert v-if="errorText" type="error" :title="videoSubmitted ? '弹幕合并失败' : '无法合并'">
        {{ errorText }}
        <div v-if="videoSubmitted">视频任务已提交，无需重复合并视频。</div>
      </n-alert>
    </n-space>
    <template #footer>
      <n-space justify="end">
        <n-button :disabled="submitting" @click="emit('close')">
          {{ videoSubmitted ? "关闭" : "取消" }}
        </n-button>
        <n-button v-if="videoSubmitted" type="primary" :disabled="submitting" @click="openQueue">
          查看任务队列
        </n-button>
        <n-button v-else type="primary" :loading="submitting" @click="merge"> 开始合并 </n-button>
      </n-space>
    </template>
  </n-modal>
</template>

<script setup lang="ts">
import { useRouter } from "vue-router";
import { taskApi, danmaApi } from "@renderer/apis";
import { useConfirm } from "@renderer/hooks";
import { prepareSessionMergeFiles, type MergeSession } from "../sessionMerge";

const { session } = defineProps<{ session: MergeSession }>();
const emit = defineEmits<{ close: [] }>();
const router = useRouter();
const confirm = useConfirm();
const mergeXml = ref(true);
const submitting = ref(false);
const videoSubmitted = ref(false);
const xmlMerged = ref(false);
const progressText = ref("");
const errorText = ref("");

const merge = async () => {
  if (submitting.value || videoSubmitted.value) return;
  submitting.value = true;
  errorText.value = "";
  try {
    progressText.value = "正在检查视频和弹幕文件";
    const files = await prepareSessionMergeFiles(session.clips, mergeXml.value);
    const paths = files.map((file) => file.videoPath);
    progressText.value = "正在检查视频兼容性";
    const compatibility = await taskApi.checkMergeVideos(paths);
    if (compatibility.errors.length || compatibility.warnings.length) {
      const [proceed] = await confirm.warning({
        title: "视频片段可能不兼容，是否继续合并？",
        content: [...compatibility.errors, ...compatibility.warnings].join("\n"),
      });
      if (!proceed) return;
    }

    progressText.value = "正在提交视频合并任务";
    await taskApi.mergeVideos(paths, { saveOriginPath: true, keepFirstVideoMeta: true });
    videoSubmitted.value = true;
    if (mergeXml.value) {
      progressText.value = "视频任务已提交，正在合并弹幕";
      await danmaApi.mergeXml(files, { saveOriginPath: true, saveMeta: true });
      xmlMerged.value = true;
    }
  } catch (error) {
    errorText.value = error instanceof Error ? error.message : String(error);
  } finally {
    submitting.value = false;
  }
};

const openQueue = () => {
  emit("close");
  router.push({ name: "Queue" });
};
</script>
