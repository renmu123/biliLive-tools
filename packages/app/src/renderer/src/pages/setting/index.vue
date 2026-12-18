<template>
  <n-modal
    v-model:show="showModal"
    :mask-closable="false"
    :on-after-enter="handleOpen"
    class="setting-modal"
    :class="breakpoint"
  >
    <n-card
      :bordered="false"
      size="huge"
      role="dialog"
      aria-modal="true"
      class="card"
      :style="{
        width: breakpoint === 'mobile' ? '100%' : 'calc(100% - 60px)',
      }"
    >
      <n-tabs v-model:value="selectTab" type="bar" animated placement="left" class="setting-tab">
        <n-tab-pane name="common" tab="基本">
          <n-form ref="formRef" label-placement="left" :label-width="labelWidth">
            <n-form-item v-if="!isWeb">
              <template #label>
                <Tip text="上传崩溃报告" tip="上传崩溃报告至Sentry服务器"></Tip>
              </template>
              <n-switch v-model:value="config.uploadCrashReport" />
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip
                  text="删除至回收站"
                  tip="关闭后若使用“删除源文件”等选项，文件将被直接删除，不会进入回收站，如果使用的文件为smb等远程协议挂载，可能会删除失败，Docker环境不会生效"
                ></Tip>
              </template>
              <n-switch v-model:value="config.trash" />
            </n-form-item>
            <n-form-item>
              <template #label>
                <span class="inline-flex"> 自动检查更新 </span>
              </template>
              <div style="display: inline-flex; align-items: center; gap: 10px">
                <n-switch v-if="!isWeb" v-model:value="config.autoUpdate" />
                <n-button type="primary" ghost @click="checkForUpdates">检查更新</n-button>
              </div>
            </n-form-item>
            <n-form-item v-if="!isWeb">
              <template #label>
                <Tip text="阻止系统休眠" tip="开启后，客户端运行期间系统不会自动进入休眠"></Tip>
              </template>
              <n-switch v-model:value="config.preventSystemSleep" />
            </n-form-item>
            <n-form-item v-if="!isWeb">
              <template #label>
                <span class="inline-flex"> 开启自启动 </span>
              </template>
              <n-switch v-model:value="config.autoLaunch" />
            </n-form-item>
            <n-form-item v-if="!isWeb">
              <template #label>
                <span class="inline-flex"> 最小化到托盘 </span>
              </template>
              <n-switch v-model:value="config.minimizeToTray" />
            </n-form-item>
            <n-form-item v-if="!isWeb">
              <template #label>
                <span class="inline-flex"> 关闭到托盘 </span>
              </template>
              <n-switch v-model:value="config.closeToTray" />
            </n-form-item>
            <n-form-item label="log等级"
              ><n-select v-model:value="config.logLevel" :options="logLevelOptions" />
            </n-form-item>
            <!-- <n-form-item>
              <template #label>
                <span class="inline-flex">
                  https
                  <Tip
                    tip="需重启生效，开启后使用https协议，默认使用自签名证书，所有外部访问如webhook需修改为https协议，桌面版用户如无必要请勿开启"
                  ></Tip>
                </span>
              </template>
              <n-switch v-model:value="config.https" />
            </n-form-item> -->
            <n-form-item>
              <template #label>
                <Tip text="host" :tip="`修改后需重启生效`"></Tip>
              </template>
              <n-input v-model:value="config.host"> </n-input>
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip
                  text="port"
                  :tip="`你可以在浏览器访问 http://127.0.0.1:${config.port} 查询是否启动成功<br/><b>修改后需重启生效</b>`"
                ></Tip>
              </template>
              <n-input-number v-model:value="config.port" min="1" max="65535"> </n-input-number>
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip text="鉴权密钥" tip="用于webui鉴权，修改后需重启生效"></Tip>
              </template>
              <n-input v-model:value="config.passKey" type="password" show-password-on="click">
              </n-input>
            </n-form-item>
            <n-form-item>
              <template #label>
                <span class="inline-flex">
                  <Tip
                    text="事件订阅"
                    :tip="`可以通过webhook接收本软件的事件，具体使用方法请查看文档`"
                  ></Tip>
                </span>
              </template>
              <n-input v-model:value="config.externalWebhook" placeholder="请输入地址" />
            </n-form-item>

            <n-form-item>
              <template #label>
                <span class="inline-flex">
                  <Tip
                    text="自定义二进制文件"
                    :tip="`开启后，将无法自动使用项目内二进制文件，可能导致应用无法使用，请谨慎开启`"
                  ></Tip>
                </span>
              </template>
              <n-switch v-model:value="config.customExecPath" />
            </n-form-item>
            <template v-if="config.customExecPath">
              <n-form-item label="ffmpeg路径">
                <n-input
                  v-model:value="config.ffmpegPath"
                  placeholder="请输入ffmpeg可执行文件路径，需要重启软件"
                />
                <n-icon
                  style="margin-left: 10px"
                  size="24"
                  class="pointer"
                  title="选择文件"
                  v-if="!isWeb"
                  @click="selectFile('ffmpeg', config.ffmpegPath)"
                >
                  <FolderOpenOutline />
                </n-icon>
                <n-icon
                  style="margin-left: 10px"
                  size="24"
                  class="pointer"
                  title="重置"
                  @click="resetBin('ffmpeg')"
                >
                  <Refresh />
                </n-icon>
              </n-form-item>
              <n-form-item label="ffprobe路径">
                <n-input
                  v-model:value="config.ffprobePath"
                  placeholder="请输入ffprobe可执行文件路径，需要重启软件"
                />
                <n-icon
                  style="margin-left: 10px"
                  size="24"
                  class="pointer"
                  v-if="!isWeb"
                  @click="selectFile('ffprobe', config.ffprobePath)"
                >
                  <FolderOpenOutline />
                </n-icon>
                <n-icon
                  style="margin-left: 10px"
                  size="24"
                  class="pointer"
                  title="重置"
                  @click="resetBin('ffprobe')"
                >
                  <Refresh />
                </n-icon>
              </n-form-item>
              <n-form-item label="danmakuFactory路径">
                <n-input
                  v-model:value="config.danmuFactoryPath"
                  placeholder="请输入danmakuFactory可执行文件路径，需要重启软件"
                />
                <n-icon
                  style="margin-left: 10px"
                  size="24"
                  class="pointer"
                  v-if="!isWeb"
                  @click="selectFile('danmakuFactory', config.danmuFactoryPath)"
                >
                  <FolderOpenOutline />
                </n-icon>
                <n-icon
                  style="margin-left: 10px"
                  size="24"
                  class="pointer"
                  title="重置"
                  @click="resetBin('danmakuFactory')"
                >
                  <Refresh />
                </n-icon>
              </n-form-item>
              <n-form-item>
                <template #label>
                  <Tip
                    text="mesio路径"
                    tip="最新测试过的版本为0.4.0，请先去项目查看文档：https://github.com/hua0512/rust-srec/blob/main/mesio-cli/README.md"
                  ></Tip>
                </template>
                <n-input v-model:value="config.mesioPath" placeholder="请输入mesio可执行文件路径" />
                <n-icon
                  style="margin-left: 10px"
                  size="26"
                  class="pointer"
                  v-if="!isWeb"
                  @click="selectFile('mesio', config.mesioPath)"
                >
                  <FolderOpenOutline />
                </n-icon>
              </n-form-item>
              <n-form-item>
                <template #label>
                  <Tip
                    text="录播姬命令行路径"
                    tip="并非官方版本，请先去项目下载：https://github.com/renmu123/BililiveRecorder"
                  ></Tip>
                </template>
                <n-input
                  v-model:value="config.bililiveRecorderPath"
                  placeholder="请输入bililiveRecorder可执行文件路径"
                />
                <n-icon
                  style="margin-left: 10px"
                  size="26"
                  class="pointer"
                  v-if="!isWeb"
                  @click="selectFile('bililive', config.bililiveRecorderPath)"
                >
                  <FolderOpenOutline />
                </n-icon>
              </n-form-item>
              <n-form-item>
                <template #label>
                  <Tip text="audiowaveform路径" tip="根据文档选择对应版本，用于提取音频波形"></Tip>
                </template>
                <n-input
                  v-model:value="config.audiowaveformPath"
                  placeholder="请输入audiowaveform可执行文件路径"
                />
                <n-icon
                  style="margin-left: 10px"
                  size="26"
                  class="pointer"
                  v-if="!isWeb"
                  @click="selectFile('audiowaveform', config.audiowaveformPath)"
                >
                  <FolderOpenOutline />
                </n-icon>
              </n-form-item>
            </template>

            <n-form-item label="lossless-cut路径">
              <n-input
                v-model:value="config.losslessCutPath"
                placeholder="请输入lossless-cut可执行文件路径，设置为空使用默认桌面程序"
              />
              <n-icon
                style="margin-left: 10px"
                size="26"
                class="pointer"
                v-if="!isWeb"
                @click="selectFile('losslessCut', config.losslessCutPath)"
              >
                <FolderOpenOutline />
              </n-icon>
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip
                  text="缓存文件夹"
                  tip="用于存放乱七八糟的临时文件，默认使用系统临时文件夹"
                ></Tip>
              </template>
              <n-input
                v-model:value="config.cacheFolder"
                placeholder="请输入缓存文件夹路径，默认使用系统临时文件夹"
              />
              <n-icon
                style="margin-left: 10px"
                size="26"
                class="pointer"
                title="选择文件夹"
                @click="selectFolder('cache')"
              >
                <FolderOpenOutline />
              </n-icon>
              <n-button
                v-if="!isWeb"
                style="margin-left: 10px"
                type="primary"
                @click="openCacheFolder"
              >
                打开
              </n-button>
            </n-form-item>
            <n-form-item>
              <template #label>
                <Tip
                  text="配置"
                  tip="导出配置文件，导入后重启应用生效，尽量保持版本一致，如果按钮无法使用，请参照常见问题进行手动备份"
                ></Tip>
              </template>
              <n-button type="primary" @click="exportSettingZip" :loading="exportLoading"
                >导出配置</n-button
              >
              <n-button type="primary" style="margin-left: 10px" @click="importSettingZip"
                >导入配置</n-button
              >
            </n-form-item>
          </n-form>
        </n-tab-pane>
        <n-tab-pane name="webhook" tab="Webhook">
          <n-form label-placement="left" :label-width="labelWidth2">
            <n-form-item>
              <template #label>
                <Tip
                  text="webhook总开关"
                  :tip="`如果本软件的录制想使用该功能，请打开录制配置中的发送到webhook选项<br/>其他软件webhook路径：<br/>B站录播姬：http://127.0.0.1:${config.port}/webhook/bililiverecorder<br/>blrec：http://127.0.0.1:${config.port}/webhook/blrec<br/>DDTV：http://127.0.0.1:${config.port}/webhook/ddtv<br/>oneLiveRec：http://127.0.0.1:${config.port}/webhook/oneliverec<br/>自定义（参数见文档）：http://127.0.0.1:${config.port}/webhook/custom <br/>`"
                ></Tip>
              </template>
              <n-switch v-model:value="config.webhook.open" />
            </n-form-item>
            <template v-if="config.webhook.open">
              <n-form-item>
                <template #label>
                  <Tip
                    text="黑名单"
                    tip="设置后相应直播间的视频不会被处理，用英文逗号分隔，如: 123456,1234567，也可以使用*，代表所有房间号"
                  ></Tip>
                </template>
                <n-input
                  v-model:value="config.webhook.blacklist"
                  placeholder="设置需要屏蔽的房间号，用英文逗号分隔"
                />
              </n-form-item>
              <n-form-item label="录播姬工作目录">
                <template #label>
                  <Tip
                    text="录播姬工作目录"
                    tip="仅当你使用录播姬的webhook时，需要配置此选项"
                  ></Tip>
                </template>
                <n-input
                  v-model:value="config.webhook.recoderFolder"
                  placeholder="请选择录播姬工作目录"
                />
                <n-icon
                  style="margin-left: 10px"
                  size="26"
                  class="pointer"
                  @click="selectFolder('recorder')"
                >
                  <FolderOpenOutline />
                </n-icon>
              </n-form-item>
              <CommonSetting
                v-model:data="config.webhook"
                :biliup-presets-options="presetsOptions"
                :ffmpeg-options="ffmpegOptions"
                :global-value="webhookDefaultValue"
                :global-fields-obj="{}"
                :syncConfigs="config.sync.syncConfigs"
                type="global"
                @navigate="navigate"
              ></CommonSetting>

              <h2 style="display: inline-flex; align-items: center">
                独立配置<Tip tip="单独设置房间号的上传配置，会覆盖全局配置" :size="22"></Tip>
              </h2>
              <!-- <div class="flex" style="align-items: center"> -->
              <div class="room-list">
                <span
                  v-for="room in roomList"
                  :key="room.id"
                  class="room"
                  @click="handleRoomDetail(room.id)"
                  >{{ room.id }}<span v-if="room.remark">({{ room.remark }})</span></span
                >
                <n-button type="primary" @click="addRoom"> 添加 </n-button>
              </div>
            </template>
          </n-form>
        </n-tab-pane>
        <n-tab-pane name="sync" tab="文件同步">
          <SyncSetting v-model:data="config"></SyncSetting>
        </n-tab-pane>
        <n-tab-pane name="upload" tab="B站上传">
          <BiliSetting v-model:data="config"></BiliSetting>
        </n-tab-pane>
        <n-tab-pane name="recorder" tab="直播录制">
          <RecordSetting v-model:data="config" @login="handleRecorderLogin"></RecordSetting>
        </n-tab-pane>
        <n-tab-pane name="virtualRecord" tab="虚拟录制">
          <VirtualRecordSetting v-model:data="config"></VirtualRecordSetting>
        </n-tab-pane>
        <n-tab-pane name="cut" tab="切片">
          <CutSetting v-model:data="config"></CutSetting>
        </n-tab-pane>
        <n-tab-pane name="ai" tab="AI配置">
          <AISetting v-model:data="config"></AISetting>
        </n-tab-pane>
        <n-tab-pane name="task" tab="任务">
          <TaskSetting v-model:data="config"></TaskSetting>
        </n-tab-pane>
        <n-tab-pane name="translate" tab="视频订阅">
          <VideoSetting v-model:data="config"></VideoSetting>
        </n-tab-pane>

        <!-- <n-tab-pane name="translate" tab="翻译">
          <TranslateSetting v-model:data="config"></TranslateSetting>
        </n-tab-pane> -->
        <n-tab-pane name="notification" tab="通知">
          <NotificationSetting v-model:data="config"></NotificationSetting>
        </n-tab-pane>
        <n-tab-pane name="other" tab="UI界面">
          <OtherSetting v-model:data="config"></OtherSetting>
        </n-tab-pane>
      </n-tabs>
      <template #footer>
        <div class="footer">
          <n-button class="btn" @click="close">取消</n-button>
          <n-button type="primary" class="btn" @click="saveConfig"> 保存 </n-button>
        </div>
      </template>
    </n-card>
  </n-modal>

  <RoomSettingDialog
    v-model:visible="roomDetailVisible"
    v-model:data="tempRoomDetail"
    :type="roomType"
    :rooms="config.webhook?.rooms ?? {}"
    :biliup-presets-options="presetsOptions"
    :ffmpeg-options="ffmpegOptions"
    :global-fields-obj="roomGlobalCheckObj"
    :global-value="webhookDefaultValue"
    :syncConfigs="config.sync.syncConfigs"
    @save="saveRoomDetail"
    @delete="deleteRoom"
    @navigate="navigate"
  ></RoomSettingDialog>

  <!-- 检查更新弹框 -->
  <CheckUpdateModal v-model:visible="checkUpdateVisible" />
