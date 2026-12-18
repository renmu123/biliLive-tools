<template>
  <n-modal v-model:show="roomDetailVisible" :mask-closable="false">
    <n-card :bordered="false" size="small" role="dialog" aria-modal="true" style="width: 800px">
      <n-form label-placement="left" :label-width="labelWidth">
        <n-form-item v-if="props.type === 'add'" label="房间号">
          <n-input v-model:value="data.id" placeholder="请输入房间号" />
        </n-form-item>
        <n-form-item>
          <template #label>
            <span class="inline-flex">
              开启
              <Tip tip="直播间是否开启webhook，覆盖黑名单配置"></Tip>
            </span>
          </template>
          <n-switch v-model:value="data.open" />
        </n-form-item>
        <n-form-item>
          <template #label>
            <span class="inline-flex">
              备注
              <Tip tip="仅用于提示"></Tip>
            </span>
          </template>
          <n-input v-model:value="data.remark" placeholder="请输入备注" clearable />
        </n-form-item>
        <CommonSetting
          v-model:data="data"
          v-model:global-fields-obj="globalFieldsObj"
          :biliup-presets-options="props.biliupPresetsOptions"
          :ffmpeg-options="props.ffmpegOptions"
          :global-value="props.globalValue"
          :syncConfigs="props.syncConfigs"
          type="room"
        >
        </CommonSetting>
      </n-form>
      <template #footer>
        <div class="footer">
          <n-button v-if="props.type === 'edit'" text type="error" class="btn" @click="deleteRoom">
            删除
          </n-button>
          <n-button class="btn" @click="roomDetailVisible = false">取消</n-button>
          <n-button v-if="props.type !== 'add'" type="info" class="btn" @click="copyRoom">
            复制
          </n-button>
          <n-button type="primary" class="btn" @click="saveRoomDetail"> 确认 </n-button>
        </div>
      </template>
    </n-card>
  </n-modal>
  <n-modal v-model:show="copyVisible" :mask-closable="false">
    <n-card :bordered="false" size="small" role="dialog" aria-modal="true" style="width: 400px">
      <n-form label-placement="left" :label-width="copyLabelWidth">
        <n-form-item label="房间号">
          <n-input v-model:value="copyData.id" placeholder="请输入房间号" />
        </n-form-item>
        <n-form-item>
          <template #label>
            <span class="inline-flex">
              备注
              <Tip tip="仅用于提示"></Tip>
            </span>
          </template>
          <n-input v-model:value="copyData.remark" placeholder="请输入备注" clearable />
        </n-form-item>
      </n-form>

      <template #footer>
        <div class="footer">
          <n-button class="btn" @click="copyVisible = false">取消</n-button>
          <n-button type="primary" class="btn" @click="saveCopyRoom"> 确认 </n-button>
        </div>
      </template>
    </n-card>
  </n-modal>
</template>

<script setup lang="ts">
import CommonSetting from "./CommonWebhookSetting.vue";
import { useBreakpoints, useConfirm } from "@renderer/hooks";
import { cloneDeep } from "lodash-es";

import type { AppRoomConfig, SyncType } from "@biliLive-tools/types";

type Options = {
  value: string;
  label: string;
}[];

const props = defineProps<{
  type: "edit" | "add";
  rooms: Record<string, AppRoomConfig>;
  biliupPresetsOptions: Options;
  ffmpegOptions: Options;
  globalValue: {
    [key: string]: any;
  };
  syncConfigs: {
    id: string;
    name: string;
    syncSource: SyncType;
  }[];
}>();

const roomDetailVisible = defineModel("visible", {
  type: Boolean,
  default: false,
});
const data = defineModel<AppRoomConfig & { id?: string }>("data", {
  default: () => {},
});
const globalFieldsObj = defineModel<{
  [key: string]: boolean;
}>("globalFieldsObj", {
  type: Object,
  default: () => {},
});
const { isMobile } = useBreakpoints();
const labelWidth = computed(() => {
  return isMobile.value ? "90px" : "130px";
});
const copyLabelWidth = computed(() => {
  return isMobile.value ? "90px" : "auto";
});
const confirm = useConfirm();

const emits = defineEmits<{
  (event: "save", value: AppRoomConfig & { id?: string }): void;
  (event: "delete", value: string): void;
}>();
const notice = useNotification();

const buildRoomConfig = () => {
  const room = cloneDeep(data.value);
  room.noGlobal = Object.entries(globalFieldsObj.value)
    .filter(([, useGlobal]) => !useGlobal)
    .map(([key]) => key);
  return room;
};

const saveRoom = async (room: AppRoomConfig & { id?: string }, type: "edit" | "add") => {
  const id = type === "add" ? room.id?.trim() : room.id;
  if (!id) {
    notice.error({
      title: "请输入房间号",
      duration: 1000,
    });
    return;
  }
  if (type === "add" && Object.hasOwn(props.rooms, id)) {
    notice.error({
      title: `房间号 ${id} 已存在，请直接编辑`,
      duration: 3000,
    });
    return;
  }
  if (type === "add" && !/^\d+$/.test(id)) {
    const [status] = await confirm.warning({
      content: "确认输入的房间号是否正确？非直播间链接，短号等",
    });
    if (!status) return;
  }
  emits("save", { ...room, id });
  roomDetailVisible.value = false;
  copyVisible.value = false;
};

const saveRoomDetail = () => saveRoom(buildRoomConfig(), props.type);

const deleteRoom = async () => {
  const [status] = await confirm.warning({
    content: "是否确认删除？",
  });
  if (!status) return;
  emits("delete", data.value.id!);
  roomDetailVisible.value = false;
};

// @ts-ignore
const copyData = ref<AppRoomConfig & { id?: string }>({});
const copyVisible = ref(false);
const copyRoom = () => {
  copyData.value = { ...buildRoomConfig(), id: "", remark: "" };
  copyVisible.value = true;
};
const saveCopyRoom = () => saveRoom(copyData.value, "add");
</script>

<style scoped>
.footer {
  text-align: right;
  .btn + .btn {
    margin-left: 10px;
  }
}
</style>
