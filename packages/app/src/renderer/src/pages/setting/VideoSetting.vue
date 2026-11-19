<template>
  <div class="">
    <n-form label-placement="left" :label-width="labelWidth">
      <n-form-item>
        <template #label>
          <span class="inline-flex"> 保存文件夹 </span>
        </template>
        <n-input v-model:value="config.video.subSavePath" placeholder="请选择要保存的文件夹" />
        <n-icon style="margin-left: 10px" size="26" class="pointer" @click="selectFolder">
          <FolderOpenOutline />
        </n-icon>
      </n-form-item>
      <n-form-item>
        <template #label> <Tip text="检查间隔" tip="设置太短没什么用"></Tip> </template>
        <n-input-number v-model:value="config.video.subCheckInterval" :min="1" :step="30">
          <template #suffix>分钟</template>
        </n-input-number>
      </n-form-item>
    </n-form>
  </div>
</template>

<script setup lang="ts">
import { useBreakpoints } from "@renderer/hooks";
import { showDirectoryDialog } from "@renderer/utils/fileSystem";
import { FolderOpenOutline } from "@vicons/ionicons5";

import type { AppConfig } from "@biliLive-tools/types";

const config = defineModel<AppConfig>("data", {
  default: () => {},
});
const { isMobile } = useBreakpoints();
const labelWidth = computed(() => {
  return isMobile.value ? "90px" : "150px";
});

const selectFolder = async () => {
  let file: string | undefined = await showDirectoryDialog({
    defaultPath: config.value.video.subSavePath,
  });

  if (!file) return;
  config.value.video.subSavePath = file;
};
</script>

<style scoped lang="less">
.item {
  display: flex;
}
</style>
