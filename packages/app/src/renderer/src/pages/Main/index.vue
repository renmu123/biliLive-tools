<template>
  <n-space vertical>
    <n-layout :has-sider="!isMobile && !hideNavigation" class="layout" position="absolute">
      <n-layout-sider
        v-if="!isMobile && !hideNavigation"
        bordered
        collapse-mode="width"
        :collapsed-width="64"
        :width="160"
        :collapsed="collapsed"
        show-trigger
        @collapse="collapsed = true"
        @expand="collapsed = false"
      >
        <n-menu
          v-model:value="activeKey"
          v-model:expanded-keys="expandedMenuKeys"
          class="main-menu"
          :style="{ marginBottom: `${footerMenuOptions.length * 50}px` }"
          :collapsed="collapsed"
          :collapsed-width="64"
          :collapsed-icon-size="22"
          :options="menuOptions"
        />

        <n-layout-footer position="absolute">
          <n-menu
            v-model:value="activeKey"
            class="footer-menu"
            :collapsed="collapsed"
            :collapsed-width="64"
            :collapsed-icon-size="22"
            :options="footerMenuOptions"
            default-expand-all
          />
        </n-layout-footer>
      </n-layout-sider>

      <n-layout :class="['main-container', route.name, { mobile: isMobile }]">
        <div v-if="isMobile && !hideNavigation" class="mobile-header">
          <n-button quaternary class="mobile-menu-trigger" @click="mobileMenuVisible = true">
            <template #icon>
              <n-icon size="36">
                <MenuOutline />
              </n-icon>
            </template>
          </n-button>
          <div class="mobile-header-title">biliLive-tools</div>
        </div>
        <router-view v-slot="{ Component }">
          <keep-alive
            :include="[
              'Home',
              'Dashboard',
              'Upload',
              'DanmakuFactory',
              'Convert2Mp4',
              'VideoMerge',
              'FlvRepair',
              'BiliDownload',
              'VideoSubscribe',
              'recorder',
              'videoCut',
              'Queue',
              'User',
              'About',
              'FileSync',
              'FileBrowser',
            ]"
          >
            <component :is="Component" />
          </keep-alive>
        </router-view>
      </n-layout>
    </n-layout>
  </n-space>
  <n-drawer v-model:show="mobileMenuVisible" placement="left" :width="280">
    <n-drawer-content
      body-content-style="padding: 0; display: flex; flex-direction: column;"
      class="mobile-drawer-content"
    >
      <n-menu
        v-model:value="activeKey"
        v-model:expanded-keys="expandedMenuKeys"
        class="mobile-main-menu"
        :options="menuOptions"
      />
      <n-menu
        v-model:value="activeKey"
        class="mobile-footer-menu"
        :options="footerMenuOptions"
        default-expand-all
      />
    </n-drawer-content>
  </n-drawer>
  <AppSettingDialog v-model="settingVisible" ref="settingDialogRef"></AppSettingDialog>
  <ChangelogModal v-model:visible="changelogVisible"></ChangelogModal>
  <logModal v-model:visible="logVisible"></logModal>
</template>

<script setup lang="ts">
defineOptions({
  name: "Main",
});
import { useStorage } from "@vueuse/core";
import { useBreakpoints } from "@renderer/hooks/useBreakpoints";
import { NIcon } from "naive-ui";
import { RouterLink, useRoute, useRouter } from "vue-router";
import {
  BuildOutline as BuildIcon,
  FolderOpenOutline as FolderIcon,
  HomeOutline as HomeIcon,
  InformationCircleOutline as InfoIcon,
  GitPullRequestOutline as QueueIcon,
  SettingsOutline as SettingIcon,
  LogOutOutline,
  MenuOutline,
} from "@vicons/ionicons5";
import { DashboardOutlined as DashboardIcon, LiveTvRound } from "@vicons/material";
import { VideoClip20Regular } from "@vicons/fluent";

import defaultUserAvatar from "../../assets/images/moehime.jpg";
import AppSettingDialog from "../../pages/setting/index.vue";
import ChangelogModal from "../../components/ChangelogModal.vue";
import logModal from "../../components/logModal.vue";
import { useUserInfoStore, useQueueStore, useAppConfig } from "../../stores";
import { commonApi } from "@renderer/apis";
import logSvg from "./logSvg.vue";
import eventBus from "@renderer/utils/eventBus";

import type { MenuOption } from "naive-ui";

const quenuStore = useQueueStore();
const appConfig = useAppConfig();

const { userInfo } = storeToRefs(useUserInfoStore());

const route = useRoute();
const hideNavigation = computed(
  () =>
    route.name === "MonitorRoom" || route.name === "VideoPlayer" || route.name === "DanmakuPreview",
);
const activeKey = ref("Home");
activeKey.value = route.name as string;
const collapsed = useStorage("collapsed", false);
const expandedMenuKeys = useStorage<Array<string | number>>("menu-expanded-keys", [
  "videoProcessing",
  "tools",
]);
const mobileMenuVisible = ref(false);
const { isMobile } = useBreakpoints();

