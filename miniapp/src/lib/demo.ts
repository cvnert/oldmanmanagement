import Taro from "@tarojs/taro";
import type { Session, Person, Entry, Measure, Board } from "./types";
import { session, setSession, clearSession } from "./session";
import { today, time } from "./time";
type State = {
  people: (Person & { site: number })[];
  entries: Entry[];
  measurements: Measure[];
  visits: Board["visits"];
  events: Board["events"];
};
const sites = [
  { id: 1, name: "松柏社区", role: "staff" as const },
  { id: 2, name: "阳光社区", role: "staff" as const },
];
const user = { id: 1, name: "林社工" };
function initial(): State {
  const people = [
    [
      "张建国",
      "男",
      78,
      "松柏花园",
      "与配偶同住",
      "张女士（女儿）",
      "重点关注",
    ],
    ["李秀兰", "女", 82, "锦绣家园", "独居", "李先生（儿子）", "定期随访"],
    ["王德明", "男", 76, "阳光里", "与子女同住", "王女士（女儿）", "康复中"],
    ["陈淑芬", "女", 80, "长青苑", "独居", "陈先生（儿子）", "高龄"],
  ].map((a, i) => ({
    id: i + 1,
    name: String(a[0]),
    sex: String(a[1]),
    age: Number(a[2]),
    area: String(a[3]),
    living: String(a[4]),
    contact: String(a[5]),
    phone: "",
    registered: "2026-12-01",
    tags: [String(a[6])],
    site: i === 3 ? 2 : 1,
  }));
  const entries = Array.from({ length: 9 }, (_, i) => ({
    id: i + 1,
    resident: (i % 3) + 1,
    kind: i % 2 ? "问诊" : "走访",
    title: i % 2 ? "社区健康随访" : "上门关怀走访",
    body: "演示记录。了解近期生活起居和照护安排，记录本次反馈，约定下一次联系时间。",
    at: time(-i * 86400000 - 3600000),
    author: user.name,
    visible: i % 3 !== 1,
  }));
  const measurements = Array.from({ length: 8 }, (_, i) => ({
    id: i + 1,
    resident: 1,
    at: time(-i * 3 * 86400000 - 3600000),
    systolic: 128 + (i % 3) * 3,
    diastolic: 78 + (i % 3) * 2,
    glucose: 5.7 + (i % 2) * 0.2,
    timing: "空腹",
    pulse: 72 + (i % 3),
    weight: 65.2 + (i % 3) * 0.1,
    note: "演示数据，仅用于体验。",
    visible: i % 3 !== 1,
    author: user.name,
  }));
  return {
    people,
    entries,
    measurements,
    visits: [
      {
        id: 1,
        resident: 1,
        person: "张建国",
        worker: 1,
        caregiver: "林社工",
        service: 1,
        title: "上门关怀",
        starts: time(-3600000),
        ends: time(3600000),
        state: "待服务",
        address: "松柏花园 2 栋",
        note: "演示预约",
      },
      {
        id: 2,
        resident: 2,
        person: "李秀兰",
        worker: 1,
        caregiver: "林社工",
        service: 2,
        title: "健康随访",
        starts: today() + "T16:00",
        ends: today() + "T16:30",
        state: "待服务",
        address: "锦绣家园",
        note: "",
      },
    ],
    events: [
      {
        id: 1,
        resident: 1,
        person: "张建国",
        kind: "喝水",
        title: "记得喝水",
        note: "演示提醒",
        due: time(-1800000),
      },
      {
        id: 2,
        resident: 2,
        person: "李秀兰",
        kind: "用餐",
        title: "午餐提醒",
        note: "",
        due: today() + "T12:00",
      },
    ],
  };
}
let state: State | undefined;
const shares = new Map<
  number,
  { url: string; devices: { id: number; label: string; paired: boolean }[] }
