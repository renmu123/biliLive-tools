/** 秒数 → SRT 时间字符串 HH:MM:SS,mmm */
export function formatSrtTime(seconds: number): string {
  const totalMs = Math.round(seconds * 1000);
  const hours = Math.floor(totalMs / 3600000);
  const minutes = Math.floor(totalMs / 60000) % 60;
  const secs = Math.floor(totalMs / 1000) % 60;
  const time = [hours, minutes, secs].map((n) => String(n).padStart(2, "0")).join(":");
  return `${time},${String(totalMs % 1000).padStart(3, "0")}`;
}
