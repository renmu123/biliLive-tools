import { expect, it } from "vitest";
import router from "../src/routes/task.js";

it("POST /task/mergeVideo 拒绝将第二个输入选作输出，并提示重新选择", async () => {
  const handler = router.stack.find((route) => route.path === "/task/mergeVideo")!.stack[0];
  const ctx = {
    request: {
      body: {
        inputVideos: ["A.mp4", "B.mp4"],
        options: { output: "./B.mp4", saveOriginPath: false, keepFirstVideoMeta: false },
      },
    },
    status: 200,
    body: undefined,
  };
  await handler(ctx as any, async () => {});
  expect(ctx.status).toBe(400);
  expect(ctx.body).toContain("请选择其他输出文件");
});