</template>

<script setup lang="ts">
defineOptions({
  name: "Setting",
});
import { useFileDialog } from "@vueuse/core";
import { useRouter } from "vue-router";

import RoomSettingDialog from "./RoomSettingDialog.vue";
import CommonSetting from "./CommonWebhookSetting.vue";
import NotificationSetting from "./NotificationSetting.vue";
import BiliSetting from "./BiliSetting.vue";
import RecordSetting from "./RecordSetting.vue";
import TaskSetting from "./TaskSetting.vue";
import VideoSetting from "./VideoSetting.vue";
import SyncSetting from "./SyncSetting.vue";
import CutSetting from "./CutSetting.vue";
import OtherSetting from "./OtherSetting.vue";
import AISetting from "./AISetting.vue";
import VirtualRecordSetting from "./VirtualRecordSetting.vue";
import CheckUpdateModal from "@renderer/components/checkUpdateModal.vue";
// import TranslateSetting from "./TranslateSetting.vue";
import { useAppConfig } from "@renderer/stores";
import { cloneDeep } from "lodash-es";
import { saveAs } from "file-saver";
import { useConfirm } from "@renderer/hooks";
import { FolderOpenOutline, Refresh } from "@vicons/ionicons5";
import { deepRaw } from "@renderer/utils";
import { showDirectoryDialog } from "@renderer/utils/fileSystem";
import { videoPresetApi, ffmpegPresetApi, configApi, commonApi } from "@renderer/apis";
import { useThemeStore } from "@renderer/stores/theme";
import { useBreakpoints } from "@renderer/hooks/useBreakpoints";

