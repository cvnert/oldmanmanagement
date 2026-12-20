import assert from "node:assert/strict";

function client() {
  let cookie = "";
  return async function request(
    site,
    path,
    body,
    status = 200,
    method = body ? "POST" : "GET",
  ) {
    const res = await fetch(process.argv[2] + "/api/" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Community": String(site),
        cookie,
      },
      body: body && JSON.stringify(body),
    });
    if (res.headers.has("set-cookie"))
      cookie = res.headers.get("set-cookie").split(";")[0];
    const result = await res.json();
    assert.equal(res.status, status, path + " " + (result.error || ""));
    return result;
  };
}

export async function grants() {
  const root = client(),
    multi = client(),
    manager = client();
  const password = "Community-test-2026";
  await root(0, "data", null, 401);
  await root(0, "login", { username: "test.root", password });
  const { sites } = await root(0, "me");
  const a = sites[0].id;
  const { id: b } = await root(a, "sites", { name: "测试乙社区" });
  const { id: c } = await root(a, "sites", { name: "测试丙社区" });
  const account = {
    name: "跨社区人员",
    username: "test.multi",
    password,
    enabled: true,
    grants: { [a]: "staff", [b]: "admin" },
  };
  const { id } = await root(a, "accounts", account);
  await root(a, "accounts", {
    ...account,
    name: "甲管理员",
    username: "test.manager",
    grants: { [a]: "admin" },
  });
  await multi(0, "login", { username: account.username, password });
  await manager(0, "login", { username: "test.manager", password });
  assert.deepEqual(
    (await multi(0, "me")).sites.map((s) => s.role),
    ["staff", "admin"],
  );
  await multi(c, "data", null, 403);
  const sheet = {
    format: "text",
    text: "导入甲\t女\t72\t甲小区\n导入甲\t女\t72\t甲小区\n错行\t男\t200\t甲小区",
  };
  await multi(c, "people/preview", sheet, 403);
  const batch = await multi(a, "people/preview", sheet);
  assert.equal(batch[0].issue, "");
  assert.equal(batch[1].issue, "名单内疑似重复");
  assert.ok(batch[2].issue);
  const imported = { site: a, rows: batch.slice(0, 2) };
  await multi(c, "people/import", imported, 403);
  await multi(b, "people/import", imported, 409);
  await multi(a, "people/import", { site: a, rows: batch }, 400);
  assert.equal((await multi(a, "people/import", imported)).added, 1);
  assert.equal((await multi(a, "people/import", imported)).added, 0);
  assert.equal(
    (await multi(a, "people/preview", sheet))[0].issue,
    "本社区疑似已有档案",
  );
  assert.equal((await multi(b, "people/preview", sheet))[0].issue, "");
  await multi(a, "accounts", null, 403);
  await multi(b, "accounts");
  await manager(a, "accounts/" + id, account, 403, "PUT");
  await manager(b, "accounts", null, 403);
  await manager(a, "sites/import", { names: ["无权限社区"] }, 403);
  await multi(a, "sites/preview", { format: "text", text: "无权限社区" }, 403);
  const names = ["批量测试社区", "批量测试社区", "测试乙社区"];
  const preview = await root(a, "sites/preview", {
    format: "text",
    text: names.join("\n"),
  });
  assert.deepEqual(
    preview.map((x) => x.issue),
    ["", "名单内重复", "社区已存在"],
  );
  assert.equal(
    (await root(a, "me")).sites.some((x) => x.name === names[0]),
    false,
  );
  await root(a, "sites/import", { names: [names[0], " "] }, 400);
  assert.deepEqual(await root(a, "sites/import", { names }), {
    added: 1,
    skipped: 2,
  });
  assert.deepEqual(await root(a, "sites/import", { names }), {
    added: 0,
    skipped: 3,
  });
  assert.equal(
    (await root(a, "me")).sites.filter((x) => x.name === names[0]).length,
    1,
  );
  assert.equal(
    (await multi(a, "me")).sites.some((x) => x.name === names[0]),
    false,
  );
  const profile = {
    name: "测试乙长者",
    age: 75,
    sex: "男",
    living: "未登记",
    area: "测试小区",
    registered: "2025-01-01",
  };
  const { id: person } = await multi(b, "people", profile);
  assert.equal((await multi(b, "data")).people.length, 1);
  assert.equal(
    (await multi(a, "data")).people.some((p) => p.id === person),
    false,
  );
  await multi(a, "people/" + person, profile, 404, "PUT");
  const monitoring = {
    resident: person,
    at: "2025-01-02T10:01",
    systolic: 121,
    diastolic: 79,
    pulse: 68,
    glucose: 5.6,
    timing: "空腹",
    weight: 65.1,
  };
  await multi(b, "measurements", { ...monitoring, diastolic: null }, 400);
  await multi(b, "measurements", { ...monitoring, timing: "" }, 400);
  await multi(
    b,
    "measurements",
    { ...monitoring, at: "2999-01-01T10:00" },
    400,
  );
  await multi(a, "measurements", monitoring, 404);
  const measurement = await multi(b, "measurements", monitoring);
  await multi(a, "people/" + person + "/measurements", null, 404);
  await multi(a, "measurements/" + measurement.id, monitoring, 404, "PUT");
  const [reading] = await multi(b, "people/" + person + "/measurements");
  assert.equal(reading.weight, 65.1);
  assert.equal(reading.visible, false);
  assert.equal((await multi(b, "dashboard")).people, 1);
  assert.equal((await multi(b, "dashboard?scope=all")).sites, 2);
  await multi(a, "share/" + person, {}, 404);
  await multi(a, "share/" + person, {}, 404, "DELETE");
  const record = {
    resident: person,
    kind: "走访",
    title: "上门",
    at: "2025-01-02T10:00",
    author: "其他人",
    body: "测试记录",
  };
  await multi(a, "entries", record, 404);
  await multi(b, "entries", record);
  const [entry] = (await multi(b, "data")).entries;
  assert.equal(entry.author, account.name);
  await multi(a, "entries/" + entry.id, record, 404, "PUT");
  await manager(a, "members/" + id, {}, 200, "DELETE");
  await multi(a, "data", null, 403);
  assert.equal((await multi(b, "dashboard?scope=all")).sites, 1);
  await multi(b, "data");
  await manager(a, "members", { username: account.username });
  await multi(a, "data");
  await root(
    a,
    "accounts/" + id,
    { ...account, enabled: false, password: "" },
    200,
    "PUT",
  );
  await multi(b, "data", null, 401);
  await multi(0, "login", { username: account.username, password }, 401);
  assert.ok((await root(a, "audit")).some((x) => x.action === "移出工作人员"));
  await manager(
    a,
    "password",
    { old: password, password: "Changed-password123" },
    200,
    "PUT",
  );
  await manager(0, "me", null, 401);
}
