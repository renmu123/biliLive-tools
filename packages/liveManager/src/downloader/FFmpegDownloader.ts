import EventEmitter from "node:events";

import { createFFMPEGBuilder, StreamManager, utils } from "../index.js";
import { createFFmpegInvalidStreamChecker, assert } from "../utils.js";
import { IDownloader, FFMPEGRecorderOptions, Segment } from "./IDownloader.js";

import { FormatName, DEFAULT_USER_AGENT } from "./index.js";
import type { VideoFormat } from "../index.js";

/** 等待 FFmpeg 响应优雅退出请求的上限，超时后升级到更强制的停止方式 */
export const FFMPEG_STOP_GRACE_PERIOD_MS = 10_000;
/** SIGTERM 后等待进程退出的上限；FFmpeg 可能卡在收尾阶段，最终必须 SIGKILL */
export const FFMPEG_TERM_GRACE_PERIOD_MS = 3_000;
/** SIGKILL 后仍未观察到 exit 时记录告警的阈值；随后继续等待，不能在确认退出前收尾 */
export const FFMPEG_KILL_WAIT_MS = 5_000;
/** 等待命令进入 start/终态的告警阈值；超时只记录告警并继续等待，避免迟到 spawn 产生无主进程 */
export const FFMPEG_START_WAIT_MS = 15_000;

type FFmpegProcess = ReturnType<typeof createFFMPEGBuilder>["ffmpegProc"];

export class FFmpegDownloader extends EventEmitter implements IDownloader {
  public type = "ffmpeg" as const;
  private command: ReturnType<typeof createFFMPEGBuilder>;
  private streamManager: StreamManager;
  private timeoutChecker: ReturnType<typeof utils.createTimeoutChecker>;
  private stopPromise: Promise<void> | null = null;
  private stopRequested = false;
  private endNotified = false;
  private suppressEndNotifications = false;
  private runRequested = false;
  private commandFinished = false;
  private ffmpegProcess?: FFmpegProcess;
  private commandStartedOrFinished: Promise<void>;
  private resolveCommandStartedOrFinished!: () => void;
  readonly hasSegment: boolean;
  readonly getSavePath: (data: { startTime: number; title?: string }) => string;
  readonly segment: Segment;
  ffmpegOutputOptions: string[] = [];
  readonly inputOptions: string[] = [];
  readonly isHls: boolean;
  readonly disableDanma: boolean = false;
  readonly url: string;
  formatName: FormatName;
  videoFormat: VideoFormat;
  readonly debugLevel: "none" | "basic" | "verbose" = "none";
  readonly proxy?: string;
  readonly headers:
    | {
        [key: string]: string | undefined;
      }
    | undefined;

