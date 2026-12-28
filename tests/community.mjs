import { planning } from "./planning.mjs";
import { familySafety } from "./family-safety.mjs";
import { chromium } from "playwright-core";
import { PNG } from "pngjs";
import jsQR from "jsqr";
import { grants } from "./grants.mjs";
import { today } from "../src/shared/care.js";
import assert from "node:assert/strict";

await grants();
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "msedge",
});
try {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 900 },
  });
  const phone = await browser.newPage({
    viewport: { width: 375, height: 800 },
    isMobile: true,
    hasTouch: true,
  });
  page.setDefaultTimeout(4500);
  phone.setDefaultTimeout(4500);
  const click = (text) =>
    page.getByRole("button", { name: text, exact: true }).click();
  const fill = (field, value) =>
    page.locator('[name="' + field + '"]').fill(value);
  const saved = () => page.getByRole("dialog").waitFor({ state: "detached" });
  await page.goto(process.argv[2]);
  await fill("username", "test.root");
  await fill("password", "Community-test-2026");
  await click("登录");
  await page.locator(".dashStats").waitFor();
  if (process.env.ANYI_PREVIEW)
    await page.screenshot({ path: "preview/desk-monitor.png", fullPage: true });
  for (const width of [320, 390, 768, 1024, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    assert.equal(
      await page.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
  }
  await page.getByText("跨社区汇总", { exact: true }).click();
  await page.getByText(/个可查看档案的社区/).waitFor();

  const community = await page
    .locator(".switchSite .ant-select-content")
    .first()
    .textContent();
  await click("系统管理");
  await page.getByRole("tab", { name: "社区管理" }).click();
  await click("批量导入");
  const download = page.waitForEvent("download");
  await click("下载 Excel 模板");
  assert.equal((await download).suggestedFilename(), "社区导入模板.xlsx");
  await page.getByText("粘贴名单", { exact: true }).click();
  await page
    .getByLabel("社区名单", { exact: true })
    .fill("批量界面社区\n批量界面社区\n测试乙社区");
  await click("预览名单");
  await page.getByText("名单内重复", { exact: true }).waitFor();
  await click("确认导入 1 个社区");
  await saved();
  await page.getByLabel("搜索管理列表").fill("批量界面社区");
  await page
    .locator(".manageRow")
    .getByText("批量界面社区", { exact: true })
    .waitFor();
  await click("批量导入");
  await page.locator('.importSites input[type="file"]').setInputFiles({
    name: "名单.csv",
    mimeType: "text/csv",
    buffer: Buffer.from("社区名称\n批量界面社区\n批量文件社区"),
  });
  await page.getByText("社区已存在", { exact: true }).waitFor();
  await click("确认导入 1 个社区");
  await saved();
  await page.getByLabel("搜索管理列表").fill("批量文件社区");
  await page
    .locator(".manageRow")
    .getByText("批量文件社区", { exact: true })
    .waitFor();
  await page.getByRole("tab", { name: "账号管理" }).click();
  const multi = page.locator(".manageRow").filter({ hasText: "test.multi" });
  await multi.getByText("编辑授权").click();
  await page.getByLabel("搜索服务社区").fill("测试丙社区");
  await page
    .locator(".roleList")
    .getByText("工作人员", { exact: true })
    .filter({ visible: true })
    .click();
  await click("保存");
  await saved();
  await multi.getByText("测试丙社区 · 工作人员").waitFor();
  await multi.getByText("测试乙社区 · 社区管理员").waitFor();
  assert.equal(await multi.locator(".grants .ant-tag").count(), 3);
  await click("长者档案");
  await click("批量导入");
  const profileTemplate = page.waitForEvent("download");
  await click("下载 Excel 模板");
  assert.equal(
    (await profileTemplate).suggestedFilename(),
    "长者档案导入模板.xlsx",
  );
  await page.locator('.importSites input[type="file"]').setInputFiles({
    name: "长者.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(
      "姓名,性别,年龄,所属小区\n界面导入甲,男,66,桂花园\n界面导入乙,女,78,荷花园\n界面导入乙,女,78,荷花园",
    ),
  });
  await page.getByText("名单内疑似重复", { exact: true }).waitFor();
  await click("确认导入 2 份档案");
  await saved();
  await page.locator(".person").filter({ hasText: "界面导入乙" }).waitFor();
  await click("平安设置");
  await page.getByRole("dialog").getByRole("switch").click();
  await page.getByRole("dialog").locator('input[type="time"]').fill("00:00");
  await page.getByRole("dialog").getByRole("button", {name:/保.*存/}).click();
  await saved();
  await page.locator("tbody").getByText("超时待核实").first().waitFor();
  await click("长者档案");
  await click("新增长者");
  await fill("name", "测试长者");
  await fill("age", "70");
  await fill("area", "松柏花园");
  await page.getByRole("combobox", { name: "居住情况" }).click();
  await page.locator(".ant-select-item-option").getByText("与子女同住").click();
  await fill("contact", "李女士（女儿）");
  await fill("phone", "13800009999");
  await click("保存档案");
  await saved();
  await click("编辑档案");
  await fill("age", "72");
  await page.getByRole("combobox", { name: /长者标签/ }).click();
  await page.locator(".ant-select-item-option").getByText("重点关注").click();
  await page.keyboard.press("Escape");

  await click("保存档案");
  await saved();
  await page.locator(".profile .careTags").getByText("重点关注").waitFor();
  await page.getByRole("combobox", { name: "筛选长者标签" }).click();
  await page.locator(".ant-select-item-option").getByText("重点关注").click();
  await page.locator(".person").filter({ hasText: "测试长者" }).waitFor();
  assert.equal(await page.locator(".person").count(), 1);
  await click("新增监测");
  await fill("systolic", "123");
  await fill("diastolic", "81");
  await fill("pulse", "73");
  await fill("weight", "65.8");
  await fill("note", "测试监测备注");
  assert.equal(
    await page.locator("[name=shareMeasurement]").isChecked(),
    false,
  );
  await click("保存监测");
  await saved();
  await page.getByText("123/81", { exact: true }).waitFor();
  await click("新增记录");
  await fill("title", "上门探望");
  await fill("body", "内部备注");
  assert.equal(await page.locator("[name=visible]").isChecked(), true);
  await page.locator("[name=visible]").uncheck();
  await click("保存记录");
  await saved();
  await click("家属二维码");
  const qr = page.locator(".qr img");
  await qr.waitFor({ state: "visible" });
  const source = await qr.getAttribute("src");
  const png = PNG.sync.read(Buffer.from(source.split(",")[1], "base64"));
  const code = jsQR(png.data, png.width, png.height);
  assert.equal(
    code.data,
    await page.locator(".qr a").first().getAttribute("href"),
  );
  await page.getByLabel("设备使用人").fill("测试家属");
  await click("生成专属邀请");
  const single=await page.getByAltText("一次性绑定邀请").getAttribute("src");
  const img=PNG.sync.read(Buffer.from(single.split(",")[1],"base64"));
  const url=jsQR(img.data,img.width,img.height).data;
  assert.ok(url.includes("#invite="));
  const guest=await browser.newPage();
  guest.setDefaultTimeout(4500);
  await guest.goto(url);
  await guest.getByRole("button",{name:"确认绑定"}).click();
  await guest.waitForURL(code.data);
  await guest.getByText("测试长者",{exact:true}).first().waitFor();
  const logout = await guest.request.post(new URL("/api/family",url).href,{
    data:{mode:"logout",token:new URL(code.data).hash.slice(1)}
  });
  assert.equal(logout.status(),200);
  await guest.close();
  await page.keyboard.press("Escape");
  await page.getByAltText("一次性绑定邀请").waitFor({state:"hidden"});
  const response = phone.waitForResponse((r) =>
    r.url().endsWith("/api/family"),
  );
  await phone.goto(code.data);
  assert.equal((await response).status(), 401);
  await page.getByLabel("设备使用人").fill("女儿");
  await click("生成授权码");
  const secret = await page.locator(".deviceCode").textContent();
  await phone.getByLabel("授权码").fill(secret);
  const authorized = phone.waitForResponse(
    (r) =>
      r.url().endsWith("/api/family") &&
      r.request().postDataJSON().code === undefined,
  );
  await phone.getByRole("button", { name: "验证并进入" }).click();
  const first = await (await authorized).json();
  assert.deepEqual(first, {
    community,
    person: {
      name: "测试长者",
      age: 72,
      sex: "男",
      avatar: null,
      area: "松柏花园",
      living: "与子女同住",
      registered: today(),
      contact: "李女士（女儿）",
      phone: "13800009999",
    },
    measurements: [],
    entries: [],
  });
  await phone.locator("h1").waitFor();
  assert.deepEqual(await phone.locator(".profile .facts b").allTextContents(), [
    "松柏花园",
    "与子女同住",
    today(),
    "李女士（女儿）",
    "13800009999",
  ]);
  assert.equal(await phone.locator(".profile button").count(), 0);
  await familySafety(page, phone);
  await page.keyboard.press("Escape");
  await click("查看趋势与历史记录");
  if (process.env.ANYI_PREVIEW) {
    await page.locator(".ant-message-notice").first().waitFor({state:"hidden"})
    await page.screenshot({
      path: "preview/health-monitor.png",
      fullPage: true,
    });
  }
  await click("编辑监测");
  await page.locator("[name=shareMeasurement]").check();
  await click("保存监测");
  await saved();
  await phone.reload();
  await phone.getByText("123/81", { exact: true }).waitFor();
  await phone.getByText("查看趋势与历史记录").click();
  await phone.getByText("测试监测备注").waitFor();
  assert.equal(await phone.locator(".monitor .chartPlot polyline").count(), 2);
  await click("编辑上门探望");
  assert.equal(await page.locator("[name=visible]").isChecked(), false);
  await fill("body", "家属可看内容");
  await page.locator("[name=visible]").check();
  await click("保存记录");
  await saved();
  await phone.reload();
  await phone.getByText("家属可看内容").waitFor();
  assert.equal(await phone.locator("article").count(), 1);
  for (const width of [320, 375, 430, 768]) {
    await phone.setViewportSize({ width, height: 800 });
    assert.equal(
      await phone.evaluate(() => document.documentElement.scrollWidth),
      width,
    );
  }
  await planning(browser, page, phone);
  await click("家属二维码");
  await click("停用此二维码");
  await click("确定停用");
  await saved();
  await phone.reload();
  await phone.getByText(/二维码已失效/).waitFor();
  await click("家属二维码");
  assert.notEqual(
    await page.locator(".qr a").first().getAttribute("href"),
    code.data,
  );
} finally {
  await browser.close();
}
