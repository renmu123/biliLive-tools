import { once } from "node:events";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import fs from "fs-extra";
import { assert, expect, it, vi } from "vitest";
import { appConfig } from "@biliLive-tools/shared/config.js";
import { APP_DEFAULT_CONFIG } from "@biliLive-tools/shared/enum.js";
import { SyncTask, taskQueue } from "@biliLive-tools/shared/task/task.js";
import { Live } from "../src/services/webhook/Live.js";
import { WebhookHandler } from "../src/services/webhook/webhook.js";

import type { AddressInfo } from "node:net";

vi.mock("../src/index.js", () => ({ config: {} }));

it.each([
  { enabled: true, expected: "A_.mp4" },
  { enabled: false, expected: "A🌸.mp4" },
])("Webhook 同步到 AList 时按预设上传为 $expected", async ({ enabled, expected }) => {
  const uploads: string[] = [];
  const server = http.createServer((req, res) => {
    if (req.method === "PUT") uploads.push(decodeURIComponent(String(req.headers["file-path"])));
    req.resume();
    req.on("end", () => res.end(JSON.stringify({ code: 200, data: { token: "test" } })));
  });
  const directory = await fs.mkdtemp(join(tmpdir(), "webhook-alist-"));
  try {
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const config = structuredClone(APP_DEFAULT_CONFIG);
    config.sync.alist.apiUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    config.webhook.syncId = "alist";
    config.sync.syncConfigs = [
      {
        id: "alist",
        name: "AList",
        syncSource: "alist",
        targetFiles: ["source"],
        folderStructure: "/录播",
        stringFilters: enabled ? ["filterFourByteChars"] : [],
      },
    ];
    vi.spyOn(appConfig, "getAll").mockReturnValue(config);
    const enqueue = vi.spyOn(taskQueue, "addTask").mockImplementation(() => {});
    const handler = new WebhookHandler(appConfig);
    const filePath = join(directory, "A🌸.mp4");
    await fs.writeFile(filePath, "test");
    const live = new Live({
      platform: "blrec",
      roomId: "123",
      username: "user",
      title: "test",
      startTime: Date.now(),
    });
    const part = live.addPart({ filePath, title: live.title, recordStatus: "recorded" });
    handler.liveData.push(live);

    await handler.handleFileSync(live.roomId, filePath, "source", part.partId);
    expect(enqueue).toHaveBeenCalledOnce();
    const task = enqueue.mock.calls[0][0];
    assert.instanceOf(task, SyncTask);
    assert.isDefined(task.instance);
    await task.instance.uploadFile(task.input);

    expect(uploads).toEqual([`/录播/${expected}`]);
    expect(await fs.readFile(filePath, "utf8")).toBe("test");
  } finally {
    vi.restoreAllMocks();
    server.close();
    server.closeAllConnections();
    await fs.remove(directory);
  }
});
