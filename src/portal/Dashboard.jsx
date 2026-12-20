import { useState, useEffect } from "react";
import { Segmented, Button, Empty, Alert, Spin } from "antd";
import {
  Users,
  ClipboardCheck,
  CalendarClock,
  Star,
  HeartPulse,
  RefreshCw,
  ChevronRight,
} from "lucide-react";
import dayjs from "dayjs";
import Trend from "../shared/Trend";
import { kinds } from "../shared/care";
import { api } from "../shared/api";
import "./dashboard.css";

function Distribution({ counts, total }) {
  const colors = ["#058774", "#5387d3", "#e8a449", "#71bfaa", "#9178bf"];
  let n = 0;
  const arcs = kinds.map((kind, i) => {
    const start = n;
    n += ((counts[kind] || 0) * 100) / (total || 1);
    return colors[i] + " " + start + "% " + n + "%";
  });
  return (
    <div className="distribution">
      <div
        className="ring"
        style={{
          background: total
            ? "conic-gradient(" + arcs.join(",") + ")"
            : "#edf2f2",
        }}
      >
        <div>
          <b>{total}</b>服务人次
        </div>
      </div>
      <div>
        {kinds.map((k, i) => (
          <div key={k} className="kindStat">
            <i style={{ background: colors[i] }} />
            {k}
            <strong>{counts[k] || 0}</strong>
            <span>
              {total ? Math.round((100 * (counts[k] || 0)) / total) : 0}%
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export default function Dashboard({ site, multi, go }) {
  const [scope, setScope] = useState("当前社区");
  const [data, setData] = useState();
  const [version, refresh] = useState(0);
  const [error, setError] = useState("");
  const all = scope === "跨社区汇总";
  useEffect(() => {
    let live = true,
      seq = 0;
    setData(undefined);
    async function load() {
      const request = ++seq;
      try {
        const next = await api("dashboard" + (all ? "?scope=all" : ""));
        if (live && request === seq) {
          setData(next);
          setError("");
        }
      } catch (e) {
        if (live && request === seq) setError(e.message);
      }
    }
    load();
    const interval = setInterval(load, 60000);
    window.addEventListener("focus", load);
    return () => {
      live = false;
      clearInterval(interval);
      window.removeEventListener("focus", load);
    };
  }, [all, version]);
  if (error)
    return (
      <main className="wrap dashboard">
        <Alert
          type="error"
          title={error}
          action={
            <Button
              onClick={() => {
                setError("");
                refresh((v) => v + 1);
              }}
            >
              重试
            </Button>
          }
        />
      </main>
    );
  if (!data)
    return (
      <div className="empty">
        <Spin />
      </div>
    );
  const day = dayjs(data.day);
  const points = data.trend.map((n, i) => ({
    time: i,
    label: day.subtract(29 - i, "day").format("YYYY-MM-DD"),
    values: [n],
  }));
  const total = data.trend.reduce((a, b) => a + b, 0);
  const stats = [
    [Users, "在册长者", data.people, "人"],
    [ClipboardCheck, "今日服务", data.trend.at(-1), "次"],
    [CalendarClock, "今日待办", data.pending, "项"],
    [HeartPulse, "今日监测", data.measurements, "次"],
    [Star, "重点关注", data.focus, "人"],
  ];
  return (
    <main className="wrap dashboard">
      <div className="between dashTitle">
        <div>
          <h1>社区工作台</h1>
          <p>
            {all ? data.sites + " 个可查看档案的社区" : site.name}{" · "}
            {day.format("M月D日 dddd")}
          </p>
        </div>
        <div className="row">
          {multi && (
            <Segmented
              value={scope}
              options={["当前社区", "跨社区汇总"]}
              onChange={(value) => {
                if (value !== scope) {
                  setData(null);
                  setScope(value);
                }
              }}
            />
          )}
          <Button
            aria-label="刷新工作台"
            icon={<RefreshCw size={16} />}
            onClick={() => refresh((v) => v + 1)}
          />
        </div>
      </div>
      <div className="dashStats">
        {stats.map(([Icon, label, value, unit]) => (
          <div key={label} className="panel">
            <div>
              <span>{label}</span>
              <div>
                <b>{value}</b> {unit}
              </div>
            </div>
            <i>
              <Icon />
            </i>
          </div>
        ))}
      </div>
      <div className="dashGrid">
        <section className="panel">
          <h2>
            服务趋势 <small>近 30 天</small>
          </h2>
          <Trend points={points} labels={["服务"]} unit="次" fromZero />
        </section>
        <section className="panel">
          <h2>
            服务类型 <small>近 30 天</small>
          </h2>
          <Distribution total={total} counts={data.kinds} />
        </section>
        {[true, false].map((task) => (
          <section className="panel" key={String(task)}>
            <div className="between">
              <h2>
                {task ? "今日待办" : "最近服务"}
                <small>{task ? "提醒与预约" : "近 30 天"}</small>
              </h2>
              {!all && (
                <Button
                  type="link"
                  onClick={() => go(task ? "提醒预约" : "服务记录")}
                >
                  查看全部
                </Button>
              )}
            </div>
            {!(task ? data.tasks : data.latest).length && (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={task ? "今天暂无待办" : "近 30 天暂无服务记录"}
              />
            )}
            {(task ? data.tasks : data.latest).map((r, i) => (
              <button
                key={i}
                className="dashRow"
                onClick={() =>
                  go(task ? "提醒预约" : "长者档案", r.resident, r.site)
                }
              >
                <time>
                  {task
                    ? r.due.slice(11, 16)
                    : r.at.slice(5, 16).replace("T", " ")}
                </time>
                <div>
                  <b>{r.name}</b>　{r.title}
                  <p>
                    {[all && r.community, r.author].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <span>{task ? r.state : r.kind}</span>
                <ChevronRight size={15} />
              </button>
            ))}
          </section>
        ))}
      </div>
    </main>
  );
}
