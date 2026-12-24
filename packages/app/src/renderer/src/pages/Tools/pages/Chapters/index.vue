<template>
  <main class="chapters">
    <n-space align="center">
      <n-button type="primary" :disabled="busy || !uid" @click="choose">选择稿件</n-button>
      <span v-if="!uid">请先登录 B 站投稿账号</span>
      <span v-else-if="!page">选择已过审的稿件，按分 P 编辑进度条章节。</span>
      <template v-else>
        <n-button :disabled="busy" @click="load(page.aid, page.cid)">重新读取</n-button>
        <n-button :disabled="!page.cards.length" @click="download(page)">导出原章节 TXT</n-button>
      </template>
    </n-space>
    <n-alert v-if="error" type="error">{{ error }}</n-alert>
    <n-alert v-if="message" type="info">{{ message }}</n-alert>
    <n-spin :show="busy">
      <template v-if="page">
        <h3>{{ page.title }}</h3>
        <p>{{ page.bvid }} · 投稿账号 {{ uid }}</p>
        <n-select
          :value="page.cid"
          :options="parts"
          :disabled="busy"
          @update:value="load(page.aid, $event)"
        />
        <p>
          每行填写时间和标题，从 00:00 开始。最多 {{ page.rules.limit }} 章，每章至少
          {{ page.rules.stay }} 秒。
        </p>
        <n-space align="center">
          <n-button :disabled="locked" @click="fileInput?.click()">导入 TXT</n-button>
          <input ref="fileInput" hidden type="file" accept=".txt,text/plain" @change="importFile" />
          <n-button :disabled="locked || !dirty" @click="text = original">还原已读取内容</n-button>
        </n-space>
        <n-input
          v-model:value="text"
          type="textarea"
          :disabled="locked"
          :rows="9"
          :placeholder="'00:00:00 开场\n00:03:20 第一局'"
          style="margin: 12px 0"
        />
        <n-alert v-if="preview.error && text.trim()" type="warning">{{ preview.error }}</n-alert>
        <n-data-table
          v-if="preview.cards.length"
          :columns="columns"
          :data="preview.cards"
          size="small"
        />
        <n-button
          type="primary"
          style="margin-top: 16px"
          :disabled="!canSave"
          @click="confirming = true"
          >提交章节</n-button
        >
        <n-modal
          v-model:show="confirming"
          preset="dialog"
          title="确认提交章节"
          positive-text="确认提交"
          negative-text="取消"
          @positive-click="save"
        >
          将用 {{ preview.cards.length }} 个章节替换《{{ page.title }}》{{ selectedPart }} 的全部
          {{ page.cards.length }} 个原章节。其他分 P 保持不变。
        </n-modal>
      </template>
    </n-spin>
    <AppendVideoDialog
      v-model="selectedAid"
      v-model:visible="selecting"
      hint="选择已过审的稿件，确认后读取章节。"
      @confirm="load(Number($event))"
    />
  </main>
</template>

<script setup lang="ts">
import { saveAs } from "file-saver";
import { onBeforeRouteLeave } from "vue-router";
import {
  chapterText,
  chapterTime,
  parseChapters,
  type Chapter,
  type ChapterPage,
} from "@biliLive-tools/shared/utils/chapters.js";
import { useAppConfig } from "@renderer/stores";
import { biliApi } from "@renderer/apis";
import AppendVideoDialog from "@renderer/components/AppendVideoDialog.vue";

const config = useAppConfig();
const uid = computed(() => config.appConfig.uid);
const selectedAid = ref("");
const selecting = ref(false);
const confirming = ref(false);
const busy = ref(false);
const pending = ref(false);
const locked = computed(() => busy.value || pending.value);
const page = ref<ChapterPage>();
const fileInput = ref<HTMLInputElement>();
const text = ref("");
const message = ref("");
const error = ref("");
const original = computed(() => chapterText(page.value?.cards ?? []));
const dirty = computed(() => text.value !== original.value);
const parts = computed(
  () =>
    page.value?.parts.map((p, i) => ({
      value: p.cid,
      label: `P${i + 1} · ${p.title} · ${chapterTime(p.duration)}`,
    })) ?? [],
);
const selectedPart = computed(() => parts.value.find((p) => p.value === page.value?.cid)?.label);
const columns = [
  { title: "开始", key: "from", width: 100, render: (card: Chapter) => chapterTime(card.from) },
  { title: "结束", key: "to", width: 100, render: (card: Chapter) => chapterTime(card.to) },
  { title: "章节标题", key: "content" },
];
const preview = computed(() => {
  try {
    return { cards: page.value ? parseChapters(text.value, page.value) : [], error: "" };
  } catch (e) {
    return { cards: [], error: (e as Error).message };
  }
});

const canSave = computed(() => !locked.value && dirty.value && !preview.value.error);

watch(uid, () => {
  page.value = undefined;
  text.value = message.value = error.value = "";
  selecting.value = confirming.value = pending.value = false;
});

function canDiscard() {
  return pending.value || !dirty.value || window.confirm("放弃未保存的章节修改？");
}
onBeforeRouteLeave(() => !busy.value && canDiscard());

function showPage(data: ChapterPage) {
  page.value = data;
  text.value = original.value;
  pending.value = false;
}

// 切换投稿账号后，旧请求的结果和错误都不应显示在新账号下。
async function run<T>(request: (uid: number) => Promise<T>, apply: (result: T) => void) {
  const account = uid.value;
  if (!account || busy.value) return;
  busy.value = true;
  error.value = message.value = "";
  try {
    const result = await request(account);
    if (uid.value === account) apply(result);
  } catch (e) {
    if (uid.value === account) error.value = String(e || "请求失败，请重新读取");
  } finally {
    busy.value = false;
  }
}

function choose() {
  selectedAid.value = "";
  selecting.value = true;
}

function load(aid: number, cid?: number) {
  if (!canDiscard()) return;
  return run((uid) => biliApi.getChapters(uid, aid, cid), showPage);
}

function save() {
  const current = page.value;
  if (!current || !canSave.value) return;
  return run(
    (uid) => biliApi.saveChapters(uid, current, text.value),
    (result) => {
      if (result.status === "pending") {
        // 平台已接收，重新读取前锁定编辑，避免用户再次提交。
        pending.value = true;
        message.value = "平台已接受提交，暂未回读到相同内容。请稍后重新读取。";
        return;
      }
      showPage(result.page);
      message.value =
        result.status === "verified"
          ? "已提交并回读一致，公开显示时间以 B 站审核为准。"
          : "章节没有变化。";
    },
  );
}

function importFile(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file || !canDiscard()) return;
  return run(
    () => file.text(),
    (content) => {
      text.value = content;
    },
  );
}

function download({ bvid, cid }: ChapterPage) {
  saveAs(new Blob([original.value], { type: "text/plain;charset=utf-8" }), `${bvid}-${cid}.txt`);
}
</script>

<style scoped>
.chapters {
  max-width: 900px;
  margin: 0 auto;
  padding: 12px;
}
.chapters :deep(.n-alert) {
  margin-top: 12px;
}
</style>