import type { AppConfig, BiliupPreset, AppRoomConfig } from "@biliLive-tools/types";

const notice = useNotification();
const router = useRouter();
const appConfigStore = useAppConfig();
const showModal = defineModel<boolean>({ required: true, default: false });
const isWeb = computed(() => window.isWeb);
const { breakpoint, isMobile } = useBreakpoints();
const labelWidth = computed(() => {
  return isMobile.value ? "90px" : "150px";
});

const labelWidth2 = computed(() => {
  return isMobile.value ? "90px" : "135px";
});

// @ts-ignore
const config: Ref<AppConfig> = ref({
  task: {
    maxNum: 300,
    ffmpegMaxNum: 3,
    douyuDownloadMaxNum: -1,
    biliUploadMaxNum: -1,
    biliDownloadMaxNum: -1,
    syncMaxNum: 3,
  },
  sync: {
    syncConfigs: [],
  },
});
// @ts-ignore
const initConfig: Ref<AppConfig> = ref({});

const logLevelOptions = ref<{ label: string; value: any }[]>([
  { label: "debug", value: "debug" },
  { label: "info", value: "info" },
  { label: "warn", value: "warn" },
  { label: "error", value: "error" },
]);

const confirm = useConfirm();
const { setTheme } = useThemeStore();
const saveConfig = async (): Promise<boolean> => {
  if (
    !isWeb.value &&
    initConfig.value.webhook.recoderFolder &&
    initConfig.value.webhook.recoderFolder !== config.value.webhook.recoderFolder
  ) {
    const isExits = await window.api.exits(
      window.path.join(config.value.webhook.recoderFolder, "config.json"),
    );
    if (!isExits) {
      const [status] = await confirm.warning({
        content: "录播姬目录下应该有一个名为config.json的文件，请确认选择的目录是否正确？",
      });
      if (!status) return false;
    }
  }
  // passKey 为空时不保存
  if (!config.value.passKey) {
    notice.error({
      title: "鉴权密钥不能为空",
      duration: 1000,
    });
    return false;
  }

  await configApi.save(deepRaw(config.value));
  setTheme(config.value.theme);
  // 设置自动启动
  window?.api?.common?.setOpenAtLogin(config.value.autoLaunch || false);
  close();
  appConfigStore.getAppConfig();
  return true;
};

