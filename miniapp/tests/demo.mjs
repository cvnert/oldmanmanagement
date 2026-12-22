import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { once } from "node:events";
import path from "node:path";
import fs from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { serve } from "../scripts/preview.mjs";
const screenshots = fileURLToPath(new URL("../../preview/", import.meta.url));
await fs.mkdir(screenshots, { recursive: true });
const server = serve({ port: 0 });
await once(server, "listening");
const base = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || "msedge" });
const errors = [],
  network = [];
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(7000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (r.url().includes("/api/")) network.push(r.url());
  });
  const click = (t) =>
    page.getByText(t, { exact: true }).filter({ visible: true }).click();
  const menu = (t) =>
    page.locator(".bottom-nav").getByText(t, { exact: true }).click();
  const shot = async (n) => {
    await page.waitForLoadState("networkidle");
    await page.waitForFunction(() =>
      Array.from(document.querySelectorAll("taro-image-core")).every((element) => {
        if (!element.getBoundingClientRect().width) return true;
        const image = element.querySelector("img");
        return image && image.complete && image.naturalWidth > 0;
      }),
    );
    return page.screenshot({ path: path.join(screenshots, "mini-" + n + ".png") });
  };
  const overflow = async () =>
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "horizontal overflow",
    );
  await page.goto(base + "/app/");
  await page.getByText("工作人员演示", { exact: true }).waitFor();
  await shot("login");
  await click("工作人员演示");
  await page.getByText("今日安排", { exact: true }).waitFor();
  await shot("staff");
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await overflow();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await menu("长者");
  await page
    .locator(".filter-chip")
    .getByText("重点关注", { exact: true })
    .click();
  await page.locator(".person-row").waitFor();
  assert.equal(await page.locator(".person-row").count(), 1);
  await shot("people");
  await click("张建国");
  await page.getByText("最新监测", { exact: true }).waitFor();
  const settled = () =>
    page.waitForFunction(() =>
      Array.from(document.querySelectorAll(".taro_page")).every(
        (el) => !el.getAnimations().some((a) => a.playState === "running"),
      ),
    );
  await settled();
  await shot("health");
  await click("家属二维码");
  await click("生成二维码");
  await page.locator(".share-qr").waitFor();
  await settled();
  await shot("share");
  for (const width of [320, 430, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await overflow();
  }
  await page.locator(".page").filter({ has: page.locator(".share-qr") })
    .getByLabel("返回", { exact: true }).click();
  await page.locator(".share-qr").waitFor({ state: "detached" });
  await click("近7天");
  assert.equal(await page.locator(".health-bars .bar-col").count(), 3);
  await click("服务动态");
  await page
    .getByText(
      "演示记录。了解近期生活起居和照护安排，记录本次反馈，约定下一次联系时间。",
      { exact: true },
    )
    .first()
    .waitFor();
  await page.getByLabel("返回", { exact: true }).click();
  await menu("日程");
  await page.getByText("上门关怀", { exact: true }).waitFor();
  await shot("calendar");
  await click("开始服务");
  await page
    .getByText("确定", { exact: true })
    .filter({ visible: true })
    .click();
  await page.getByText("服务中", { exact: true }).waitFor();
  await click("完成服务");
  await page.locator("textarea").fill("演示服务已完成，已记录反馈。");
  await click("完成服务");
  await page.getByText("已结束", { exact: true }).waitFor();
  await click("已结束");
  await page.getByText("已完成", { exact: true }).waitFor();
  await menu("我的");
  await click("退出演示");
  await page
    .getByText("确定", { exact: true })
    .filter({ visible: true })
    .click();
  await page.getByText("家属演示", { exact: true }).waitFor();
  await click("家属演示");
  await page.getByText("我的照护", { exact: true }).waitFor();
  await shot("family");
  await menu("健康");
  await page.getByText("最新监测", { exact: true }).waitFor();
  assert.equal(await page.getByText("新增", { exact: true }).count(), 0);
  for (const width of [320, 390, 430]) {
    await page.setViewportSize({ width, height: 844 });
    await overflow();
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await menu("照护");
  await click("日常提醒");
  await click("确认完成");
  await page
    .getByText("确定", { exact: true })
    .filter({ visible: true })
    .click();
  await click("已结束");
  await page.getByText("已确认", { exact: false }).waitFor();
  assert.deepEqual(errors, []);
  assert.deepEqual(network, []);
  console.log(
    "Demo staff and family, tags, history, service completion, reminders, mobile layout passed; no API requests",
  );
} finally {
  await browser.close();
  server.close();
}
