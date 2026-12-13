import path from "node:path";
import EventEmitter from "node:events";
import { spawn, ChildProcess } from "node:child_process";

import { DEFAULT_USER_AGENT } from "./index.js";
import { StreamManager, getMesioPath } from "../index.js";
import { IDownloader, MesioRecorderOptions, Segment } from "./IDownloader.js";

/**
 * mesio 卡流判定时长（需 mesio >= 0.9.0）。
 * manager.ts 的短录制阈值为 12 秒，且 mesioDownloader.stop() 内还有 2 秒固定等待
 * 才会发出 RecordStop；这里取 8 秒，8s 卡流 + 2s 收尾约 10s，才能落在阈值内。
 */
const MESIO_STALL_TIMEOUT = "8s";

/**
 * 启动阶段超时（单位：秒）。stall watchdog 只在拿到流之后生效，
 * 连接建立或首次拉取 playlist 挂起时仍按 mesio 默认的 30s/15s 等待，
 * 会直接越过 12 秒短录制阈值，因此一并压到 8 秒。
 */
const MESIO_STARTUP_TIMEOUT = "8";

class MesioCommand extends EventEmitter {
  private _input: string = "";
  private _output: string = "";
  private _inputOptions: string[] = [];
  private process: ChildProcess | null = null;

  constructor() {
    super();
  }

  input(source: string): MesioCommand {
    this._input = source;
    return this;
  }

  output(target: string): MesioCommand {
    this._output = target;
    return this;
  }

  inputOptions(options: string[]): MesioCommand;
  inputOptions(...options: string[]): MesioCommand;
  inputOptions(...options: any[]): MesioCommand {
    const opts = Array.isArray(options[0]) ? options[0] : options;
    this._inputOptions.push(...opts);
    return this;
  }

  _getArguments(): string[] {
    const args: string[] = [];

    // Add input options first
    args.push(...this._inputOptions);

    // Add output target
    // 使用 `--flag=value` 形式，值以 `-` 开头时 clap 不会将其解析为选项
    if (this._output) {
      const { dir, name } = path.parse(this._output);
      args.push(`--output-dir=${dir}`);
      args.push(`--name=${name}`);
    }
    // args.push("-v");

    // Add input source
    if (this._input) {
      args.push(this._input);
    }
    return args;
  }

  run(): void {
    const args = this._getArguments();
    const mesioExecutable = getMesioPath();

    this.process = spawn(mesioExecutable, args, {
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });

    if (this.process.stdout) {
      this.process.stdout.on("data", (data) => {
        const output = data.toString();
        // console.log(output);
        this.emit("stderr", output);
      });
    }

    if (this.process.stderr) {
      this.process.stderr.on("data", (data) => {
        const output = data.toString();
        // console.error(output);
        this.emit("stderr", output);
      });
    }

    this.process.on("error", (error) => {
      this.emit("error", error);
    });
    [];
    this.process.on("close", (code) => {
      if (code === 0) {
        this.emit("end");
      } else {
        this.emit("error", new Error(`mesio process exited with code ${code}`));
      }
    });
  }

  kill(): void {
    if (this.process) {
      this.process.stdin?.write("q");
    }
  }
  cut(): void {
    if (this.process) {
      this.process.stdin?.write("s\n");
    }
  }
}

// Factory function similar to createFFMPEGBuilder
export const createMesioBuilder = (): MesioCommand => {
  return new MesioCommand();
};

export class mesioDownloader extends EventEmitter implements IDownloader {
  public type = "mesio" as const;
  private command: MesioCommand;
  private streamManager: StreamManager;
  readonly hasSegment: boolean;
  readonly getSavePath: (data: { startTime: number; title?: string }) => string;
  readonly segment: Segment;
  readonly inputOptions: string[] = [];
  readonly disableDanma: boolean = false;
  readonly url: string;
  readonly debugLevel: "none" | "basic" | "verbose" = "none";
  readonly proxy?: string;
  readonly headers:
    | {
        [key: string]: string | undefined;
      }
    | undefined;