  constructor(
    opts: FFMPEGRecorderOptions,
    private onEnd: (...args: unknown[]) => void,
    private onUpdateLiveInfo: () => Promise<{ title?: string; cover?: string }>,
  ) {
    super();
    this.commandStartedOrFinished = new Promise((resolve) => {
      this.resolveCommandStartedOrFinished = resolve;
    });
    let hasSegment = false;
    // 只有数字才表示时间分段，只有时间分段才会在ffmpeg走分段逻辑
    if (opts.segment && typeof opts.segment === "number") {
      hasSegment = true;
    }
    this.hasSegment = hasSegment;
    this.debugLevel = opts.debugLevel ?? "none";
    this.formatName = opts.formatName;

    if (this.formatName === "fmp4" || this.formatName === "ts") {
      this.isHls = true;
    } else {
      this.isHls = false;
    }

    let videoFormat = opts.videoFormat ?? "auto";
    if (videoFormat === "auto") {
      if (!this.hasSegment) {
        videoFormat = "m4s";
        if (this.formatName === "ts") {
          videoFormat = "ts";
        }
      } else {
        videoFormat = "ts";
      }
    }
    this.videoFormat = videoFormat;

    this.disableDanma = opts.disableDanma ?? false;
    this.streamManager = new StreamManager(
      opts.getSavePath,
      this.hasSegment,
      this.disableDanma,
      "ffmpeg",
      this.videoFormat,
      {
        onUpdateLiveInfo: this.onUpdateLiveInfo,
      },
    );
    this.timeoutChecker = utils.createTimeoutChecker(
      () => this.notifyEnd("ffmpeg timeout"),
      3 * 10e3,
      false,
    );
    this.getSavePath = opts.getSavePath;
    this.ffmpegOutputOptions = opts.outputOptions;
    this.inputOptions = opts.inputOptions ?? [];
    this.url = opts.url;
    this.segment = opts.segment;
    this.headers = opts.headers;
    this.proxy = opts.proxy;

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
    this.timeoutChecker?.start();
    const invalidCount = this.isHls ? 35 : 18;
    const isInvalidStream = createFFmpegInvalidStreamChecker(invalidCount);
    const inputOptions = [
      ...this.inputOptions,
      "-user_agent",
      this.headers?.["User-Agent"] ?? DEFAULT_USER_AGENT,
    ];
    if (this.isHls) {
      inputOptions.push(
        ...["-reconnect", "1", "-reconnect_streamed", "1", "-reconnect_delay_max", "3"],
      );
    }
    if (this.proxy) {
      inputOptions.push(...["-http_proxy", this.proxy]);
    }
    if (this.debugLevel === "verbose") {
      inputOptions.push("-loglevel", "debug");
    }
    if (this.headers) {
      const headers: string[] = [];
      Object.entries(this.headers).forEach(([key, value]) => {
        if (!value || key === "User-Agent") return; // User-Agent单独处理
        headers.push(`${key}:${value}`);
      });
      if (headers.length) {
        inputOptions.push("-headers", headers.join("\\r\\n"));
      }
    }

    const outputOptions = this.buildOutputOptions();
    const command = createFFMPEGBuilder()
      .input(this.url)
      .inputOptions(inputOptions)
      .outputOptions(outputOptions)
      .output(this.streamManager.videoFilePath)
      .on("start", () => {
        this.ffmpegProcess = this.command.ffmpegProc;
        this.resolveCommandStartedOrFinished();
      })
      .on("error", (...args: unknown[]) => {
        this.commandFinished = true;
        this.resolveCommandStartedOrFinished();
        this.notifyEnd(...args);
      })
      .on("end", () => {
        this.commandFinished = true;
        this.resolveCommandStartedOrFinished();
        this.notifyEnd("finished");
      })
      .on("stderr", async (stderrLine) => {
        assert(typeof stderrLine === "string");
        this.emit("DebugLog", { type: "ffmpeg", text: stderrLine });

        const [isInvalid, reason] = isInvalidStream(stderrLine);
        if (isInvalid) {
          this.notifyEnd(reason);
        }

        await this.streamManager.handleVideoStarted(stderrLine);
        const info = this.formatLine(stderrLine);
        if (info) {
          this.emit("progress", info);
        }
      })
      .on("stderr", this.timeoutChecker?.update);
    return command;
  }
  buildOutputOptions() {
    const options: string[] = [];
    options.push(...this.ffmpegOutputOptions);
    options.push(
      "-c",
      "copy",
      "-movflags",
      "+frag_keyframe+empty_moov+separate_moof",
      "-fflags",
      "+genpts+igndts",
      "-min_frag_duration",
      "10000000",
    );
    if (this.segment) {
      if (typeof this.segment === "number") {
        options.push("-f", "segment", "-segment_time", String(this.segment * 60));
      } else if (typeof this.segment === "string") {
        options.push("-fs", String(this.segment));
      }
      options.push("-reset_timestamps", "1");
      if (this.videoFormat === "m4s") {
        options.push("-segment_format", "mp4");
      }
    } else {
      if (this.videoFormat === "m4s") {
        options.push("-f", "mp4");
      }
    }

    return options;
  }

  formatLine(line: string) {
    if (!line.includes("time=")) {
      return null;
    }
    let time: string | null = null;

    const timeMatch = line.match(/time=([0-9:.]+)/);
    if (timeMatch) {
      time = timeMatch[1].split(".")[0];
    }

    return {
      time,
    };
  }

  private notifyEnd(...args: unknown[]) {
    if (this.endNotified || this.suppressEndNotifications) return;
    this.endNotified = true;
    this.onEnd(...args);
  }

  public run() {
    if (this.stopRequested) return;
    this.runRequested = true;
    this.command.run();
  }

  public getArguments() {
    return this.command._getArguments();
  }

  private hasExited(process: FFmpegProcess): boolean {
    // 只有 OS 的实际退出字段才算退出。fluent-ffmpeg 的 error 不等于进程已经死了：
    // 例如向仍存活的进程发送信号失败时也会触发 ChildProcess error。
    return process.exitCode !== null || process.signalCode !== null || process.pid === undefined;
  }