const handleRecorderLogin = async (platform: "bilibili" | "douyu") => {
  const platformName = platform === "bilibili" ? "B站" : "斗鱼";
  const [status] = await confirm.warning({
    title: `前往${platformName}登录`,
    content: `即将保存当前设置并跳转到用户页的${platformName}页面。是否继续？`,
    positiveText: "保存并跳转",
    negativeText: "取消",
  });
  if (!status) return;

  try {
    if (!(await saveConfig())) return;
  } catch (error) {
    notice.error({
      title: "保存设置失败",
      content: error instanceof Error ? error.message : String(error),
      duration: 3000,
    });
    return;
  }
  await router.push({ name: "User", query: { tab: platform } });
};

const close = () => {
  showModal.value = false;
};

const getConfig = async () => {
  const data = await configApi.get();
  config.value = data;
  initConfig.value = cloneDeep(data);
};

/**
 * 选择二进制文件的地址
 * @param file bin文件类型
 * @param defaultPath 默认地址
 */
const selectFile = async (
  type:
    | "ffmpeg"
    | "ffprobe"
    | "danmakuFactory"
    | "losslessCut"
    | "mesio"
    | "cache"
    | "bililive"
    | "audiowaveform",
  defaultPath: string,
) => {
  const files = await window.api.openFile({
    multi: false,
    defaultPath,
  });
  if (!files) return;

  if (type === "ffmpeg") {
    config.value.ffmpegPath = files[0];
  } else if (type === "ffprobe") {
    config.value.ffprobePath = files[0];
  } else if (type === "danmakuFactory") {
    config.value.danmuFactoryPath = files[0];
  } else if (type === "losslessCut") {
    config.value.losslessCutPath = files[0];
  } else if (type === "mesio") {
    config.value.mesioPath = files[0];
  } else if (type === "bililive") {
    config.value.bililiveRecorderPath = files[0];
  } else if (type === "audiowaveform") {
    config.value.audiowaveformPath = files[0];
  } else {
    console.error("未知文件类型");
  }
};