>();
let deviceId = 0;
export function startDemo(mode: Session["mode"]) {
  clearSession();
  state = initial();
  shares.clear();
  setSession({
    mode,
    demo: true,
    ...(mode === "staff" ? { user, sites, site: 1 } : { token: "demo" }),
  });
}
const services = [
  {
    id: 1,
    name: "上门关怀",
    minutes: 30,
    description: "了解居家生活与照护情况",
    enabled: true,
  },
  {
    id: 2,
    name: "健康随访",
    minutes: 30,
    description: "记录近期健康和生活情况",
    enabled: true,
  },
];
export function demoRequest(path: string, method: string, body: any): any {
  const d = state || (state = initial()),
    s = session()!;
  const ids =
    s.mode === "family"
      ? [1]
      : d.people.filter((p) => p.site === s.site).map((p) => p.id);
  const share = /^share\/(\d+)$/.exec(path);
  if (share || path === "devices") {
    const resident = Number(share?.[1] ?? body.resident);
    if (s.mode !== "staff" || !ids.includes(resident))
      throw new Error("无权管理此二维码");
    if (share) {
      if (method === "DELETE") return shares.delete(resident);
      if (method === "POST" && !shares.has(resident))
        shares.set(resident, {
          url: "https://example.invalid/family#demo-" + Date.now(),
          devices: [],
        });
      return {
        name: d.people.find((p) => p.id === resident)?.name,
        url: "",
        devices: [],
        ...shares.get(resident),
        localOnly: true,
      };
    }
    const info = shares.get(resident);
    if (!info) throw new Error("请先生成二维码");
    if (body.id) {
      info.devices = info.devices.filter((d) => d.id !== body.id);
      return true;
    }
    const id = ++deviceId;
    info.devices = [...info.devices, { id, label: body.label, paired: false }];
    return { id, code: "DEMO" + String(id).padStart(8, "0") };
  }
  const allowed = (p: any) => ids.includes(p.resident);
  const p = d.people.find((p) => p.id === Number(body?.resident));
  const b: Board = {
    now: time(),
    people: d.people.filter((p) => ids.includes(p.id)),
    services,
    visits: d.visits.filter(allowed),
    events: d.events.filter(allowed),
    rules: [],
  };
  if (path === "family" && body?.mode === "logout") return true;
  if (path === "me") return { user, sites };
  if (path === "logout") return true;
  if (path === "data")
    return { people: b.people, entries: d.entries.filter(allowed) };
  if (path === "dashboard") {
    const trend = Array.from(
      { length: 30 },
      (_, i) =>
        d.entries.filter(
          (e) =>
            allowed(e) &&
            e.at.startsWith(time((i - 29) * 86400000).slice(0, 10)),
        ).length,
    );
    return {
      day: today(),
      people: b.people.length,
      pending:
        b.events.filter((e) => !e.completed).length +
        b.visits.filter((v) => v.state === "待服务").length,
      focus: b.people.filter((p) => p.tags.includes("重点关注")).length,
      measurements: d.measurements.filter(
        (m) => allowed(m) && m.at.startsWith(today()),
      ).length,
      trend,
      latest: d.entries.filter(allowed).slice(0, 4),
    };
  }
  if (path === "family" && !body.mode)
    return {
      community: "松柏社区",
      person: d.people[0],
      entries: d.entries.filter((e) => e.resident === 1 && e.visible),
      measurements: d.measurements.filter((e) => e.resident === 1 && e.visible),
    };
  if (
    (path === "plan" && method === "GET") ||
    (path === "family" && body.mode === "board")
  )
    return b;
  if (path === "available" || (path === "family" && body.mode === "available"))
    return [
      { id: 1, name: "林社工" },
      { id: 2, name: "陈社工" },
    ];
  if (/^people\/\d+\/measurements$/.test(path))
    return d.measurements.filter(
      (m) =>
        m.resident === Number(path.split("/")[1]) && ids.includes(m.resident),
    );
  if (path === "people" || (/^people\/\d+$/.test(path) && method === "PUT")) {
    const id = method === "PUT" ? Number(path.split("/")[1]) : Date.now();
    const old = d.people.find((p) => p.id === id);
    if (method === "PUT" && !ids.includes(id))
      throw new Error("没有此长者的操作权限");
    if (old) Object.assign(old, body);
    else d.people.unshift({ ...body, id, site: s.site });
    return { id };
  }
  if (path.startsWith("entries") || path.startsWith("measurements")) {
    if (!p || !ids.includes(p.id)) throw new Error("没有此长者的操作权限");
    const list = path.startsWith("entries") ? d.entries : d.measurements;
    const id = method === "PUT" ? Number(path.split("/")[1]) : Date.now();
    const old = list.find((m) => m.id === id);
    if (old) Object.assign(old, body);
    else (list as any[]).unshift({ ...body, id, author: user.name });
    return { id: body.resident };
  }
  if (path === "plan" || (path === "family" && body.mode === "change")) {
    const c = path === "family" ? body.command : body;
    if (!ids.includes(c.resident)) throw new Error("没有此长者的操作权限");
    if (c.action === "book") {
      d.visits.unshift({
        id: Date.now(),
        resident: c.resident,
        person: d.people.find((p) => p.id === c.resident)!.name,
        service: c.service,
        title: services.find((x) => x.id === c.service)!.name,
        worker: c.worker,
        caregiver: "林社工",
        starts: c.starts,
        ends: c.starts,
        state: "待服务",
        address: c.address,
        note: c.note,
      });
    } else if (["done", "later"].includes(c.action)) {
      const e = d.events.find((e) => e.id === c.id)!;
      if (e) {
        if (c.action === "done") e.completed = time();
        else e.snooze = time(600000);
      }
    } else if (c.action === "rule") {
      d.events.unshift({
        id: Date.now(),
        resident: c.resident,
        person: d.people.find((p) => p.id === c.resident)!.name,
        title: c.title,
        kind: c.kind,
        note: c.note,
        due: c.first + "T" + c.times[0],
      });
    } else {
      const v = d.visits.find((v) => v.id === c.id)!;
      v.state = (
        {
          start: "服务中",
          finish: "已完成",
          cancel: "已取消",
          absent: "已爽约",
        } as any
      )[c.action];
      if (c.action === "finish")
        d.entries.unshift({
          id: Date.now(),
          resident: v.resident,
          kind: "预约",
          title: v.title,
          body: c.reason,
          at: time(),
          author: user.name,
          visible: false,
        });
    }
    return { id: 1 };
  }
  throw new Error("演示模式暂不支持此操作");
}