  constructor(
    opts: MesioRecorderOptions,
    private onEnd: (...args: unknown[]) => void,
    private onUpdateLiveInfo: () => Promise<{ title?: string; cover?: string }>,
  ) {
    super();
    // 存在自动分段，永远为true
    const hasSegment = true;
    this.hasSegment = hasSegment;
    this.disableDanma = opts.disableDanma ?? false;
    this.debugLevel = opts.debugLevel ?? "none";
    this.proxy = opts.proxy;

    let videoFormat: "flv" | "ts" | "m4s" = "flv";
    if (opts.url.includes(".m3u8")) {
      videoFormat = "ts";
    }
    if (opts.formatName === "fmp4") {
      videoFormat = "m4s";
    } else if (opts.formatName === "ts") {
      videoFormat = "ts";
    } else if (opts.formatName === "flv") {
      videoFormat = "flv";
    }

    this.streamManager = new StreamManager(
      opts.getSavePath,
      hasSegment,
      this.disableDanma,
      "mesio",
      videoFormat,
      {
        onUpdateLiveInfo: this.onUpdateLiveInfo,
      },
    );
    this.getSavePath = opts.getSavePath;
    this.inputOptions = [];
    this.url = opts.url;
    this.segment = opts.segment;
    this.headers = {
      "User-Agent": DEFAULT_USER_AGENT,
      ...(opts.headers || {}),
    };

    this.command = this.createCommand();

    this.streamManager.on("videoFileCreated", ({ filename, cover, rawFilename, title }) => {
      this.emit("videoFileCreated", { filename, cover, rawFilename, title });
    });
    this.streamManager.on("videoFileCompleted", (data) => {
      this.emit("videoFileCompleted", data);
    });
    this.streamManager.on("DebugLog", (data) => {
      this.emit("DebugLog", data);
    });
  }

  createCommand() {
    const inputOptions = [
      ...this.inputOptions,
      "--fix",
      "--disable-log-file",
      // mesio 默认 60s(HLS)/90s(FLV) 才判定卡流，远大于 12s 的短录制阈值；
      // 压到 8s 后加上 stop() 的 2s 收尾，才能在阈值内完成 RecordStop 并触发短录制计数
      "--flv-stall-timeout",
      MESIO_STALL_TIMEOUT,
      "--hls-max-stall",
      MESIO_STALL_TIMEOUT,
      // 启动阶段（连接、首次拉取 playlist）stall watchdog 尚未生效，
      // 默认 30s/15s 会直接越过阈值，压到 8 秒让启动失败也能计入短录制
      "--connect-timeout",
      MESIO_STARTUP_TIMEOUT,
      "--hls-playlist-fetch-timeout",
      MESIO_STARTUP_TIMEOUT,
    ];
    if (this.proxy) {
      try {
        const { protocol, username, password, origin, search, pathname } = new URL(this.proxy);
        if (protocol.startsWith("https")) {
          inputOptions.push("--proxy-type", "https");
        } else if (protocol.startsWith("socks5")) {
          inputOptions.push("--proxy-type", "socks5");
        }
        if (username && password) {
          inputOptions.push("--proxy-user", `${username}`);
          inputOptions.push("--proxy-pass", `${password}`);
        }
        inputOptions.push("--proxy", origin + pathname + search);
      } catch (err) {
        this.emit("DebugLog", { type: "error", text: `Invalid proxy URL: ${this.proxy}` });
      }
    } else {
      inputOptions.push("--no-proxy");
    }
    if (this.debugLevel === "verbose") {
      inputOptions.push("-v");
    }

    if (this.headers) {
      Object.entries(this.headers).forEach(([key, value]) => {
        if (!value) return;
        inputOptions.push("-H", `${key}: ${value}`);
      });
    }
    if (this.segment) {
      if (typeof this.segment === "number") {
        inputOptions.push("-d", `${this.segment * 60}s`);
      } else if (typeof this.segment === "string") {
        inputOptions.push("-m", this.segment);
      }
    }

    const command = createMesioBuilder()
      .input(this.url)
      .inputOptions(inputOptions)
      .output(this.streamManager.videoFilePath)
      .on("error", this.onEnd)
      .on("end", () => this.onEnd("finished"))
      .on("stderr", async (stderrLine) => {
        this.emit("DebugLog", { type: "ffmpeg", text: stderrLine });
        await this.streamManager.handleVideoStarted(stderrLine);
      });

    return command;
  }

  public run() {
    this.command.run();
  }

  public getArguments() {
    return this.command._getArguments();
  }

  public async stop() {
    try {
      this.command.kill();
      await new Promise((resolve) => setTimeout(resolve, 2000));
      await this.streamManager.handleVideoCompleted();
    } catch (err) {
      this.emit("DebugLog", { type: "error", text: String(err) });
    }
  }

  public getExtraDataController() {
    return this.streamManager?.getExtraDataController();
  }

  public get videoFilePath() {
    return this.streamManager.videoFilePath;
  }

  public cut(): void {
    if (this.command) {
      this.command.cut();
    }
  }
}