/**
 * 重置二进制文件的地址
 */
const resetBin = async (type: "ffmpeg" | "ffprobe" | "danmakuFactory") => {
  if (type === "ffmpeg") {
    config.value.ffmpegPath = await configApi.resetBin(type);
  } else if (type === "ffprobe") {
    config.value.ffprobePath = await configApi.resetBin(type);
  } else if (type === "danmakuFactory") {
    config.value.danmuFactoryPath = await configApi.resetBin(type);
  } else {
    console.error("未知文件类型");
  }
};

const selectFolder = async (type: "recorder" | "cache") => {
  let defaultPath = "";
  if (type === "recorder") {
    defaultPath = config.value.webhook.recoderFolder;
  } else if (type === "cache") {
    defaultPath = config.value.cacheFolder;
  } else {
    throw new Error("未知文件类型");
  }
  let file: string | undefined = await showDirectoryDialog({
    defaultPath,
  });

  if (!file) return;

  if (type === "recorder") {
    config.value.webhook.recoderFolder = file;
  } else if (type === "cache") {
    config.value.cacheFolder = file;
  } else {
    throw new Error("未知文件类型");
  }
};

const openCacheFolder = async () => {
  const cachePath = await commonApi.getTempPath();

  // 使用系统默认程序打开文件夹
  window.api.openPath(cachePath);
};

