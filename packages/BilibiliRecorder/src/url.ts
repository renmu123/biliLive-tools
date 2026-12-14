import axios from "axios";

// App 分享的内容可能在链接前带有标题，短码之外的分享参数无需转发。
const shortURL = /(?:^|[\s【】（）！：，。])(?:https?:\/\/)?(b23\.tv|bili2233\.cn)\/([a-z0-9_-]+)/i;

export function isShortURL(input: string) {
  return shortURL.test(input);
}

export function getRoomIdFromURL(url: string) {
  return /^\s*https?:\/\/live\.bilibili\.com\/(?:(?:h5|blanc)\/)?(\d+)\/?(?:[?#]|\s*$)/i.exec(
    url,
  )?.[1];
}

export async function resolveShortURL(input: string): Promise<string> {
  const match = input.match(shortURL);
  if (!match) return input;
  const [, host, code] = match;

  // 只读取跳转地址，不跟随短链接访问目标页面。
  const url = `https://${host}/${code}`;
  const { headers } = await axios
    .get(url, {
      timeout: 10000,
      maxRedirects: 0,
      validateStatus: (status) => status >= 300 && status < 400,
    })
    .catch((cause) => {
      throw new Error("解析 B 站短链接失败，请检查链接或网络", { cause });
    });

  const target = headers.location && URL.parse(headers.location, url);
  if (
    !target ||
    !/^https?:$/.test(target.protocol) ||
    !/^(?:(?:www|m|live)\.)?bilibili\.com$/.test(target.hostname)
  ) {
    throw new Error("B 站短链接未指向有效的视频或直播间");
  }
  return target.origin + target.pathname;
}