appConfig.getAppConfig();
quenuStore.init();

watch(
  () => route.fullPath,
  () => {
    activeKey.value = route.name as string;
    mobileMenuVisible.value = false;
  },
  { immediate: true },
);

watch(isMobile, (value) => {
  if (!value) {
    mobileMenuVisible.value = false;
  }
});

function renderIcon(icon: Component) {
  return () => h(NIcon, null, { default: () => h(icon) });
}
const isWeb = computed(() => window?.isWeb);

function renderQueueIcon(icon: Component) {
  return () =>
    h(
      "div",
      {
        style: { position: "relative" },
      },
      [
        h(
          "span",
          {
            style: {
              color: "red",
              position: "absolute",
              right: "-4px",
              top: "-4px",
              fontSize: "12px",
            },
          },
          quenuStore.runningTaskNum || "",
        ),
        h(NIcon, null, { default: () => h(icon) }),
      ],
    );
}

function renderImg(src: string) {
  return () =>
    h("img", {
      src,
      style: { height: "25px", width: "25px", "border-radius": "50%" },
      referrerpolicy: "no-referrer",
    });
}

const router = useRouter();
const footerMenuOptions = computed<MenuOption[]>(() => {
  const menus: {
    label: () => VNode;
    key: string;
    icon?: () => VNode;
  }[] = [];
  if (isWeb.value) {
    menus.push({
      label: () =>
        h(
          "a",
          {
            onClick: () => {
              window.localStorage.removeItem("api");
              window.localStorage.setItem("key", "");
              router.push({ name: "Login" });
            },
            // style: {
            //   marginLeft: "25px",
            // },
          },
          { default: () => "登出" },
        ),
      key: "logout",
      icon: renderIcon(LogOutOutline),
    });
    menus.push({
      label: () =>
        h(
          "a",
          {
            onClick: () => {
              logVisible.value = true;
            },
            // style: {
            //   marginLeft: "25px",
            // },
          },
          { default: () => "日志" },
        ),
      key: "log",
      icon: renderIcon(logSvg),
    });
  }
  menus.push(
    ...[
      {
        label: () =>
          h(
            RouterLink,
            {
              to: {
                name: "About",
              },
            },
            { default: () => "关于" },
          ),
        key: "About",
        icon: renderIcon(InfoIcon),
      },
      {
        label: () =>
          h(
            "a",
            {
              onClick: () => {
                openSetting();
              },
            },
            { default: () => "设置" },
          ),
        key: "setting",
        icon: renderIcon(SettingIcon),
      },
    ],
  );
  return menus;
});

const menuOptions = computed<MenuOption[]>(() => {
  const toolsSubMenus = [
    {
      key: "Upload",
      label: () =>
        h(
          RouterLink,
          {
            to: {
              name: "Upload",
            },
          },
          { default: () => "B站上传" },
        ),
    },
    {
      key: "Chapters",
      label: () => h(RouterLink, { to: { name: "Chapters" } }, { default: () => "B站章节" }),
    },
    {
      key: "DanmakuFactory",
      label: () =>
        h(
          RouterLink,
          {
            to: {
              name: "DanmakuFactory",
            },
          },
          { default: () => "弹幕转换" },
        ),
    },
    {
      key: "BiliDownload",
      label: () =>
        h(
          RouterLink,
          {
            to: {
              name: "BiliDownload",
            },
          },
          { default: () => "录播下载" },
        ),
    },
    {
      key: "VideoSubscribe",
      label: () =>
        h(
          RouterLink,
          {
            to: {
              name: "VideoSubscribe",
            },
          },
          { default: () => "录播订阅" },
        ),
    },
    {
      key: "FileSync",
      label: () =>
        h(
          RouterLink,
          {
            to: {
              name: "FileSync",
            },
          },
          { default: () => "文件同步" },
        ),
    },
  ];

  const videoProcessingSubMenus = [
    {
      key: "videoCut",
      label: () => {
        if (!isWeb.value && appConfig.appConfig.cutPageInNewWindow) {
          return h(
            "a",
            {
              onClick: async () => {
                await window.api.common.createSubWindow({
                  routeName: "videoCut",
                  hideAside: true,
                  maximized: true,
                  hideMenuBar: appConfig.appConfig.menuBarVisible ? false : true,
                });
              },
            },
            { default: () => "切片" },
          );
        } else {
          return h(
            RouterLink,
            {
              to: {
                name: "videoCut",
              },
            },
            { default: () => "切片" },
          );
        }
      },
    },
    {
      key: "Convert2Mp4",
      label: () =>
        h(
          RouterLink,
          {
            to: {
              name: "Convert2Mp4",
            },
          },
          { default: () => "转码" },
        ),
    },
    {
      key: "VideoMerge",
      label: () =>
        h(
          RouterLink,
          {
            to: {
              name: "VideoMerge",
            },
          },
          { default: () => "视频合并" },
        ),
    },
    {
      key: "FlvRepair",
      label: () =>
        h(
          RouterLink,
          {
            to: {
              name: "FlvRepair",
            },
          },
          { default: () => "FLV修复" },
        ),
    },
  ];
  const menus = [
    {
      label: () =>
        h(
          RouterLink,
          {
            to: {
              name: "Home",
            },
          },
          { default: () => "压制" },
        ),
      key: "Home",
      icon: renderIcon(HomeIcon),
    },
    {
      key: "recorder",
      label: () =>
        h(
          RouterLink,
          {
            to: {
              name: "recorder",
            },
          },
          { default: () => "直播录制" },
        ),
      icon: renderIcon(LiveTvRound),
    },
    {
      label: () =>
        h(
          RouterLink,
          {
            to: {
              name: "Dashboard",
            },
          },
          { default: () => "看板" },
        ),
      key: "Dashboard",
      icon: renderIcon(DashboardIcon),
    },
    {
      label: () => h("span", "视频处理"),
      key: "videoProcessing",
      icon: renderIcon(VideoClip20Regular),
      children: videoProcessingSubMenus,
    },
    {
      label: () => h("span", "工具"),
      key: "tools",
      icon: renderIcon(BuildIcon),
      children: toolsSubMenus,
    },
    {
      label: () =>
        h(
          RouterLink,
          {
            to: {
              name: "Queue",
            },
          },
          { default: () => "任务队列" },
        ),
      key: "Queue",
      icon: renderQueueIcon(QueueIcon),
    },
  ];
  if (isWeb.value) {
    menus.push({
      label: () =>
        h(
          RouterLink,
          {
            to: {
              name: "FileBrowser",
            },
          },
          { default: () => "文件浏览器" },
        ),
      key: "FileBrowser",
      icon: renderIcon(FolderIcon),
    });
  }
  menus.push({
    label: () =>
      h(
        RouterLink,
        {
          to: {
            name: "User",
          },
        },
        { default: () => "用户" },
      ),
    key: "User",
    icon: renderImg(userInfo.value?.profile?.face || defaultUserAvatar),
  });

  return menus;
});

