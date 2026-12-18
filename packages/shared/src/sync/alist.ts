import path from "node:path";
import http from "node:http";
import https from "node:https";
import { URL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

import fs from "fs-extra";
import Throttle from "@renmu/throttle";
import logger from "../utils/log.js";
import { combineURLs } from "../utils/combineURLs.js";
import { closeFileStream } from "../utils/fileStream.js";
import { TypedEmitter } from "tiny-typed-emitter";
import axios, { AxiosInstance } from "axios";
import { SpeedCalculator } from "../utils/speedCalculator.js";
import { replaceFourByteUnicode } from "../utils/index.js";

import type { SyncConfig } from "@biliLive-tools/types";

export interface AlistOptions {
  /**
   * AList服务器地址
   * @default 'http://localhost:5244'
   */
  server?: string;

  /**
   * 用户名
   * @default 'admin'
   */
  username?: string;

  /**
   * 密码
   * @default ''
   */
  password?: string;

  /**
   * 上传目标路径
   * @default '/录播'
   */
  remotePath?: string;

  /**
   * 日志记录器
   */
  logger?: typeof logger;
  /**
   * 速率限制，单位KB/s，0为不限速
   * @default 0
   */
  limitRate?: number;

  /**
   * 字符串过滤选项
   */
  stringFilters?: SyncConfig["stringFilters"];

  /**
   * 上传失败重试次数
   * @default 3
   */
  retry?: number;

  /**
   * 重试间隔时间(毫秒)
   * @default 5000
   */
  retryDelay?: number;
}

interface AlistEvents {
  progress: (progress: {
    index?: number;
    uploaded?: string;
    total?: string;
    speed?: string;
    elapsed?: string;
    percentage?: number;
  }) => void;
  error: (error: Error) => void;
  success: (message: string) => void;
  canceled: (message: string) => void;
}

/**
 * AList上传类
 * 使用AList API进行文件上传
 */
export class Alist extends TypedEmitter<AlistEvents> {
  private server: string;
  private username: string;
  private password: string;
  private remotePath: string;
  private logger: typeof logger | Console;
  private token: string | null = null;
  private client: AxiosInstance;
  private abortController: AbortController | null = null;
  private limitRate: number;
  private speedCalculator: SpeedCalculator;
  private stringFilters?: SyncConfig["stringFilters"];
  private retry: number;
  private retryDelay: number;

  constructor(options?: AlistOptions) {
    super();
    this.server = options?.server || "http://localhost:5244";
    this.username = options?.username || "admin";
    this.password = options?.password || "";
    this.remotePath = options?.remotePath || "/录播";
    this.logger = options?.logger || logger;
    this.limitRate = options?.limitRate || 0;
    this.speedCalculator = new SpeedCalculator(3000); // 3秒时间窗口
    this.stringFilters = options?.stringFilters;
    this.retry = options?.retry ?? 3;
    this.retryDelay = options?.retryDelay ?? 5000;

    // 创建axios实例
    this.client = axios.create({
      baseURL: this.server,
      proxy: false,
    });

    // 添加请求拦截器，自动添加token
    this.client.interceptors.request.use((config) => {
      if (this.token) {
        config.headers.Authorization = this.token;
      }
      return config;
    });

    // 添加响应拦截器，处理错误
    this.client.interceptors.response.use(
      (response) => {
        if (response.data && response.data.code !== 200) {
          this.logger.error(`AList API错误: ${response.data.message}`);
          throw new Error(response.data.message);
        }
        return response;
      },
      (error) => {
        this.logger.error(`AList请求错误: ${error.message}`);
        throw error;
      },
    );
  }

  /**
   * 登录到AList服务器
   * @returns Promise<boolean> 登录是否成功
   */
  public async login(): Promise<boolean> {
    try {
      this.logger.debug(`正在登录AList服务器: ${this.server}`);
      const response = await this.client.post("/api/auth/login/hash", {
        username: this.username,
        password: this.password,
      });

      if (response.data.code === 200 && response.data.data.token) {
        this.token = response.data.data.token;
        return true;
      } else {
        this.logger.error(`AList登录失败: ${response.data.message}`);
        return false;
      }
    } catch (error: any) {
      this.logger.error(`AList登录出错: ${error.message}`);
      this.emit("error", error);
      return false;
    }
  }

  /**
   * 检查是否已登录
   * @returns boolean 是否已登录
   */
  public isLoggedIn(): boolean {
    return this.token !== null;
  }

  /**
   * 创建远程目录
   * @param remotePath 远程目录路径
   * @returns Promise<boolean> 创建是否成功
   */
  public async mkdir(remotePath: string): Promise<boolean> {
    try {
      if (!this.isLoggedIn()) {
        await this.login();
      }

      this.logger.debug(`创建AList目录: ${remotePath}`);
      const response = await this.client.post("/api/fs/mkdir", {
        path: remotePath,
      });

      if (response.data.code === 200) {
        this.logger.debug(`AList目录创建成功: ${remotePath}`);
        return true;
      } else {
        this.logger.error(`AList目录创建失败: ${response.data.message}`);
        return false;
      }
    } catch (error: any) {
      if (error.response && error.response.data && error.response.data.code === 500) {
        // 目录可能已存在，忽略错误
        this.logger.warn(`创建目录时出现错误，目录可能已存在: ${error.message}`);
        return true;
      }
      this.logger.error(`创建AList目录出错: ${error}`);
      this.emit("error", error);
      return false;
    }
  }

  /**
   * 检查路径是否存在
   * @param remotePath 远程路径
   * @returns Promise<boolean> 路径是否存在
   */
  public async checkPathExists(remotePath: string): Promise<boolean> {
    try {
      if (!this.isLoggedIn()) {
        await this.login();
      }

      this.logger.debug(`检查路径是否存在: ${remotePath}`);
      const response = await this.client.post("/api/fs/get", {
        path: remotePath,
      });

      if (response.data.code === 200) {
        return true;
      } else {
        return false;
      }
    } catch (error: any) {
      if (error?.message.includes("object not found")) {
        this.logger.debug(`路径不存在: ${remotePath}`);
        return false;
      }
      // 路径不存在时API会返回错误
      this.logger.debug(`路径不存在或检查出错: ${remotePath}, Error: ${error.message}`);
      return false;
    }
  }

  /**
   * 列出指定目录下的文件和文件夹
   * @param remotePath 远程目录路径
   * @returns Promise<any[]> 文件列表
   */
  public async listFiles(remotePath: string = ""): Promise<any[]> {
    try {
      if (!this.isLoggedIn()) {
        await this.login();
      }

      const fullPath = path.join(this.remotePath, remotePath).replace(/\\/g, "/");
      this.logger.debug(`列出AList目录内容: ${fullPath}`);

      const response = await this.client.post("/api/fs/list", {
        path: fullPath,
      });

      if (response.data.code === 200) {
        return response.data.data.content || [];
      } else {
        this.logger.error(`列出AList目录内容失败: ${response.data.message}`);
        return [];
      }
    } catch (error: any) {
      this.logger.error(`列出AList目录内容出错: ${error.message}`);
      this.emit("error", error);
      return [];
    }
  }

  /**
   * 取消当前上传操作
   */
  public cancelUpload(): void {
    if (this.abortController) {
      this.logger.info("取消上传操作");
      this.abortController.abort();
    }
  }

  /**
   * 上传文件到AList
   * @param localFilePath 本地文件路径
   * @param remoteDir 远程目录路径(相对于基础远程路径)
   * @param options 上传选项
   * @returns Promise<void> 上传成功时resolve,失败时reject
   */
  public async uploadFile(
    localFilePath: string,
    remoteDir: string = "",
    _options?: {
      /** 覆盖选项: overwrite(覆盖)、skip(跳过) */
      policy?: "overwrite" | "skip";
    },
  ): Promise<void> {
    const controller = new AbortController();
    this.abortController = controller;
    try {
      await this.uploadWithRetry(localFilePath, remoteDir, controller.signal);
    } catch (error: any) {
      if (error?.name === "AbortError") {
        this.logger.info("上传已取消");
        this.emit("canceled", "上传已取消");
      }
      throw error;
    } finally {
      if (this.abortController === controller) this.abortController = null;
    }
  }

  private async uploadWithRetry(localFilePath: string, remoteDir: string, signal: AbortSignal) {
    const maxRetries = this.retry;
    const retryDelay = this.retryDelay;
    if (!(await fs.pathExists(localFilePath))) {
      const error = new Error(`文件不存在: ${localFilePath}`);
      this.logger.error(error.message);
      this.emit("error", error);
      throw error;
    }

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        signal.throwIfAborted();
        await this.doUpload(localFilePath, remoteDir, signal);
        return; // 上传成功，退出
      } catch (error: any) {
        // 如果是取消操作，不重试
        signal.throwIfAborted();
        if (error?.name === "AbortError") throw error;

        // 如果还有重试机会
        if (attempt < maxRetries) {
          this.logger.warn(
            `上传失败 (尝试 ${attempt}/${maxRetries}): ${error?.message || "unknown error"}，${retryDelay / 1000}秒后重试...`,
          );
          await delay(retryDelay, undefined, { signal });
        } else {
          // 所有重试都失败
          this.logger.error(
            `上传失败，已达到最大重试次数 (${maxRetries}次): ${error?.message || "unknown error"}`,
          );
          this.emit("error", error);
          throw error;
        }
      }
    }
  }

  /**
   * 执行单次上传操作
   * @param localFilePath 本地文件路径
   * @param remoteDir 远程目录路径
   */
  private async doUpload(
    localFilePath: string,
    remoteDir: string,
    signal: AbortSignal,
  ): Promise<void> {
    if (!this.isLoggedIn()) {
      await this.login();
    }

    // 确保目标文件夹存在
    const targetDir = path.join(this.remotePath, remoteDir).replace(/\\/g, "/");

    const fileName = path.basename(localFilePath);

    let remotePath = path.join(targetDir, fileName).replace(/\\/g, "/");
    // 应用字符串过滤
    if (this.stringFilters?.includes("filterFourByteChars")) {
      // 仅过滤四字节字符
      remotePath = replaceFourByteUnicode(remotePath, "_");
    }

    // 先检查目录是否已存在
    const exists = await this.checkPathExists(targetDir);
    if (exists) {
      this.logger.debug(`目录已存在，无需创建: ${targetDir}`);
    } else {
      await this.mkdir(targetDir);
    }

    this.logger.debug(`开始上传: ${localFilePath} 到 ${remotePath}`);

    // 获取文件信息以获取大小
    const stat = await fs.stat(localFilePath);
    const fileSize = stat.size;

    signal.throwIfAborted();
    const url = new URL(combineURLs(this.server, "/api/fs/put"));
    const httpModule = url.protocol === "https:" ? https : http;
    const throttle = this.limitRate > 0 ? new Throttle(this.limitRate * 1024) : undefined;
    const source = fs.createReadStream(localFilePath, {
      highWaterMark: 1024 * 1024, // 每次读取 1MB
    });
    const fileStream = throttle ?? source;

    // 进度监听
    let uploaded = 0;
    const uploadStartTime = Date.now();
    this.speedCalculator.init(uploadStartTime);

    fileStream.on("data", (chunk) => {
      uploaded += chunk.length;
      const currentTime = Date.now();

      // 计算上传速度（使用时间窗口平滑）
      const speed = this.speedCalculator.calculateSpeed(uploaded, currentTime);

      this.emit("progress", {
        uploaded: this.formatSize(uploaded),
        total: this.formatSize(fileSize),
        percentage: Math.round((uploaded / fileSize) * 100),
        speed,
      });
    });

    let req: http.ClientRequest | undefined;
    try {
      await new Promise<void>((resolve, reject) => {
        source.on("error", reject);
        throttle?.on("error", reject);
        req = httpModule.request(
          {
            signal,
            method: "PUT",
            hostname: url.hostname,
            port: url.port ? Number(url.port) : url.protocol === "https:" ? 443 : 80,
            path: url.pathname,
            headers: {
              "Content-Type": "application/octet-stream",
              "Content-Length": fileSize.toString(),
              ...(this.token ? { Authorization: this.token } : {}),
              "File-Path": encodeURIComponent(remotePath),
              "As-Task": "true",
            },
          },
          (res) => {
            let body = "";
            res.on("error", reject);
            res.on("data", (chunk) => {
              body += chunk;
            });
            res.on("end", () => {
              try {
                if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
                  const result = JSON.parse(body);
                  if (result.code === 200) {
                    resolve();
                  } else {
                    reject(new Error(`上传失败: ${result.message || body}`));
                  }
                } else {
                  reject(new Error(`上传失败: ${res.statusCode} ${res.statusMessage}`));
                }
              } catch (err) {
                reject(err);
              }
            });
          },
        );
        req.on("error", reject);
        if (throttle) source.pipe(throttle);
        fileStream.pipe(req);
      });
    } finally {
      // 服务器提前响应或限速上传中断时，限速流不会自动关闭源文件。
      if (!req?.writableFinished) req?.destroy();
      throttle?.destroy();
      await closeFileStream(source);
      this.speedCalculator.reset();
    }
    signal.throwIfAborted();
    const successMsg = `上传成功: ${localFilePath}`;
    this.logger.debug(successMsg);
    this.emit("success", successMsg);
  }

  /**
   * 格式化文件大小
   * @param size 文件大小（字节）
   * @returns 格式化后的大小字符串
   */
  private formatSize(size: number): string {
    if (size < 1024) {
      return `${size}B`;
    } else if (size < 1024 * 1024) {
      return `${(size / 1024).toFixed(2)}KB`;
    } else if (size < 1024 * 1024 * 1024) {
      return `${(size / 1024 / 1024).toFixed(2)}MB`;
    } else {
      return `${(size / 1024 / 1024 / 1024).toFixed(2)}GB`;
    }
  }
}
