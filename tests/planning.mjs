import assert from "node:assert/strict";
import { localTime } from "../src/shared/care.js";

export async function planning(browser, page, phone) {
  const base = process.argv[2];
  const site = await page.evaluate(() => sessionStorage.community);
  const post = async (path, data) =>
    page.request.post(base + "/api/" + path, {
      headers: { "X-Community": site },
      data,
    });
  const username = "test.caregiver",
    password = "Community-test-2026";
  const account = await post("accounts", {
    username,
    password,
    name: "工作人员小周",
    enabled: true,
    grants: { [site]: "staff" },
  });
  assert.equal(account.status(), 200);
  const click = (p, name) =>
    p.getByRole("button", { name, exact: true }).click();
  const saved = (p) => p.getByRole("dialog").waitFor({ state: "detached" });
  const select = async (p, name, label) => {
    await p.getByRole("combobox", { name }).click();
    if (name === "负责的长者")
      await p.getByRole("combobox", { name }).fill(label);
    await p
      .locator(".ant-select-item-option")
      .filter({ hasText: label })
      .first()
      .click();
    await p.keyboard.press("Escape");
  };
  await click(page, "提醒预约");
  await click(page, "服务与工作人员");
  await click(page, "新增服务");
  await page.locator('input[name="name"]').fill("生活陪护");
  await click(page, "保存");
  await saved(page);
  await page
    .locator(".planItem")
    .filter({ hasText: username })
    .getByRole("button", { name: "启用排班", exact: true })
    .click();
  await select(page, "可提供的服务", "生活陪护");
  await select(page, "负责的长者", "测试长者");
  await click(page, "保存");
  await saved(page);
  await page
    .getByText(/接单中/)
    .first()
    .waitFor();

  await phone.reload();
  await click(phone, "预约服务");
  await select(phone, "服务项目", "生活陪护");
  const starts =
    localTime(new Date(Date.now() + 86400000)).slice(0, 10) + "T09:30";
  await phone.locator('[name="starts"]').fill(starts);
  await phone.getByText("工作人员小周", { exact: true }).first().waitFor();
  await phone.locator('[name="address"]').fill("松柏花园");
  await click(phone, "确认预约");
  await saved(phone);
  await click(phone, "预约");
  await phone.getByText("待服务").waitFor();
  const caregiver = await browser.newPage({
    viewport: { width: 375, height: 800 },
  });
  caregiver.setDefaultTimeout(6000);
  await caregiver.goto(base);
  await caregiver.locator('[name="username"]').fill(username);
  await caregiver.locator('[name="password"]').fill(password);
  await click(caregiver, "登录");
  await caregiver.getByText("工作人员小周的工作台").waitFor();
  await click(caregiver, "预约");
  await caregiver.getByText("待服务").waitFor();
  assert.equal(
    (
      await caregiver.request.get(base + "/api/data", {
        headers: { "X-Community": site },
      })
    ).status(),
    403,
  );
  await click(caregiver, "新建提醒");
  await caregiver.locator('[name="title"]').fill("午间提醒");
  const board = await (
    await caregiver.request.get(base + "/api/plan", {
      headers: { "X-Community": site },
    })
  ).json();
  assert.equal(board.people.length, 1);
  await caregiver.locator("input[type=time]").fill(board.now.slice(11, 16));
  await click(caregiver, "保存");
  await saved(caregiver);
  await caregiver.close();
  await phone.reload();
  await phone.getByText("午间提醒", { exact: true }).first().waitFor();
  await click(phone, "已服药");
  await phone
    .locator(".ant-popconfirm")
    .getByRole("button", { name: "确定" })
    .click();
  await phone.getByText(/已完成 · 女儿/).waitFor();
  await click(page, "长者档案");
  await page.locator(".person").filter({ hasText: "测试长者" }).first().click();
}