const settingVisible = ref(false);

onMounted(() => {
  eventBus.on("open-setting-dialog", ({ extra }) => {
    openSetting("webhook", extra);
  });
});

const settingDialogRef = ref<InstanceType<typeof AppSettingDialog> | null>(null);
const openSetting = async (
  tab?: string,
  extra?: {
    roomId?: string;
  },
) => {
  settingVisible.value = true;
  if (tab) {
    setTimeout(() => {
      settingDialogRef.value?.set(tab, extra);
    }, 500);
  }
};

const logVisible = ref(false);
window?.api?.openSetting(() => {
  openSetting();
});
window?.api?.openLog(() => {
  logVisible.value = true;
});
window?.api?.openChangelog(() => {
  changelogVisible.value = true;
});

const notification = useNotification();

// const { notification } = createDiscreteApi(["message", "dialog", "notification", "loadingBar"]);

window.addEventListener("unhandledrejection", (error) => {
  notification.error({
    title: String(error.reason).replace("Error: ", ""),
    duration: 3000,
  });
});

// 更新日志处理
const changelogVisible = ref(false);
const initChanglog = async () => {
  const data = JSON.parse(localStorage.getItem("changelog") || "{}");
  const version = await commonApi.version();
  if (!data[version]) {
    changelogVisible.value = true;
  }
};
initChanglog();
</script>

<style lang="less">
@import "../../assets/css/styles.less";

.layout {
  inset: 0;
}

.main-container {
  margin: 15px;
  margin-right: 0px;

  & > .n-layout-scroll-container {
    padding-right: 10px;
    overflow-x: auto;
  }
  &.videoCut,
  &.LiveVideoPlayer {
    margin: 0px;
    margin-left: 15px;
    margin-right: 10px;
    & > .n-layout-scroll-container {
      padding-right: 0px;
    }
  }

  &.MonitorRoom {
    margin: 0;

    & > .n-layout-scroll-container {
      padding-right: 0;
      overflow: hidden;
    }
  }

  &.VideoPlayer,
  &.DanmakuPreview {
    margin: 0;

    & > .n-layout-scroll-container {
      padding: 0;
      overflow: hidden;
    }
  }
}

.mobile-header {
  position: sticky;
  top: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--bg-primary);
  border-bottom: 1px solid var(--border-secondary);
  margin-bottom: 10px;
  padding: 10px 0;
}

.mobile-menu-trigger {
  flex: none;
}

.mobile-header-title {
  font-size: 18px;
  font-weight: bold;
  color: var(--text-primary);
}

.main-menu {
  margin-bottom: 100px;
}

.footer-menu {
  position: relative;
  z-index: 10;
  background: var(--bg-primary);
}

.mobile-main-menu {
  flex: 1 0 auto;
}

.mobile-footer-menu {
  flex-shrink: 0;
  border-top: 1px solid var(--border-secondary);
}

.mobile-drawer-content {
  > .n-drawer-body {
    min-height: 0;
  }
}

&.mobile {
  margin: 0;

  & > .n-layout-scroll-container {
    padding: 0 10px 10px 10px;
  }
}
</style>
