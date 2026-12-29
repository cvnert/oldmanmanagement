import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { once } from "node:events";
import { serve } from "../miniapp/scripts/preview.mjs";
const [base, site, resident, video] = process.argv.slice(2);
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "msedge",
});
const preview = serve({ port: 0, upstream: base });
await once(preview, "listening");
const mobileBase = "http://127.0.0.1:" + preview.address().port;
const errors = [];
try {
  const staff = await browser.newContext({
    viewport: { width: 1366, height: 900 },
  });
  await staff.addCookies([
    {
      name: "anyi_session",
      value: "video-admin",
      domain: new URL(base).hostname,
      path: "/api",
    },
  ]);
  await staff.addInitScript(
    (value) => sessionStorage.setItem("community", value),
    site,
  );
  const page = await staff.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning")
      console.log("browser", m.text());
  });
  page.on("requestfailed", (r) =>
    console.log(
      "request failed",
      new URL(r.url()).hostname,
      r.failure()?.errorText,
    ),
  );
  await page.goto(base);
  await page.getByRole("button", { name: "长者档案", exact: true }).click();
  await page.evaluate(
    (id) =>
      window.dispatchEvent(
        new CustomEvent("open-person", { detail: Number(id) }),
      ),
    resident,
  );
  await page
    .locator(".care-video-card")
    .getByText("八段锦练习", { exact: true })
    .waitFor();
  const sample = Buffer.from(
    await page.evaluate(async () => {
      const canvas = document.createElement("canvas");
      canvas.width = 160;
      canvas.height = 90;
      const g = canvas.getContext("2d");
      g.fillStyle = "#008772";
      g.fillRect(0, 0, 160, 90);
      const stream = canvas.captureStream(10);
      const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
      const chunks = [];
      recorder.ondataavailable = (e) => chunks.push(e.data);
      const done = new Promise((resolve) => (recorder.onstop = resolve));
      recorder.start();
      let frame = 0;
      const draw = setInterval(() => {
        g.fillStyle = frame++ % 2 ? "#008772" : "#e9f4ef";
        g.fillRect(0, 0, 160, 90);
      }, 50);
      await new Promise((r) => setTimeout(r, 600));
      clearInterval(draw);
      recorder.stop();
      await done;
      stream.getTracks().forEach((t) => t.stop());
      return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
    }),
  );
  await staff.route("**/test-video.webm", (r) =>
    r.fulfill({ status: 200, contentType: "video/webm", body: sample }),
  );
  const parts = [];
  await staff.route(
    "https://media.example.com/**",
    (r) => {
      const req = r.request();
      const query = new URL(req.url()).searchParams;
      if (req.method() === "PUT")
        parts.push([
          query.get("uploadId"),
          Number(query.get("partNumber")),
          req.postDataBuffer().length,
        ]);
      return r.fulfill({
        status: 200,
        headers: {
          "access-control-allow-origin": base,
          "access-control-allow-methods": "PUT,POST,GET,HEAD,OPTIONS",
          "access-control-allow-headers":
            r.request().headers()["access-control-request-headers"] ||
            "authorization,content-type,x-cos-security-token,x-cos-meta-fileid",
          "access-control-expose-headers": "ETag",
          ETag:
            '"' +
            createHash("md5")
              .update(req.postDataBuffer() || sample)
              .digest("hex") +
            '"',
        },
        body:
          req.method() === "POST"
            ? "<CompleteMultipartUploadResult><ETag>done</ETag></CompleteMultipartUploadResult>"
            : "",
      });
    },
  );
  await page.getByRole("button", { name: "播放八段锦练习" }).click();
  await page
    .waitForFunction(
      () => document.querySelector("video")?.readyState >= 2,
      null,
      { timeout: 8000 },
    )
    .catch(async (e) => {
      console.log(
        await page.locator("video").evaluate((v) => ({
          src: v.src,
          error: v.error?.message,
          state: v.readyState,
        })),
        sample.length,
      );
      throw e;
    });
  await page.locator(".ant-modal-close").click();

  const family = await browser.newContext({
    viewport: { width: 390, height: 844 },
  });
  await family.addCookies([
    {
      name: "anyi_device_" + resident,
      value: "family-0",
      domain: new URL(base).hostname,
      path: "/api/family",
    },
  ]);
  await family.route("**/test-video.webm", (r) =>
    r.fulfill({ status: 200, contentType: "video/webm", body: sample }),
  );
  const phone = await family.newPage();
  phone.setDefaultTimeout(8000);
  phone.on("pageerror", (e) => errors.push(e.message));
  await phone.goto(base + "/family#video-token-0");
  await phone
    .locator(".care-videos")
    .getByText("工作人员开放视频后，会显示在这里")
    .waitFor();
  await page.getByRole("button", { name: "向家属开放" }).click();
  await page
    .getByRole("dialog")
    .getByText(/视频甲.*所有有效绑定设备/)
    .waitFor();
  const publish = page
    .getByRole("dialog")
    .getByRole("button", { name: "确认开放" });
  assert.equal(await publish.isDisabled(), true);
  await page
    .getByRole("dialog")
    .getByLabel("我已预览视频，并确认可以向所选家属展示出镜内容")
    .check();
  await publish.click();
  await page.getByRole("dialog").waitFor({ state: "detached" });
  await phone
    .locator(".care-videos")
    .getByRole("button", { name: "刷新", exact: true })
    .click();
  await phone.getByRole("button", { name: "播放八段锦练习" }).click();
  await phone.waitForFunction(
    () => document.querySelector("video")?.readyState >= 2,
  );
  await phone.locator(".ant-modal-close").click();
  await mkdir("preview", { recursive: true });
  await phone
    .locator(".care-videos")
    .screenshot({ path: "preview/family-videos.png" });

  // Upload through the actual browser COS SDK with a stubbed object-store host.
  await page.getByRole("button", { name: "上传视频" }).click();
  await page.getByLabel("视频文件", { exact: true }).setInputFiles({
    name: "exercise.webm",
    mimeType: "video/webm",
    buffer: Buffer.concat([
      sample,
      Buffer.alloc(6 * 1024 * 1024 - sample.length),
    ]),
  });
  const submitted = page
    .waitForResponse(
      (r) => r.url().endsWith("/complete") && r.request().method() === "POST",
    )
    .catch(async (e) => {
      console.log("Upload dialog", await page.getByRole("dialog").innerText());
      throw e;
    });
  await page.getByRole("button", { name: "开始上传" }).click();
  assert.equal((await submitted).status(), 200);
  assert.deepEqual(parts.sort(), [
    ["test-parts", 1, 5242880],
    ["test-parts", 2, 1048576],
  ]);
  await page.getByRole("dialog").waitFor({ state: "detached" });

  // The Taro H5 build executes the same family list and playback screen.
  const worker = await browser.newContext();
  await worker.addCookies([
    {
      name: "anyi_session",
      value: "video-worker",
      domain: new URL(base).hostname,
      path: "/api",
    },
  ]);
  await worker.addInitScript(
    (value) => sessionStorage.setItem("community", value),
    site,
  );
  const workerPage = await worker.newPage();
  workerPage.setDefaultTimeout(8000);
  await workerPage.goto(base);
  await workerPage
    .getByRole("button", { name: "长者风采", exact: true })
    .click();
  await workerPage
    .getByRole("button", { name: "上传视频", exact: true })
    .waitFor();
  await worker.close();
  const mini = await family.newPage();
  mini.setDefaultTimeout(8000);
  mini.on("pageerror", (e) => errors.push(e.message));
  await mini.goto(mobileBase + "/app/");
  await mini.evaluate(() =>
    localStorage.setItem(
      "anyi_mini_session",
      JSON.stringify({
        data: { mode: "family", token: "video-token-0", demo: false },
      }),
    ),
  );
  await mini.goto(mobileBase + "/app/#/pages/videos/index");
  await mini.reload();
  await mini
    .getByText("八段锦练习", { exact: true })
    .waitFor()
    .catch(async (e) => {
      console.log(
        "Mini page",
        mini.url(),
        await mini.locator("body").innerText(),
      );
      throw e;
    });
  await mini.locator(".video-cover").first().click();
  await mini
    .locator("video")
    .waitFor({ state: "visible" })
    .catch(async (e) => {
      console.log(
        "Mini player",
        await mini.locator("body").innerText(),
        await mini.evaluate(() =>
          [...document.querySelectorAll("*")]
            .filter((e) => e.tagName.includes("VIDEO"))
            .map((e) => ({
              tag: e.tagName,
              shadow: !!e.shadowRoot,
              html: e.outerHTML,
            })),
        ),
        errors,
      );
      throw e;
    });
  await mini.locator("video").evaluate(
    (v) =>
      new Promise((resolve, reject) => {
        if (v.readyState >= 2) return resolve(true);
        const timer = setTimeout(
          () =>
            reject(
              new Error(v.error?.message || "video metadata did not load"),
            ),
          8000,
        );
        v.addEventListener(
          "loadeddata",
          () => {
            clearTimeout(timer);
            resolve(true);
          },
          { once: true },
        );
      }),
  );
  await mini.getByText("关闭", { exact: true }).click();
  for (const width of [320, 390, 768]) {
    await mini.setViewportSize({ width, height: 844 });
    assert.equal(
      await mini.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
  }
  await mini.screenshot({ path: "preview/mini-videos.png", fullPage: true });
  // Revocation removes list entries and denies newly requested URLs.
  const revoked = await page.request.put(
    `${base}/api/videos/${video}/visibility`,
    { headers: { "X-Community": site }, data: { residents: [] } },
  );
  assert.equal(revoked.status(), 200);
  const denied = await phone.request.post(base + "/api/family", {
    data: {
      token: "video-token-0",
      mode: "videoPlayback",
      videoID: Number(video),
    },
  });
  assert.equal(denied.status(), 404);
  await phone
    .locator(".care-videos")
    .getByRole("button", { name: "刷新", exact: true })
    .click();
  await phone
    .locator(".care-videos")
    .getByText("工作人员开放视频后，会显示在这里")
    .waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "Browser COS upload, staff preview, family authorization, mobile playback, layouts and revocation passed.",
  );
} finally {
  await browser.close();
  preview.close();
}
