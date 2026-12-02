/**
 * OSStatus —— BiliDRM 协议状态码枚举（与官方 SDK 的 OSStatus 全表一致）。
 *
 * 部分 Codes 在常规流程中不会触发，为枚举完整性照列。
 */

export const OSStatus = {
  /** 成功。 */
  NoErr: 0,
  /** SPC/CKC 版本字段不等于 1。 */
  ServerPlaybackContextVersionErr: -42580,
  /** 结构解析错误：长度断言失败（如 `36 + payloadLen === ckcLen`）。 */
  ServerParserErr: -42581,
  /** 协议保留错误码。 */
  ServerCKCSPCErr: -42582,
  /** 解密后的 TLLV 流中没有必需的 magic tag（含密钥不匹配的间接表现）。 */
  ServerMissingRequiredTag: -42583,
  /** 协议保留错误码。 */
  ServerCKNotFound: -42584,
  /** 通用参数/断言失败：空指针、越界/零长读取、TLLV lenB==0 等。 */
  ServerParamErr: -42585,
  /** 内存分配失败（本 TS 实现不会出现，仅为枚举完整性保留）。 */
  ServerMemErr: -42586,
  /** 协议保留错误码。 */
  ServerFileNotFoundErr: -42587,
  /** 证书/加密阶段失败：PEM 解析失败、RSA 包裹输出长度不符合预期等。 */
  ServerOpenSSLErr: -42588,
  /** 协议保留错误码。 */
  ServerIntegrityErr: -42589,
  /** 协议保留错误码。 */
  ServerVersionErr: -42590,
  /** magic tag 在 TLLV 流中出现第二次。 */
  ServerDupTagErr: -42591,
} as const;

/** OSStatus 的取值类型（字面量数值联合）。 */
export type OSStatusCode = (typeof OSStatus)[keyof typeof OSStatus];

/** 返回状态码的可读名称；未知数值返回 `Unknown(n)`。 */
export function osStatusName(status: number): string {
  switch (status) {
    case OSStatus.NoErr:
      return "NoErr";
    case OSStatus.ServerPlaybackContextVersionErr:
      return "ServerPlaybackContextVersionErr";
    case OSStatus.ServerParserErr:
      return "ServerParserErr";
    case OSStatus.ServerCKCSPCErr:
      return "ServerCKCSPCErr";
    case OSStatus.ServerMissingRequiredTag:
      return "ServerMissingRequiredTag";
    case OSStatus.ServerCKNotFound:
      return "ServerCKNotFound";
    case OSStatus.ServerParamErr:
      return "ServerParamErr";
    case OSStatus.ServerMemErr:
      return "ServerMemErr";
    case OSStatus.ServerFileNotFoundErr:
      return "ServerFileNotFoundErr";
    case OSStatus.ServerOpenSSLErr:
      return "ServerOpenSSLErr";
    case OSStatus.ServerIntegrityErr:
      return "ServerIntegrityErr";
    case OSStatus.ServerVersionErr:
      return "ServerVersionErr";
    case OSStatus.ServerDupTagErr:
      return "ServerDupTagErr";
    default:
      return `Unknown(${status})`;
  }
}
