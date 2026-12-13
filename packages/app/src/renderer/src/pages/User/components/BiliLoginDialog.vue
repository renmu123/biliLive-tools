<!-- 登录弹框 -->
<template>
  <n-modal v-model:show="showModal" :mask-closable="false" auto-focus>
    <n-card
      style="width: calc(100% - 60px)"
      :bordered="false"
      size="huge"
      role="dialog"
      aria-modal="true"
      class="card"
    >
      <div style="text-align: center">
        <h2>{{ text }}</h2>
        <h2>使用b站app扫码完成登录<br /></h2>
        <n-qr-code v-if="url" :value="url" color="#409eff" background-color="#F5F5F5" :size="250" />
      </div>
      <template #footer>
        <div class="footer">
          <n-button class="btn" @click="close">取消</n-button>
          <n-button type="primary" class="btn" :disabled="!uid" @click="confirm"> 确认 </n-button>
        </div>
      </template>
    </n-card>
  </n-modal>
</template>

<script setup lang="ts">
import { biliApi } from "@renderer/apis";

const showModal = defineModel<boolean>({ required: true, default: false });
const emits = defineEmits<{
  close: [];
  confirm: [uid?: number];
}>();

const notice = useNotification();

const url = ref("");
const id = ref("");
const text = ref("");
const uid = ref<number>();
let interval: ReturnType<typeof setTimeout> | undefined;
let generation = 0;

const clearLoginInterval = () => {
  clearTimeout(interval);
  interval = undefined;
};
const onOpen = async () => {
  const current = ++generation;
  clearLoginInterval();
  text.value = "正在获取二维码";
  url.value = "";
  id.value = "";
  uid.value = undefined;
  const showError = (error: unknown) => {
    if (current !== generation) return;
    text.value = error instanceof Error ? error.message : "登录失败，请关闭后重试";
    notice.error({ title: "登录失败", description: text.value });
  };
  try {
    const res = await biliApi.qrcode();
    if (current !== generation) {
      void biliApi.loginCancel(res.id).catch(() => {});
      return;
    }
    url.value = res.url;
    id.value = res.id;
    text.value = "等待扫码";
    const poll = async () => {
      try {
        const result = await biliApi.loginPoll(res.id);
        if (current !== generation) return;
        if (result.status === "completed") {
          uid.value = result.uid;
          notice.success({ title: "登录成功", duration: 1000 });
          confirm();
        } else if (result.status === "error") {
          showError(new Error(result.failReason));
        } else {
          text.value = result.res || "等待扫码";
          interval = setTimeout(poll, 2000);
        }
      } catch (error) {
        showError(error);
      }
    };
    interval = setTimeout(poll, 2000);
  } catch (error) {
    showError(error);
  }
};

const cancel = () => {
  generation++;
  clearLoginInterval();
  if (id.value) void biliApi.loginCancel(id.value).catch(() => {});
  id.value = "";
};
onUnmounted(cancel);

const close = () => {
  showModal.value = false;
};

const confirm = () => {
  showModal.value = false;
  emits("confirm", uid.value);
};

watch(
  () => showModal.value,
  () => {
    if (showModal.value) {
      onOpen();
    } else {
      cancel();
      emits("close");
    }
  },
);
</script>

<style scoped lang="less">
.footer {
  text-align: right;
  .btn + .btn {
    margin-left: 10px;
  }
}
</style>
