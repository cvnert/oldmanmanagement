import assert from "node:assert/strict";

export async function familySafety(page, phone) {
  const token = new URL(phone.url()).hash.slice(1);
  const endpoint = new URL("/api/", page.url()).href;
  const community = await page.evaluate(() => sessionStorage.getItem("community"));
  const staff = async (path, body) => {
    const response = await page.request.fetch(endpoint + path, {
      method: body ? "POST" : "GET",
      headers: { "X-Community": community || "0" },
      ...(body ? { data: body } : {}),
    });
    assert.equal(response.status(), 200);
    return response.json();
  };
  const card = phone.locator(".familySafety");
  await card.getByText("社区尚未为该长者开启每日平安签到").waitFor();
  assert.equal(await card.getByRole("button", { name: "我很平安" }).count(), 0);
  const rows = await staff("safety");
  const row = rows.find(row => row.name === "测试长者");
  assert.ok(row?.devices?.length);
  const settings = { resident: row.id, enabled: true, deadline: "00:00", personal: 0 };
  await staff("safety", settings);
  await phone.reload();
  await card.getByRole("button", { name: "家属代确认平安" }).click();
  await phone.getByText("请确认已联系长者，了解其当前情况。").waitFor();
  await phone.getByRole("button", { name: "取消", exact: true }).click();
  assert.equal((await staff("safety")).find(x => x.id === row.id).checked, null);

  settings.personal = row.devices[0].id;
  await staff("safety", { ...settings, pause: "2099-01-01" });
  await card.getByRole("button", { name: "刷新", exact: true }).click();
  await card.getByText("签到已暂停", { exact: true }).waitFor();
  assert.equal(await card.getByRole("button", { name: "我很平安" }).count(), 0);
  await staff("safety", settings);
  await card.getByRole("button", { name: "刷新", exact: true }).click();
  await card.getByRole("button", { name: "我很平安" }).waitFor();
  await card.getByRole("button", { name: "我很平安" }).click();
  await card.getByRole("status").getByText(/今日已记录 · 本人签到/).waitFor();
  assert.equal(await card.getByRole("button", { name: "我很平安" }).count(), 0);
  const confirmed = (await staff("safety")).find(x => x.id === row.id);
  assert.equal(confirmed.status, "本人签到");
  assert.ok(confirmed.checked);
  const repeat = await phone.request.post(endpoint + "family", {
    data: { token, mode: "checkin", safety: { day: confirmed.day } },
  });
  assert.equal(repeat.status(), 409);
  await card.getByRole("button", { name: "查看签到月历" }).click();
  const date = card.getByRole("button", { name: new RegExp(confirmed.day + " 本人签到") });
  await date.click();
  await card.getByText(confirmed.day + " · 本人签到 · " + confirmed.checked).waitFor();
  await card.getByRole("button", { name: "查看上月" }).click();
  await card.getByRole("button", { name: "返回本月" }).click();
  for (const width of [320, 390, 768]) {
    await phone.setViewportSize({ width, height: 844 });
    assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth), width);
  }
  await phone.setViewportSize({ width: 390, height: 844 });
  if (process.env.ANYI_PREVIEW) await phone.screenshot({ path: "preview/family-safety.png", fullPage: false });
  const failSafety = route => route.request().postDataJSON()?.mode === "safety"
    ? route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "签到服务暂时不可用" }) })
    : route.continue();
  await phone.route("**/api/family", failSafety);
  await card.getByRole("button", { name: "刷新", exact: true }).click();
  await card.getByText("签到服务暂时不可用", { exact: true }).waitFor();
  await phone.unroute("**/api/family", failSafety);
  await phone.reload();
  await card.getByRole("status").getByText(/今日已记录 · 本人签到/).waitFor();
}
