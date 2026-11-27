<template>
  <n-modal v-model:show="visible" :mask-closable="false">
    <n-card
      title="备份设置"
      :bordered="false"
      role="dialog"
      aria-modal="true"
      style="width: 600px; max-width: calc(100vw - 32px)"
    >
      <n-form label-placement="left" label-width="100">
        <n-form-item>
          <template #label>
            <Tip
              text="手动备份"
              tip="导出配置备份文件，导入后重启应用生效，尽量保持版本一致，如果按钮无法使用，请参照常见问题进行手动备份"
            />
          </template>
          <n-space>
            <n-button type="primary" :loading="exportLoading" @click="emit('export-backup')">
              导出备份
            </n-button>
            <n-button type="primary" @click="emit('import-backup')">导入备份</n-button>
          </n-space>
        </n-form-item>
        <n-form-item label="自动备份">
          <n-switch v-model:value="draft.enabled" />
        </n-form-item>
        <n-form-item label="备份间隔">
          <n-input-number
            v-model:value="draft.interval"
            :min="1"
            :precision="0"
            :disabled="!draft.enabled"
          >
            <template #suffix>小时</template>
          </n-input-number>
        </n-form-item>
        <n-form-item label="备份目录">
          <n-input
            v-model:value="draft.directory"
            placeholder="留空使用软件数据目录下的 backup 文件夹"
            :disabled="!draft.enabled"
            clearable
          />
          <n-button style="margin-left: 8px" :disabled="!draft.enabled" @click="selectDirectory">
            选择
          </n-button>
        </n-form-item>
      </n-form>
      <template #footer>
        <n-space justify="end">
          <n-button @click="visible = false">取消</n-button>
          <n-button type="primary" @click="confirm">确认</n-button>
        </n-space>
      </template>
    </n-card>
  </n-modal>
</template>

<script setup lang="ts">
import type { AppConfig } from "@biliLive-tools/types";
import { showDirectoryDialog } from "@renderer/utils/fileSystem";

defineProps<{ exportLoading: boolean }>();
const emit = defineEmits<{
  "export-backup": [];
  "import-backup": [];
}>();
const visible = defineModel<boolean>("visible", { default: false });
const data = defineModel<AppConfig["autoBackup"]>("data", { required: true });
const draft = ref<{ enabled: boolean; interval: number | null; directory: string }>({
  enabled: false,
  interval: 7 * 24,
  directory: "",
});
const message = useMessage();
watch(visible, (show) => {
  if (show) {
    draft.value = {
      enabled: data.value?.enabled ?? false,
      interval: data.value?.interval ?? 7 * 24,
      directory: data.value?.directory ?? "",
    };
  }
});
const selectDirectory = async () => {
  const directory = await showDirectoryDialog({ defaultPath: draft.value.directory });
  if (directory) draft.value.directory = directory;
};
const confirm = () => {
  const interval = draft.value.interval;
  if (interval === null || !Number.isSafeInteger(interval) || interval < 1) {
    message.error("备份间隔必须为大于等于 1 的整数小时");
    return;
  }
  const directory = draft.value.directory.trim();
  if (directory && !/^(\/|[a-zA-Z]:[\\/]|\\\\)/.test(directory)) {
    message.error("请选择或输入备份目录的绝对路径");
    return;
  }
  data.value = { ...draft.value, interval, directory };
  visible.value = false;
};
</script>
