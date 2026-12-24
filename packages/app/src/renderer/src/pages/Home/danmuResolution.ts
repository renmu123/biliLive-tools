import type { DanmuConfig } from "@biliLive-tools/types";

export function shouldWarnDanmuResolution(
  config: Pick<DanmuConfig, "resolution" | "resolutionResponsive">,
  width?: number,
  height?: number,
) {
  if (config.resolutionResponsive || !width || !height) return false;

  const [presetWidth, presetHeight] = config.resolution;
  return width !== presetWidth || height !== presetHeight;
}
