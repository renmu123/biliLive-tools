import { once } from "node:events";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import axios from "axios";
import fs from "fs-extra";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AliyunASR } from "../src/ai/asr/aliyun.js";
import { OpenAIWhisperASR } from "../src/ai/asr/openai.js";
import { Alist } from "../src/sync/alist.js";
import { LocalCopy } from "../src/sync/localCopy.js";

import type { AddressInfo } from "node:net";
import type { ReadStream, WriteStream } from "node:fs";

describe("文件传输结束后释放句柄", () => {
  let directory: string;
  let input: string;
  let targetPath: string;
  const streams: (ReadStream | WriteStream)[] = [];

  beforeEach(async () => {
    directory = await fs.mkdtemp(join(tmpdir(), "bililive-transfer-"));
    input = join(directory, "input.mp4");
    targetPath = join(directory, "output");
    await fs.writeFile(input, Buffer.alloc(3 * 1024 * 1024));
    const { createReadStream, createWriteStream } = fs;
    vi.spyOn(fs, "createReadStream").mockImplementation((...args) => {
      const stream = createReadStream(...args);
      streams.push(stream);
      return stream;
    });
    vi.spyOn(fs, "createWriteStream").mockImplementation((...args) => {
      const stream = createWriteStream(...args);
      streams.push(stream);
      return stream;
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    for (const stream of streams.splice(0)) stream.destroy();
    await fs.remove(directory);
  });

  it("正常复制大文件后应关闭读写流并保留完整内容", async () => {
    const copy = new LocalCopy({ targetPath });
    await copy.copyFile(input);
    expect(streams.map((stream) => stream.closed)).toEqual([true, true]);
    const output = await fs.readFile(join(targetPath, "input.mp4"));
    expect(output.equals(await fs.readFile(input))).toBe(true);
  });

  it("复制大文件时取消应停止写入并关闭两个文件", async () => {
    const copy = new LocalCopy({ targetPath });
    copy.once("progress", () => copy.cancelCopy());
    const success = vi.fn();
    copy.on("success", success);
    await expect(copy.copyFile(input)).rejects.toMatchObject({ name: "AbortError" });
    expect(success).not.toHaveBeenCalled();
    expect(copy.isBusy()).toBe(false);
    expect(streams.map((stream) => stream.closed)).toEqual([true, true]);
    const target = await fs.stat(join(targetPath, "input.mp4"));
    expect(target.size).toBeLessThan((await fs.stat(input)).size);
  });

  it("目标文件无法打开时应关闭复制源", async () => {
    const copy = new LocalCopy({ targetPath });
    await fs.ensureDir(join(targetPath, "input.mp4"));
    await expect(copy.copyFile(input, "", { overwrite: true })).rejects.toThrow();
    expect(streams.map((stream) => stream.closed)).toEqual([true, true]);
  });

  it.each(["取消", "拒绝", "成功"])("AList 限速上传%s后应关闭源文件", async (result) => {
    const server = http.createServer((req, res) => {
      if (result === "拒绝") {
        res.writeHead(403).end();
      } else {
        req.resume();
        req.on("end", () => res.end(JSON.stringify({ code: 200 })));
      }
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const alist = new Alist({
        server: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
        limitRate: result === "成功" ? 32768 : 1024,
        retry: 0,
      });
      vi.spyOn(alist, "isLoggedIn").mockReturnValue(true);
      vi.spyOn(alist, "checkPathExists").mockResolvedValue(true);
      if (result === "取消") alist.once("progress", () => alist.cancelUpload());
      const upload = alist.uploadFile(input);
      if (result === "成功") await upload;
      else if (result === "取消")
        await expect(upload).rejects.toMatchObject({ name: "AbortError" });
      else await expect(upload).rejects.toThrow("403");
      expect(streams.map((stream) => stream.closed)).toEqual([true]);
    } finally {
      server.close();
      server.closeAllConnections();
    }
  });

  it.each(["OpenAI", "阿里云"])("%s 语音识别上传请求提前失败时应关闭音频文件", async (provider) => {
    const request = vi.spyOn(axios.Axios.prototype, "request");
    if (provider === "阿里云") {
      request.mockResolvedValueOnce({
        status: 200,
        data: { data: { upload_host: "https://example.invalid", upload_dir: "test" } },
      });
    }
    request.mockRejectedValueOnce(new Error("上传中断"));
    const options = { apiKey: "test" };
    const asr = provider === "OpenAI" ? new OpenAIWhisperASR(options) : new AliyunASR(options);
    await expect(asr.recognizeLocalFile(input)).rejects.toThrow("上传中断");
    expect(streams.map((stream) => stream.closed)).toEqual([true]);
  });
});
