import { beforeEach, describe, expect, it, vi } from "vitest";
import { ref } from "vue";
import { useVideoPlayer } from "../src/renderer/src/pages/Tools/pages/VideoCut/composables/useVideoPlayer";

const commonApi = vi.hoisted(() => ({
  applyVideoId: vi.fn(async (path: string) => ({ videoId: path, type: "" })),
  getVideo: vi.fn((id: string) => `/video/${id}`),
}));
vi.mock("@renderer/apis", () => ({ commonApi }));

describe("关闭切片视频", () => {
  beforeEach(() => vi.clearAllMocks());

  it.each([true, false])("关闭时不加载空地址，允许再次打开同一视频，网页版=%s", async (web) => {
    const player = useVideoPlayer(ref(web));
    const switchUrl = vi.fn();
    player.videoRef.value = { switchUrl };
    const key = player.playerKey.value;
    const url = web ? "/video/a.mp4" : "a.mp4";
    expect(await player.loadVideo("a.mp4")).toBe(url);
    vi.clearAllMocks();

    player.closeVideo();
    expect(player.playerKey.value).not.toBe(key);
    expect(commonApi.applyVideoId).not.toHaveBeenCalled();
    expect(switchUrl).not.toHaveBeenCalled();

    const next = vi.fn();
    player.videoRef.value = { switchUrl: next };
    expect(await player.loadVideo("a.mp4")).toBe(url);
    expect(next).toHaveBeenCalledExactlyOnceWith(url, "");
  });

  it("关闭前申请的播放地址迟到时，不会切换新播放器的播放源", async () => {
    const player = useVideoPlayer(ref(true));
    const pending = player.loadVideo("old.mp4");
    player.closeVideo();
    const switchUrl = vi.fn();
    player.videoRef.value = { switchUrl };
    expect(await pending).toBeNull();
    expect(switchUrl).not.toHaveBeenCalled();
  });

  it("切换播放源期间关闭，加载完成后不再回填路径", async () => {
    const player = useVideoPlayer(ref(false));
    player.videoRef.value = { switchUrl: vi.fn() };
    const pending = player.loadVideo("old.flv");
    player.closeVideo();
    expect(await pending).toBeNull();
  });
});
