<template>
  <n-modal
    v-model:show="showModal"
    :mask-closable="false"
    :close-on-esc="!saving"
    @after-leave="reset"
  >
    <n-card
      title="导入 Cookie"
      style="width: calc(100% - 60px); max-width: 600px"
      :bordered="false"
      role="dialog"
      aria-modal="true"
    >
      <n-space vertical :size="16">
        <n-text>
          当前账号 UID：{{ uid }}。导入成功后替换该账号授权；Cookie 必须属于此账号。
        </n-text>
        <n-input
          v-model:value="cookie"
          type="textarea"
          :autosize="{ minRows: 5, maxRows: 10 }"
          :disabled="saving"
          placeholder="SESSDATA=...; bili_jct=...; DedeUserID=..."
          :input-props="{ spellcheck: false, autocomplete: 'off', 'aria-label': 'B站 Cookie' }"
        />
        <n-text depth="3">Cookie 文本不含有效期，导入后有效期记为未知。</n-text>
        <n-alert v-if="error" type="error">{{ error }}</n-alert>
      </n-space>
      <template #footer>
        <n-space justify="end">
          <n-button :disabled="saving" @click="showModal = false">取消</n-button>
          <n-button type="primary" :loading="saving" :disabled="!cookie.trim()" @click="submit">
            校验并导入
          </n-button>
        </n-space>
      </template>
    </n-card>
  </n-modal>
</template>

<script setup lang="ts">
import { userApi } from "@renderer/apis";

const showModal = defineModel<boolean>({ required: true });
const props = defineProps<{ uid: number }>();
const emit = defineEmits<{ imported: [] }>();
const cookie = ref("");
const error = ref("");
const saving = ref(false);
const reset = () => {
  cookie.value = "";
  error.value = "";
};
watch(showModal, (show) => {
  if (show) reset();
});

const submit = async () => {
  if (saving.value || !cookie.value.trim()) return;
  saving.value = true;
  error.value = "";
  try {
    await userApi.importCookie(props.uid, cookie.value.trim());
    reset();
    showModal.value = false;
    emit("imported");
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err || "导入失败，请稍后重试");
  } finally {
    saving.value = false;
  }
};
</script>
