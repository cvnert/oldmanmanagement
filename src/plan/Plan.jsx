import { useState, useEffect, useRef } from "react";
import {
  App,
  Button,
  Empty,
  Select,
  Tag,
  Alert,
  Popconfirm,
  Input,
  Spin,
} from "antd";
import {
  Bell,
  CalendarPlus,
  CheckCircle2,
  Clock3,
  Cake,
  Pill,
  Dumbbell,
  CalendarDays,
  Settings2,
} from "lucide-react";
import dayjs from "dayjs";
import { api } from "../shared/api";
import Editor from "./Editors";
import Videos from "../care/Videos";
import "./plan.css";

const stamp = (t) => t?.slice(0, 16).replace("T", " ");
const minute = (t) => t.slice(11, 16);
const ms = (t) => Date.parse(t + "+08:00");
function Item({ icon: Icon = Bell, children, actions, highlight = false }) {
  return (
    <div className={"planItem" + (highlight ? " highlight" : "")}>
      <div className="planIcon">
        <Icon size={21} />
      </div>
      <div className="planBody">{children}</div>
      {actions && <div className="planActions">{actions}</div>}
    </div>
  );
}
export default function Plan({
  initialResident,
  admin,
  worker,
  user,
  token,
  onLock,
}) {
  const family = !!token;
  const [data, setData] = useState();
  const [tab, setTab] = useState("今日");
  const [filter, setFilter] = useState(initialResident);
  const [edit, setEdit] = useState();
  const [date, setDate] = useState("");
  const [error, setError] = useState("");
  const { message, notification } = App.useApp();
  const seen = useRef(new Set());
  const seq = useRef(0);
  async function request(mode, command) {
    try {
      if (family) return await api("family", "POST", { mode, token, command });
      if (mode === "board") return await api("plan");
      return await api(
        mode === "available" ? "available" : "plan",
        "POST",
        command,
      );
    } catch (e) {
      if (family && [401, 404].includes(e.status) && mode === "board")
        onLock(e);
      throw e;
    }
  }
  async function load() {
    const n = ++seq.current;
    try {
      const board = await request("board");
      if (n !== seq.current) return;
      setData(board);
      setError("");
    } catch (e) {
      if (n === seq.current) setError(e.message);
    }
  }
  useEffect(() => {
    load();
    const tick = () => {
      if (!document.hidden) load();
    };
    const timer = setInterval(tick, 20000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => {
      ++seq.current;
      clearInterval(timer);
      window.removeEventListener("focus", tick);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  async function save(body) {
    await request("change", body);
    message.success(body.action === "book" ? "预约成功" : "已保存");
    await load();
  }
  function act(action, row) {
    save({ action, id: row.id, resident: row.resident, due: row.due }).catch(
      (e) => message.error(e.message),
    );
  }
  function open(action, title, row) {
    setEdit({ action, title, row });
  }
  const today = data?.now.slice(0, 10);
  const now = data ? ms(data.now) : 0;
  const due = (e) => !e.completed && ms(e.snooze || e.due) <= now;
  const upcoming = (v) =>
    v.state === "待服务" && ms(v.starts) - now <= 1800000 && ms(v.ends) > now;
  useEffect(() => {
    if (!data || document.hidden) return;
    const alerts = [
      ...data.events
        .filter((e) => due(e) && (e.snooze || e.due).startsWith(today))
        .map((e) => [
          e.id + "-" + (e.snooze || e.due),
          e.person + " · " + e.title,
        ]),
      ...data.visits
        .filter(upcoming)
        .map((v) => [
          "visit" + v.id + v.starts,
          v.person + " · " + minute(v.starts) + " " + v.title,
        ]),
    ].filter(([id]) => !seen.current.has(id));
    if (!alerts.length) return;
    alerts.forEach(([id]) => seen.current.add(id));
    notification.info({
      title: "照护提醒",
      description:
        alerts[0][1] +
        (alerts.length > 1 ? " 等 " + alerts.length + " 项" : ""),
      placement: "top",
      duration: 7,
    });
  }, [data]);
  if (!data)
    return (
      <div className="empty">
        {error ? <Button onClick={load}>{error} · 重试</Button> : <Spin />}
      </div>
    );
  const matches = (x) => !filter || x.resident === filter;
  const events = data.events.filter(matches);
  const visits = data.visits.filter(matches);
  const pending = events.filter((e) => due(e));
  const todayEvents = events
    .filter((e) => e.due.startsWith(today) || e.snooze?.startsWith(today))
    .sort(
      (a, b) =>
        Number(!!a.completed) - Number(!!b.completed) ||
        ms(a.snooze || a.due) - ms(b.snooze || b.due),
    );
  const todayVisits = visits.filter(
    (v) => v.starts.startsWith(today) || v.state === "服务中" || upcoming(v),
  );
  const person = filter || (data.people.length === 1 ? data.people[0].id : 0);
  const tabs = [
    "今日",
    "预约",
    "提醒",
    "历史",
    ...(worker ? ["长者", "长者风采"] : []),
    ...(admin ? ["服务与工作人员"] : []),
  ];
  function event(e) {
    const ready = due(e);
    return (
      <Item
        key={e.id + e.due}
        icon={
          e.completed
            ? CheckCircle2
            : { 吃药: Pill, 锻炼: Dumbbell, 生日: Cake }[e.kind] || Bell
        }
        highlight={ready}
        actions={
          ready && (
            <>
              <Button onClick={() => act("later", e)}>10 分钟后</Button>
              <Popconfirm
                title={"确认已完成「" + e.title + "」？"}
                onConfirm={() => act("done", e)}
              >
                <Button type="primary">
                  {e.kind === "吃药" && family ? "已服药" : "确认完成"}
                </Button>
              </Popconfirm>
            </>
          )
        }
      >
        <small>
          {e.due.startsWith(today) ? minute(e.due) : stamp(e.due)} · {e.kind}{" "}
          {!family && " · " + e.person}
        </small>
        <h3>{e.title}</h3>
        {e.note && <p>{e.note}</p>}
        {e.completed ? (
          <p>
            已完成 · {e.confirmed_by} · {stamp(e.completed)}
          </p>
        ) : e.snooze && !ready ? (
          <p>延至 {stamp(e.snooze)}</p>
        ) : (
          ready && <Tag color="orange">待确认</Tag>
        )}
      </Item>
    );
  }
  function visit(v) {
    const waiting = v.state === "待服务";
    const arrived = ms(v.starts) <= now;
    return (
      <Item
        key={v.id}
        icon={CalendarDays}
        highlight={upcoming(v)}
        actions={
          <>
            {waiting && (
              <>
                <Button onClick={() => open("book", "调整预约", v)}>
                  改期
                </Button>
                <Button onClick={() => open("cancel", "取消预约", v)}>
                  取消预约
                </Button>
                {!family && arrived && (
                  <>
                    <Button onClick={() => open("absent", "标记爽约", v)}>
                      爽约
                    </Button>
                    <Button type="primary" onClick={() => act("start", v)}>
                      开始服务
                    </Button>
                  </>
                )}
              </>
            )}
            {!family && v.state === "服务中" && (
              <Button
                type="primary"
                onClick={() => open("finish", "完成服务", v)}
              >
                完成服务
              </Button>
            )}
          </>
        }
      >
        <small>
          {stamp(v.starts)} – {minute(v.ends)}
        </small>
        <h3>
          {v.title}{" "}
          <Tag
            color={waiting ? "cyan" : v.state === "服务中" ? "blue" : "default"}
          >
            {v.state}
          </Tag>
        </h3>
        <p>
          {v.person} · 工作人员 {v.caregiver} · {v.address}
        </p>
        {v.note && <p>{v.note}</p>}
        {v.history && (
          <details>
            <summary>变更记录</summary>
            {v.history.map((h, i) => (
              <p key={i}>
                {stamp(h.at)} {h.actor} · {h.action} · {stamp(h.start)}{" "}
                {h.worker} {h.reason}
              </p>
            ))}
          </details>
        )}
      </Item>
    );
  }
  function list(rows, render, empty) {
    return rows.length ? (
      rows.map(render)
    ) : (
      <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={empty} />
    );
  }
  const addReminder = (
    <Button
      icon={<Bell size={17} />}
      disabled={!data.people.length}
      onClick={() => open("rule", "新建提醒")}
    >
      新建提醒
    </Button>
  );
  const addVisit = (
    <Button
      type="primary"
      icon={<CalendarPlus size={18} />}
      disabled={!data.people.length}
      onClick={() => open("book", "预约服务")}
    >
      预约服务
    </Button>
  );
  return (
    <section className={"plan" + (family ? " personal" : " wrap")}>
      {error && <Alert type="error" title={error} />}
      <div className="planHero">
        <div>
          <small>
            {today} · 北京时间 {minute(data.now)}
          </small>
          <h2>
            {family
              ? data.people[0]?.name + "，您好"
              : worker
                ? user.name + "的工作台"
                : "照护安排"}
          </h2>
          <p>
            今日 {todayEvents.length} 项提醒 · {todayVisits.length} 项服务
          </p>
        </div>
        <div className="planActions">
          {addReminder}
          {addVisit}
        </div>
      </div>
      <div className="planStrip">
        <div className="planTabs">
          {tabs.map((t) => (
            <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)}>
              {t}
              {t === "今日" && pending.some((e) => e.due.startsWith(today)) && (
                <i />
              )}
            </button>
          ))}
        </div>
        {!family && tab !== "服务与工作人员" && (
          <Select
            allowClear
            showSearch={{ optionFilterProp: "label" }}
            placeholder={tab === "长者风采" ? "选择长者" : "全部长者"}
            value={filter}
            onChange={setFilter}
            options={data.people.map((p) => ({
              value: p.id,
              label: p.name + " · " + p.area,
            }))}
          />
        )}
      </div>
      <div className="planPanel">
        {worker &&
          tab === "长者风采" &&
          (data.people.some((p) => p.id === person) ? (
            <Videos
              key={person}
              person={data.people.find((p) => p.id === person)}
              people={data.people}
            />
          ) : (
            <Empty description="请先选择一位长者，查看或上传视频" />
          ))}
        {tab === "今日" && (
          <>
            {list(todayEvents, event, "今天暂无提醒")}
            <h3 className="planSub">今日服务</h3>
            {list(todayVisits, visit, "今天暂无预约")}
            {pending.some((e) => !e.due.startsWith(today)) && (
              <Button type="link" onClick={() => setTab("历史")}>
                查看近期未确认提醒
              </Button>
            )}
          </>
        )}
        {tab === "预约" && (
          <>
            <div className="planLine">
              <h3>服务日历</h3>
              <Input
                aria-label="筛选预约日期"
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
              {date && <Button onClick={() => setDate("")}>全部</Button>}
            </div>
            <div className="visitWeek">
              {Array.from({ length: 7 }, (_, i) => {
                const d = dayjs(date || today)
                  .startOf("week")
                  .add(i, "day");
                const key = d.format("YYYY-MM-DD");
                const count = visits.filter(
                  (v) =>
                    v.starts.startsWith(key) &&
                    !["已取消", "已爽约"].includes(v.state),
                ).length;
                return (
                  <button
                    key={key}
                    aria-label={key}
                    aria-pressed={date === key}
                    onClick={() => setDate(date === key ? "" : key)}
                  >
                    <small>{key === today ? "今天" : d.format("dd")}</small>
                    <b>{d.format("D")}</b>
                    <small>{count ? count + " 单" : "—"}</small>
                  </button>
                );
              })}
            </div>
            {list(
              visits.filter((v) =>
                date
                  ? v.starts.startsWith(date)
                  : ["待服务", "服务中"].includes(v.state),
              ),
              visit,
              "暂无预约",
            )}
            <p>预约成功后立即生效，开始前 30 分钟会在本页提醒。</p>
          </>
        )}
        {tab === "提醒" &&
          list(
            data.rules.filter(matches),
            (r) => (
              <Item
                key={r.id}
                actions={
                  r.editable && (
                    <>
                      <Button onClick={() => open("rule", "编辑提醒", r)}>
                        编辑
                      </Button>
                      <Button
                        onClick={() => act(r.active ? "pause" : "resume", r)}
                      >
                        {r.active ? "暂停" : "恢复"}
                      </Button>
                      <Popconfirm
                        title="结束此提醒？已完成记录会保留。"
                        onConfirm={() => act("remove", r)}
                      >
                        <Button danger>结束</Button>
                      </Popconfirm>
                    </>
                  )
                }
              >
                <small>
                  {r.person} · {r.kind} · {r.active ? r.frequency : "已暂停"}
                </small>
                <h3>{r.title}</h3>
                <p>
                  {r.times.join("、")} · {r.first_day}
                  {r.last_day && " 至 " + r.last_day}
                </p>
                <p>{r.note}</p>
              </Item>
            ),
            "暂无提醒规则",
          )}
        {tab === "历史" && (
          <>
            <h3>已完成及近七天未确认的提醒</h3>
            {list(
              events.filter((e) => e.completed || due(e)),
              event,
              "暂无历史提醒",
            )}
            <h3 className="planSub">历史预约</h3>
            {list(
              visits
                .filter((v) => !["待服务", "服务中"].includes(v.state))
                .reverse(),
              visit,
              "暂无历史预约",
            )}
          </>
        )}
        {tab === "长者" &&
          list(
            data.people.filter((p) => !filter || p.id === filter),
            (p) => (
              <Item
                key={p.id}
                actions={
                  <Button
                    onClick={() => {
                      setFilter(p.id);
                      setTab("今日");
                    }}
                  >
                    查看安排
                  </Button>
                }
              >
                <h3>
                  {p.name} · {p.area}
                </h3>
                <p>
                  {p.contact} {p.phone}
                </p>
              </Item>
            ),
            "请联系管理员分配长者",
          )}
        {tab === "服务与工作人员" && admin && (
          <>
            <div className="planLine">
              <h3>服务项目</h3>
              <Button onClick={() => open("service", "新增服务")}>
                新增服务
              </Button>
            </div>
            {list(
              data.services,
              (s) => (
                <Item
                  key={s.id}
                  icon={Clock3}
                  actions={
                    <Button onClick={() => open("service", "编辑服务", s)}>
                      编辑
                    </Button>
                  }
                >
                  <h3>
                    {s.name} · {s.minutes} 分钟
                  </h3>
                  <p>
                    {s.enabled ? "开放预约" : "已停用"} · {s.description}
                  </p>
                </Item>
              ),
              "先创建社区服务项目",
            )}
            <h3 className="planSub">工作人员与排班</h3>
            {list(
              data.workers,
              (w) => (
                <Item
                  key={w.id}
                  icon={Settings2}
                  actions={
                    <>
                      {w.config && (
                        <Popconfirm
                          title="取消排班并恢复普通工作人员权限？"
                          description="请先处理未完成预约。恢复后该账号可以管理本社区全部长者档案。"
                          onConfirm={() =>
                            save({ action: "unassign", worker: w.id }).catch(
                              (e) => message.error(e.message),
                            )
                          }
                        >
                          <Button>取消排班</Button>
                        </Popconfirm>
                      )}
                      <Button
                        onClick={() =>
                          open("worker", w.name + " · 工作人员设置", w)
                        }
                      >
                        {w.config ? "配置排班" : "启用排班"}
                      </Button>
                    </>
                  }
                >
                  <h3>
                    {w.name} · {w.username}
                  </h3>
                  <p>
                    {!w.config
                      ? "未启用排班"
                      : w.config.enabled
                        ? "接单中 · " + w.config.services.length + " 项服务"
                        : "暂停接单"}
                  </p>
                </Item>
              ),
              "请先在系统管理创建工作人员账号",
            )}
          </>
        )}
      </div>
      {family && (
        <p className="planTip">
          打开页面才能收到站内提醒。未确认不代表未服药。
        </p>
      )}
      {edit && (
        <Editor
          {...{ edit, save, data, request, person }}
          close={() => setEdit(null)}
        />
      )}
    </section>
  );
}
