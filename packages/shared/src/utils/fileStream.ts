import type { ReadStream, WriteStream } from "node:fs";

// destroy() 不会等待系统释放句柄。保留传输本身的错误，等待 close 后再返回。
export function closeFileStream(stream: ReadStream | WriteStream): Promise<void> {
  return new Promise((resolve) => stream.close(() => resolve()));
}
