import jsQR from "jsqr";
import { PNG } from "pngjs";
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { once } from "node:events";
import { serve } from "../scripts/preview.mjs";
const server = serve({ port: 0, upstream: process.argv[2] });
await once(server, "listening");
const base = "http://127.0.0.1:" + server.address().port;
const browser = await chromium.launch({
  channel: process.env.BROWSER_CHANNEL || "msedge",
});
const errors = [];
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errors.push(e.message));
  const click = (text) => page.getByText(text, { exact: true }).click();
  const fill = (label, v) =>
    page
      .locator(".field")
      .filter({ has: page.getByText(label, { exact: true }) })
      .locator("input,textarea")
      .fill(v);
  const menu = (label) =>
    page.locator(".bottom-nav").getByText(label, { exact: true }).click();
  const req = async (path, data, method = "POST", site = 0) => {
    const res = await page.request.fetch(base + "/api/" + path, {
      method,
      headers: {
        "X-Community": String(site),
        "Content-Type": "application/json",
      },
      ...(data ? { data } : {}),
    });
    const result = await res.json();
    assert.equal(res.status(), 200, path + " " + JSON.stringify(result));
    return result;
  };
  await page.goto(base + "/app/");
  await page
    .getByPlaceholder("工作人员账号")
    .locator("input")
    .fill("test.mini");
  await page
    .getByPlaceholder("登录密码")
    .locator("input")
    .fill("Community-test-2026");
  await click("登录工作台");
  await page.locator(".page-title").filter({hasText:"社区工作台"}).waitFor();
  const me = await req("me", null, "GET"),
    site = me.sites[0].id;
  await menu("长者");
  await click("新建");
  await fill("姓名", "小程序测试长者");
  await fill("年龄", "79");
  await fill("居住小区", "测试花园");
  await fill("标签（仅工作人员可见）", "重点关注，独居");
  await click("保存");
  await page.getByText("小程序测试长者", { exact: true }).waitFor();
  const data = await req("data", null, "GET", site);
  const person = data.people.find((p) => p.name === "小程序测试长者");
  assert.ok(person);
  assert.deepEqual(person.tags, ["重点关注", "独居"]);
  await click("小程序测试长者");
  await click("新增");
  await fill("收缩压（mmHg）", "126");
  await fill("舒张压（mmHg）", "80");
  await fill("心率（次/分）", "73");
  await fill("测量备注", "内部测量备注");
  await click("保存");
  await page.getByText("126/80", { exact: true }).first().waitFor();
  let readings = await req(
    "people/" + person.id + "/measurements",
    null,
    "GET",
    site,
  );
  assert.equal(readings[0].visible, false);
  await click("服务动态");
  await click("新增");
  await fill("服务项目", "小程序录入走访");
  await fill("服务内容", "本次已确认社区服务安排。");
  await click("保存");
  await page.getByText("小程序录入走访", { exact: true }).waitFor();
  await click("家属二维码");
  await fill("使用人", "扫码测试");
  await click("生成专属邀请");
  await page.getByText("确定",{exact:true}).filter({visible:true}).click();
  const inviteImage=page.locator(".share-qr img");
  await inviteImage.evaluate(img=>img.decode());
  const bitmap=PNG.sync.read(await inviteImage.screenshot());
  const invitation=jsQR(new Uint8ClampedArray(bitmap.data),bitmap.width,bitmap.height);
  assert.ok(invitation?.data.includes("#invite="));
  const invite=invitation.data.split("#invite=")[1];
  await page.reload();
  await page.getByText("查看二维码",{exact:true}).waitFor();
  assert.equal(await page.getByText("使用旧二维码和授权码").count(),0);
  await page.locator(".share-device .grow").filter({hasText:"扫码测试"}).click();
  await inviteImage.evaluate(img=>img.decode());
  const again = PNG.sync.read(await inviteImage.screenshot());
  assert.ok(jsQR(new Uint8ClampedArray(again.data),again.width,again.height)?.data === invitation.data);
  const share = await req("share/" + person.id, null, "GET", site);
  assert.equal(share.devices.length,1);
  const guest=await browser.newPage();
  guest.setDefaultTimeout(8000);
  await guest.goto(base+"/app/#/pages/bind/index?invite="+invite);
  await guest.getByText("确认绑定",{exact:true}).click();
  await guest.getByText("我的照护",{exact:true}).waitFor();
  await guest.getByText("长者风采",{exact:true}).waitFor();
  await guest.route("**/api/family", route =>
    route.request().postDataJSON()?.mode === "board"
      ? route.fulfill({status:503,json:{error:"日程暂不可用"}})
      : route.continue());
  await guest.reload();
  await guest.locator(".error-box").waitFor();
  await guest.locator(".family-video-entry").click();
  await guest.getByText("社区分享的活动与生活记录").waitFor();
  const viewCode=()=>page.request.post(base+"/api/devices",{headers:{"X-Community":String(site)},data:{resident:person.id,viewInvitation:share.devices[0].id}});
  assert.equal((await viewCode()).status(),410);
  const replay=await guest.request.post(base+"/api/family",{data:{mode:"redeem",invite}});
  assert.equal(replay.status(),410);
  await guest.close();
  await click("撤销");
  await page.getByText("确定",{exact:true}).filter({visible:true}).click();
  await page.getByText("暂无授权设备").waitFor();
  const self = await req("devices",{resident:person.id,label:"本人",invite:true,personal:true},"POST",site);
  const revoked = await req("devices",{resident:person.id,id:self.id},"POST",site);
  assert.equal(revoked,true);
  assert.equal((await page.request.post(base+"/api/family",{data:{mode:"redeem",invite:self.invite}})).status(),410);
  assert.equal((await viewCode()).status(),410);
  const confirm = () =>
    page.getByText("确定", { exact: true }).filter({ visible: true }).click();
  await fill("使用人", "待撤销");
  await click("生成专属邀请");
  await click("撤销");
  await confirm();
  await page.getByText("暂无授权设备").waitFor();
  assert.equal(
    (await req("share/" + person.id, null, "GET", site)).devices.length,
    0,
  );
  await req("plan", {
    action: "service", name: "上门关怀", minutes: 30,
    description: "测试服务", enabled: true,
  }, "POST", site);
  const service = await req(
    "plan",
    {
      action: "service",
      name: "小程序关怀服务",
      minutes: 30,
      description: "测试服务",
      enabled: true,
    },
    "POST",
    site,
  );
  const account = await req(
    "accounts",
    {
      username: "test.mini.worker",
      password: "Community-test-2026",
      name: "小程序测试社工",
      enabled: true,
      grants: { [site]: "staff" },
    },
    "POST",
    site,
  );
  await req(
    "plan",
    {
      action: "worker",
      worker: account.id,
      enabled: true,
      opens: 0,
      closes: 1440,
      buffer: 0,
      services: [service.id],
      residents: [person.id],
      weekdays: [1, 2, 3, 4, 5, 6, 7],
      holidays: [],
    },
    "POST",
    site,
  );
  const {code} = await req("devices",{resident:person.id,label:"小程序家属测试"},"POST",site);
  assert.equal(code.length, 12);
  const issuedDevices = (await req("share/" + person.id, null, "GET", site)).devices;
  await req("safety", {
    resident: person.id, enabled: true, deadline: "10:00",
    personal: issuedDevices.find(d => d.label === "小程序家属测试").id,
  }, "POST", site);
  const family = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  family.on("pageerror", (e) => errors.push(e.message));
  await family.goto(base + "/app/");
  await family.getByText("扫码或授权进入", { exact: true }).click();
  await family.getByText("已有链接和授权码",{exact:true}).click();
  await family
    .locator(".field")
    .filter({ hasText: "家属链接或访问码" })
    .locator("input")
    .fill(share.url);
  await family
    .locator(".field")
    .filter({ hasText: "一次性授权码" })
    .locator("input")
    .fill(code);
  await family.getByText("验证并进入", { exact: true }).click();
  await family.getByText("我的照护", { exact: true }).waitFor();
  await family.getByText("我很平安", { exact: true }).click();
  await family.locator(".safe-row").getByText(/本人签到/).first().waitFor();
  await family.getByText("平安守护", { exact: true }).click();
  await family.locator(".safe-grid .safe-ok").waitFor();
  await family
    .locator(".bottom-nav")
    .getByText("健康", { exact: true })
    .click();
  await family.getByText("长者近况", { exact: true }).waitFor();
  assert.equal(await family.getByText("126/80", { exact: true }).count(), 0);
  assert.equal(
    await family.getByText("内部测量备注", { exact: true }).count(),
    0,
  );
  assert.equal(await family.getByText("家属二维码").count(), 0);
  await click("刷新");
  await page.getByText("已绑定", { exact: true }).waitFor();
  assert.equal(await page.locator(".share-code").count(), 0);
  const h = readings[0];
  await req(
    "measurements/" + h.id,
    { ...h, resident: person.id, at: h.at.slice(0, 16), visible: true },
    "PUT",
    site,
  );
  await family.reload();
  await family.getByText("126/80", { exact: true }).first().waitFor();
  assert.equal(
    await family.getByText("内部测量备注", { exact: true }).count(),
    1,
  );
  for (const width of [320, 390, 430]) {
    await family.setViewportSize({ width, height: 844 });
    assert.ok(
      await family.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
      "family overflow",
    );
  }
  await family.screenshot({
    path: "preview/mini-family-live.png",
    fullPage: true,
  });

  await family
    .locator(".bottom-nav")
    .getByText("照护", { exact: true })
    .click();
  await family.getByText("预约服务", { exact: true }).click();
  await family
    .locator(".field")
    .filter({ has: family.getByText("服务项目", { exact: true }) })
    .locator("taro-picker-core")
    .click();
  await family.getByText("小程序关怀服务", { exact: true }).first().waitFor();
  assert.equal(await family.getByText("上门关怀", { exact: true }).count(), 0);
  await family
    .getByText("确定", { exact: true })
    .filter({ visible: true })
    .click();
  await family.getByText("查询可约工作人员", { exact: true }).click();
  await family
    .locator(".field")
    .filter({ has: family.getByText("可约工作人员", { exact: true }) })
    .locator("taro-picker-core")
    .click();
  await family
    .getByText("确定", { exact: true })
    .filter({ visible: true })
    .click();
  await family
    .locator(".field")
    .filter({ hasText: "服务地址" })
    .locator("input")
    .fill("测试花园2栋");
  await family.getByText("确认预约", { exact: true }).click();
  await family
    .locator(".visit-card")
    .getByText("小程序关怀服务", { exact: true })
    .waitFor();
  const after = await req("plan", null, "GET", site);
  assert.equal(after.visits.filter((v) => v.resident === person.id).length, 1);
  const worker = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  await worker.goto(base + "/app/");
  await worker
    .getByPlaceholder("工作人员账号")
    .locator("input")
    .fill("test.mini.worker");
  await worker
    .getByPlaceholder("登录密码")
    .locator("input")
    .fill("Community-test-2026");
  await worker.getByText("登录工作台", { exact: true }).click();
  await worker.getByText("负责长者", { exact: true }).waitFor();
  await worker
    .locator(".bottom-nav")
    .getByText("长者", { exact: true })
    .click();
  await worker.getByText("小程序测试长者", { exact: true }).click();
  await worker.getByText("联系与服务", { exact: true }).waitFor();
  assert.equal(
    (
      await worker.request.get(base + "/api/share/" + person.id, {
        headers: { "X-Community": String(site) },
      })
    ).status(),
    403,
  );
  assert.equal(await worker.getByText("家属二维码").count(), 0);
  assert.equal(await worker.getByText("最新监测", { exact: true }).count(), 0);
  assert.equal(
    (
      await worker.request.get(
        base + "/api/people/" + person.id + "/measurements",
        { headers: { "X-Community": String(site) } },
      )
    ).status(),
    403,
  );
  await family.getByText("日常提醒", { exact: true }).click();
  await family.getByText("新建提醒", { exact: true }).click();
  await family
    .locator(".field")
    .filter({ hasText: "提醒事项" })
    .locator("input")
    .fill("小程序晚间关怀");
  await family.getByText("保存", { exact: true }).click();
  await family.getByText("小程序晚间关怀", { exact: true }).waitFor();
  const token = share.url.split("#")[1];
  const signedOut = await family.request.post(base + "/api/family", {
    data: { token, mode: "logout" },
  });
  assert.equal(signedOut.status(), 200);
  assert.equal(
    (
      await family.request.post(base + "/api/family", { data: { token } })
    ).status(),
    401,
  );
  await family.reload();
  await family.getByText("验证并进入", { exact: true }).waitFor();
  assert.equal(
    await family.getByPlaceholder("粘贴工作人员提供的链接").locator("input").inputValue(),
    token,
  );
  assert.equal(await family.evaluate(() => localStorage.getItem("anyi_mini_session")), null);
  const replacement = await req(
    "devices",
    { resident: person.id, label: "重新授权测试" },
    "POST",
    site,
  );
  await family.getByPlaceholder("12 位授权码").locator("input").fill(replacement.code);
  await family.getByText("验证并进入", { exact: true }).click();
  await family.getByText("我的照护", { exact: true }).waitFor();
  await family.locator(".bottom-nav").getByText("健康", { exact: true }).click();
  await family.getByText("126/80", { exact: true }).first().waitFor();
  await click("停用二维码");
  await confirm();
  await page.getByText("生成专属邀请").waitFor();
  assert.equal((await req("share/" + person.id, null, "GET", site)).url, "");
  await family.reload();
  await family.getByText(/二维码已失效/).waitFor();
  assert.equal(await family.getByText("126/80", { exact: true }).count(), 0);

  // The deployed server has no GET route, and its POST omits the name.
  const sharePath = "share/" + person.id;
  let issued = 0;
  await page.route("**/api/" + sharePath, async (route) => {
    const method = route.request().method();
    if (method === "GET")
      return route.fulfill({
        status: 404,
        contentType: "text/plain",
        body: "404 page not found\n",
      });
    if (method !== "POST") return route.continue();
    issued++;
    const response = await route.fetch();
    const { url, devices, localOnly } = await response.json();
    return route.fulfill({ response, json: { url, devices, localOnly } });
  });
  await page.reload();
  const openCode = page.getByText("查看或生成二维码", { exact: true });
  await openCode.waitFor();
  assert.equal(issued, 0, "opening the page must not reactivate a stopped code");
  await openCode.click();
  await inviteImage.evaluate((img) => img.decode());
  await page.locator(".section-title").filter({ hasText: person.name }).waitFor();
  await fill("使用人", "旧版接口测试");
  await click("生成一次性授权码");
  await page.locator(".share-code").waitFor();
  await click("撤销");
  await confirm();
  await page.getByText("暂无授权设备").waitFor();
  assert.equal(issued, 1, "device changes must not issue another QR code");
  await click("停用二维码");
  await confirm();
  await openCode.waitFor();
  assert.equal((await req(sharePath, null, "GET", site)).url, "");
  // Simulate a revoked staff session while the protected page is open.
  await worker.context().clearCookies();
  await worker.reload();
  await worker.getByText("工作人员登录", { exact: true }).waitFor();
  assert.equal(await worker.locator(".bottom-nav").count(), 0);
  assert.equal(await worker.evaluate(() => localStorage.getItem("anyi_mini_session")), null);
  await worker.getByPlaceholder("工作人员账号").locator("input").fill("test.mini.worker");
  await worker.getByPlaceholder("登录密码").locator("input").fill("wrong-password");
  await worker.getByText("登录工作台", { exact: true }).click();
  await worker.locator(".error-box").waitFor();
  assert.equal(await worker.getByPlaceholder("工作人员账号").locator("input").inputValue(), "test.mini.worker");
  assert.equal(await worker.getByText("工作人员登录", { exact: true }).count(), 1);
  assert.deepEqual(errors, []);
  console.log(
    "Miniapp live login, profile, tags, record, measurement, family binding, sharing, revocation, mobile layout passed",
  );
} finally {
  await browser.close();
  server.close();
}