const handleOpen = async () => {
  await Promise.all([getPresets(), getPresetOptions()]);
  await getConfig();
};

const presets = ref<BiliupPreset[]>([]);
const getPresets = async () => {
  presets.value = await videoPresetApi.list();
};
const presetsOptions = computed(() => {
  return presets.value.map((item) => {
    return {
      label: item.name,
      value: item.id,
    };
  });
});

const roomList = computed(() => {
  return Object.entries(config.value.webhook.rooms).map(([id, value]) => {
    return {
      id,
      ...value,
    };
  });
});

// 房间具体设置
const roomType = ref<"edit" | "add">("add");
const roomDetailVisible = ref(false);
const roomGlobalCheckObj = ref<{
  [key: string]: boolean;
}>({});
const globalFields = ref([
  "uid",
  "minSize",
  "title",
  "uploadPresetId",
  "danmu",
  "burnWithoutDanmu",
  "ffmpegPreset",
  "danmuPreset",
  "autoPartMerge",
  "partMergeMinute",
  "hotProgressSample",
  "hotProgressHeight",
  "hotProgressColor",
  "hotProgressFillColor",
  "hotProgress",
  "useLiveCover",
  "convert2Mp4",
  "flvRepair",
  "syncId",
  "afterConvertAction",
  "uploadHandleTime",
  "limitUploadTime",
  "uploadNoDanmu",
  "uploadToSameMedia",
  "noDanmuVideoPreset",
  "limitVideoConvertTime",
  "videoHandleTime",
  "partTitleTemplate",
  "afterUploadDeletAction",
]);
const webhookDefaultValue = computed(() => {
  if (!config.value.webhook) return {};

  const data = cloneDeep(config.value.webhook);
  // @ts-ignore
  delete data.rooms;
  // @ts-ignore
  delete data.blacklist;
  // @ts-ignore
  delete data.recoderFolder;

  return data;
});

const handleRoomDetail = (roomId: string) => {
  roomType.value = "edit";
  const room = config.value.webhook.rooms[roomId];
  tempRoomDetail.value = {
    id: roomId,
    ...cloneDeep(room),
  };

  const noGlobalFields = room.noGlobal ?? [];
  for (const key of globalFields.value) {
    roomGlobalCheckObj.value[key] = !noGlobalFields.includes(key);

    if (roomGlobalCheckObj.value[key]) {
      tempRoomDetail.value[key] = cloneDeep(webhookDefaultValue.value[key]);
    }
  }

  console.log(roomGlobalCheckObj.value, room);
  roomDetailVisible.value = true;
};

