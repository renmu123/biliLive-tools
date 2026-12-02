/**
 * 取流 URL 的 SSRF 校验与 CDN URL 构造（供 stream.ts / bilibili_api.ts 共用，避免循环依赖）。
 * 覆盖 B站取流 CDN URL；m3u8 proxy 分支(默认环回 127.0.0.1:port/bili/stream)不在覆盖内，
 * 为仓库既有模式，作为已知局限记录。
 * 已知局限：只校验 host 字面量，不做 DNS 解析。
 */

/**
 * SSRF 校验：仅允许 http/https，host 不得为环回/私有/保留地址。
 */
export function assertStreamUrlSafe(url: string): void {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch (e) {
    throw new Error(`取流 URL 无法解析: ${(e as Error).message}`);
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("取流 URL 协议必须为 http/https");
  }
  const host = parsed.hostname;
  if (isBlockedHost(host)) {
    throw new Error("取流 URL host 为环回/私有/保留地址，已拒绝");
  }
}

/**
 * 判断 host 是否为环回/私有/保留地址(IP 字面量或 localhost 族名)。无法解析的畸形 IP 保守拒绝。
 * 导出供单测直接覆盖 IP 变体形态(经 URL 构造器归一化后部分变体不会再以原样到达这里)。
 */
export function isBlockedHost(host: string): boolean {
  const h = host.toLowerCase();
  if (h === "localhost" || h === "local" || h.endsWith(".local")) {
    return true;
  }
  // IPv6 字面量：环回/未指定/链路本地/ULA。URL 构造器对 IPv6 的 hostname 带方括号([::1])
  const v6 = h.startsWith("[") && h.endsWith("]") ? h.slice(1, -1) : h;
  if (
    v6 === "::1" ||
    v6 === "::" ||
    v6.startsWith("fe80:") ||
    v6.startsWith("fc") ||
    v6.startsWith("fd")
  ) {
    return true;
  }
  // IPv4-mapped IPv6 字面量：URL 构造器会把 [::ffff:127.0.0.1] 归一化为十六进制组形式
  // [::ffff:7f00:1]，逐段提取不可靠；正常 CDN 不会以映射字面量对外服务，整体保守拒绝
  if (v6.startsWith("::ffff:")) {
    return true;
  }
  // 非 dot-decimal 的 IPv4 变体(如 0x7f.0.0.1 / 0177.0.0.1 等十六进制/八进制形态)：
  // 保守拒绝，避免被下游解析器按变体字面量还原成环回/私有地址
  const parts = h.split(".");
  if (
    !h.includes(":") &&
    parts.length === 4 &&
    parts.every((p) => /^\d+$/.test(p) || /^0x[0-9a-f]+$/.test(p)) &&
    parts.some((p) => /^0x/i.test(p) || /^0\d/.test(p))
  ) {
    return true;
  }
  // IPv4 点分十进制
  if (!h.includes(":") && /^\d{1,3}(\.\d{1,3}){3}$/.test(h)) {
    const parts = h.split(".").map((n) => Number(n));
    if (parts.some((n) => Number.isNaN(n) || n > 255)) {
      return true;
    }
    const [a, b] = parts;
    return (
      a === 0 || // 保留
      a === 127 || // 环回
      a === 10 || // 私有
      (a === 172 && b >= 16 && b <= 31) || // 私有
      (a === 192 && b === 168) || // 私有
      (a === 169 && b === 254) // 链路本地
    );
  }
  return false;
}

/**
 * 构造 CDN 取流 URL 并做 SSRF 校验。
 * B站取流响应的 host 为 "scheme://host" 形式(不含路径)、customHost 亦为裸域名，
 * 用 URL 构造器归一化(base_url+extra 为路径与查询部分)，结果与历史拼接一致。
 */
export function buildCdnStreamUrl(host: string, base_url: string, extra: string): string {
  const url = new URL(base_url + extra, host).toString();
  assertStreamUrlSafe(url);
  return url;
}
