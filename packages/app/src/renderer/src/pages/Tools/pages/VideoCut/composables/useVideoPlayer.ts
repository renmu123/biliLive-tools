import { ref, type Ref } from "vue";
import { commonApi } from "@renderer/apis";
import type Artplayer from "artplayer";

export function useVideoPlayer(isWeb: Ref<boolean>) {
  const playerKey = ref(0);
  const videoInstance = ref<Artplayer | null>(null);
  const videoRef = ref<any>(null);

  const closeVideo = () => {
    // 卸载旧播放器以释放视频和流，不用空路径切换播放源。
    playerKey.value++;
    videoInstance.value = null;
  };

  /**
   * 加载视频文件
   * @param path 视频文件路径
   */
  const loadVideo = async (path: string) => {
    const key = playerKey.value;
    let url = path;
    let type = path.endsWith(".flv") ? "flv" : "";
    if (isWeb.value) {
      const video = await commonApi.applyVideoId(path);
      if (key !== playerKey.value) return null;
      url = commonApi.getVideo(video.videoId);
      type = video.type;
    }
    await videoRef.value?.switchUrl(url, type);
    return key === playerKey.value ? url : null;
  };

  /**
   * 视频状态切换
   */
  const togglePlay = () => {
    if (!videoInstance.value?.url) return;
    videoInstance.value.toggle();
  };

  /**
   * 视频播放器就绪回调
   */
  const handleVideoReady = (instance: Artplayer) => {
    videoInstance.value = instance;
  };

  return {
    playerKey,
    videoInstance,
    videoRef,
    loadVideo,
    closeVideo,
    togglePlay,
    handleVideoReady,
  };
}