const tempRoomDetail = ref<AppRoomConfig & { id?: string }>({
  id: undefined,
  uid: undefined,
  open: true,
  minSize: 0,
  title: "",
  uploadPresetId: "",
  remark: "",
  danmu: false,
  burnWithoutDanmu: false,
  ffmpegPreset: undefined,
  danmuPreset: undefined,
  autoPartMerge: false,
  partMergeMinute: 10,
  hotProgress: false,
  useLiveCover: false,
  hotProgressSample: 30,
  hotProgressHeight: 60,
  hotProgressColor: "#f9f5f3",
  hotProgressFillColor: "#333333",
  convert2Mp4: false,
  flvRepair: false,
  syncId: undefined,
  afterConvertAction: [],
  uploadHandleTime: ["00:00:00", "23:59:59"],
  limitUploadTime: false,
  uploadNoDanmu: false,
  uploadToSameMedia: false,
  noDanmuVideoPreset: undefined,
  limitVideoConvertTime: false,
  videoHandleTime: ["00:00:00", "23:59:59"],
  partTitleTemplate: "",
  afterUploadDeletAction: "none",
});
const saveRoomDetail = (data: AppRoomConfig & { id?: string }) => {
  config.value.webhook.rooms[data.id!] = data;
};
const deleteRoom = (roomId: string) => {
  delete config.value.webhook.rooms[roomId];
  roomDetailVisible.value = false;
};

const ffmpegOptions = ref<any[]>([]);
const getPresetOptions = async () => {
  ffmpegOptions.value = await ffmpegPresetApi.options();
};

const addRoom = () => {
  roomType.value = "add";
  // @ts-ignore
  tempRoomDetail.value = {
    id: undefined,
    open: true,
    remark: "",
    ...cloneDeep(webhookDefaultValue.value),
  };
  console.log("tempRoomDetail", tempRoomDetail.value);
  roomDetailVisible.value = true;

  for (const key of globalFields.value) {
    roomGlobalCheckObj.value[key] = true;
  }
  console.log(roomGlobalCheckObj.value);
};
const exportLoading = ref(false);

// 导出配置
const exportSettingZip = async () => {
  exportLoading.value = true;
  try {
    const version = await commonApi.version();
    const name = `biliLive-tools-${version}-${new Date().getTime()}-配置备份.zip`;

    // 导出文件
    const blob = await configApi.exportConfig();
    saveAs(blob, name);
  } catch {
    notice.error({
      title: "导出失败",
      duration: 1000,
    });
  } finally {
    exportLoading.value = false;
  }
};

// 导入配置
const { open: openImportFile, onChange: onImportFileChange } = useFileDialog({
  accept: ".zip",
  directory: false,
  multiple: false,
});

onImportFileChange((files) => {
  if (!files) return;
  if (files.length === 0) return;
  console.log(files[0]);
  confirmImportSettingZip(files[0]);
});
const importSettingZip = async () => {
  const [status] = await confirm.warning({
    content:
      "导入前请尽量保持版本一致，部分配置将在重启后生效，导入后所有配置都将被替换，是否继续？",
  });
  if (!status) return;
  openImportFile();
};

const confirmImportSettingZip = async (file: File) => {
  await configApi.importConfig(file);

  await confirm.warning({
    content: "导入成功，重启应用后生效",
  });
  showModal.value = false;
};

const selectTab = ref<string>("common");
defineExpose({
  set: async (
    tab?: string,
    extra?: {
      roomId?: string;
    },
  ) => {
    if (tab) {
      selectTab.value = tab;
    }
    if (selectTab.value === "webhook" && extra?.roomId) {
      if (config?.value?.webhook?.rooms?.[extra.roomId]) {
        handleRoomDetail(extra.roomId);
      }
    }
  },
});

const checkUpdateVisible = ref(false);
// 检查更新
const checkForUpdates = async () => {
  if (isWeb.value) {
    // const res = await commonApi.checkUpdate();
    checkUpdateVisible.value = true;
    return;
  } else {
    await window.api.common.checkUpdate();
  }
};

const navigate = (tab: string) => {
  selectTab.value = tab;
};
</script>

<style scoped lang="less">
.footer {
  text-align: right;
  .btn + .btn {
    margin-left: 10px;
  }
}
.room-list {
  gap: 15px;
  flex-wrap: wrap;
  display: flex;
  align-items: center;
  .room {
    padding: 8px 14px;
    cursor: pointer;
    border: 1px solid #eee;
    border-radius: 4px;
    &:hover {
      border: 1px solid #358457;
    }
  }
}
.setting-modal > :deep(.n-card-content) {
  padding-bottom: 0 !important;
  padding-right: 0px !important;
}
.setting-modal.mobile > :deep(.n-card-content) {
  padding-left: 0 !important;
}
.setting-tab > :deep(.n-tab-pane) {
  overflow: auto;
  height: calc(100vh - 170px);
  scrollbar-gutter: stable;
  padding-right: 6px;
}
</style>