  private async waitForCommandStart(): Promise<void> {
    let timer: NodeJS.Timeout | undefined;
    const timedOut = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => resolve("timeout"), FFMPEG_START_WAIT_MS);
    });
    try {
      const result = await Promise.race([
        this.commandStartedOrFinished.then(() => "started" as const),
        timedOut,
      ]);
      if (result === "timeout" && !this.commandFinished) {
        this.emit("DebugLog", {
          type: "error",
          text: `FFmpeg did not start within ${FFMPEG_START_WAIT_MS}ms; still waiting before finalizing`,
        });
        // 进程可能只是启动慢。不能在这里提前收尾或丢弃本次 handle，否则迟到 spawn 的进程会无人管理。
        await this.commandStartedOrFinished;
      }
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private waitForExit(process: FFmpegProcess, timeoutMs?: number): Promise<boolean> {
    if (this.hasExited(process)) return Promise.resolve(true);
    return new Promise((resolve) => {
      let settled = false;
      let timer: NodeJS.Timeout | undefined;
      const finish = (exited: boolean) => {
        if (settled) return;
        settled = true;
        if (timer) clearTimeout(timer);
        process.off("exit", onExit);
        resolve(exited);
      };
      const onExit = () => finish(true);
      process.once("exit", onExit);
      if (timeoutMs !== undefined) {
        timer = setTimeout(() => finish(false), timeoutMs);
      }
    });
  }

  private requestGracefulStop(process: FFmpegProcess) {
    try {
      // ts文件使用write("q")需要十来秒进行处理，直接中断，其他格式使用sigint会导致缺少数据
      if (this.streamManager.videoFilePath.endsWith(".ts")) {
        this.command.kill("SIGINT");
      } else {
        // 进程可能刚好在写入前退出，避免 stdin 的 EPIPE 变成未处理异常
        process.stdin?.on?.("error", () => {});
        process.stdin?.write("q");
      }
    } catch (err) {
      this.emit("DebugLog", {
        type: "error",
        text: `FFmpeg graceful stop error: ${String(err)}`,
      });
    }
  }

  private killProcess(process: FFmpegProcess, signal: NodeJS.Signals) {
    try {
      if (!process.kill(signal)) {
        this.emit("DebugLog", {
          type: "error",
          text: `Failed to send ${signal} to FFmpeg (pid ${process.pid ?? "unknown"})`,
        });
      }
    } catch (err) {
      this.emit("DebugLog", {
        type: "error",
        text: `Failed to send ${signal} to FFmpeg (pid ${process.pid ?? "unknown"}): ${String(err)}`,
      });
    }
  }

  private async stopInternal() {
    this.timeoutChecker.stop();
    try {
      let proc = this.ffmpegProcess ?? this.command.ffmpegProc;
      // run() 刚调用、FFmpeg 尚未 spawn 就被停止时，等它启动后马上进入停止流程，避免漏杀
      if (!proc && !this.commandFinished && this.runRequested) {
        await this.waitForCommandStart();
        proc = this.ffmpegProcess ?? this.command.ffmpegProc;
      }

      if (proc && !this.hasExited(proc)) {
        this.requestGracefulStop(proc);
        let exited = await this.waitForExit(proc, FFMPEG_STOP_GRACE_PERIOD_MS);
        if (!exited) {
          this.emit("DebugLog", {
            type: "error",
            text: `FFmpeg (pid ${proc.pid ?? "unknown"}) did not exit after graceful stop, sending SIGTERM`,
          });
          this.killProcess(proc, "SIGTERM");
          exited = await this.waitForExit(proc, FFMPEG_TERM_GRACE_PERIOD_MS);
        }
        if (!exited) {
          this.emit("DebugLog", {
            type: "error",
            text: `FFmpeg (pid ${proc.pid ?? "unknown"}) did not exit after SIGTERM, sending SIGKILL`,
          });
          this.killProcess(proc, "SIGKILL");
          exited = await this.waitForExit(proc, FFMPEG_KILL_WAIT_MS);
        }
        if (!exited) {
          this.emit("DebugLog", {
            type: "error",
            text: `FFmpeg (pid ${proc.pid ?? "unknown"}) not observed exiting after SIGKILL; waiting without finalizing`,
          });
          // SIGKILL 不可捕获，正常必然退出。即使 exit 事件迟到也继续等，绝不在确认退出前成功收尾或释放 handle。
          await this.waitForExit(proc);
        }
      }

      // 必须等 FFmpeg 真正退出后再收尾，避免文件还在写入时就被读取、转封装、unlink
      await this.streamManager.handleVideoCompleted();
    } catch (err) {
      this.emit("DebugLog", { type: "error", text: String(err) });
    }
  }

  public stop(): Promise<void> {
    this.stopRequested = true;
    // 进入停止流程后不再把 fluent-ffmpeg 的迟到 end/error 上报为新的一次结束事件
    this.suppressEndNotifications = true;
    if (!this.stopPromise) {
      this.stopPromise = this.stopInternal();
    }
    return this.stopPromise;
  }

  public getExtraDataController() {
    return this.streamManager?.getExtraDataController();
  }

  public get videoFilePath() {
    return this.streamManager.videoFilePath;
  }

  public cut() {
    throw new Error("FFmpeg downloader does not support cut operation.");
  }
}
