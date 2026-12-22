import { useEffect, useRef, useState } from "react";
import { Alert, App, Button, Card, Popconfirm, Spin, Tag } from "antd";
import { CheckCircle2, ShieldCheck } from "lucide-react";
import dayjs from "dayjs";
import { api } from "../shared/api";
import "./safety.css";

const pending = ["待签到", "超时待核实", "跟进中"];

function History({ row }) {
  const [previous, setPrevious] = useState(false);
  const [selected, select] = useState("");
  const month = dayjs(row.day).startOf("month").subtract(previous ? 1 : 0, "month");
  const history = new Map(row.history.map((entry) => [entry.day, entry]));
  const detail = history.get(selected);
  return (
    <div className="familySafetyHistory">
      <div className="between">
        <strong>{month.format("YYYY年M月")}</strong>
        <Button size="small" onClick={() => { setPrevious(!previous); select(""); }}>
          {previous ? "返回本月" : "查看上月"}
        </Button>
      </div>
      <div className="familySafetyCalendar" aria-label="签到月历">
        {Array.from("日一二三四五六").map((label) => <span key={label}>{label}</span>)}
        {Array.from({ length: month.day() }, (_, i) => <span key={"empty" + i} />)}
        {Array.from({ length: month.daysInMonth() }, (_, i) => {
          const date = month.date(i + 1).format("YYYY-MM-DD");
          const entry = history.get(date);
          return (
            <button
              key={date}
              className={entry?.checked ? "confirmed" : ""}
              disabled={!entry}
              aria-label={date + " " + (entry ? entry.status + " " + (entry.checked || "") : "暂无记录")}
              aria-pressed={selected === date}
              onClick={() => select(date)}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
      <p className="familySafetyHint" aria-live="polite">
        {detail ? `${detail.day} · ${detail.status}${detail.checked ? " · " + detail.checked : ""}` : "绿色表示已确认，点日期查看签到情况"}
      </p>
    </div>
  );
}

export default function Safety({ token, onLock }) {
  const [row, setRow] = useState();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [expanded, expand] = useState(false);
  const sequence = useRef(0);
  const submitting = useRef(false);
  const lock = useRef(onLock);
  lock.current = onLock;
  const { message } = App.useApp();
  const request = (mode, safety) => api("family", "POST", { token, mode, safety });
  async function load() {
    const current = ++sequence.current;
    try {
      const rows = await request("safety");
      if (sequence.current !== current) return;
      setRow(rows[0]);
      setError(rows.length ? "" : "暂未找到签到信息，请联系社区工作人员");
    } catch (e) {
      if (sequence.current !== current) return;
      if ([401, 404].includes(e.status)) lock.current(e);
      else setError(e.message);
    }
  }
  useEffect(() => {
    load();
    const refresh = () => { if (!document.hidden) load(); };
    const timer = setInterval(refresh, 30000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      sequence.current++;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [token]);
  async function checkIn() {
    if (submitting.current || !row?.enabled || !pending.includes(row.status)) return;
    submitting.current = true;
    setBusy(true);
    try {
      await request("checkin", { day: row.day });
      message.success(row.personal ? "今日平安签到已记录" : "今日家属确认已记录");
      await load();
    } catch (e) {
      if ([401, 404].includes(e.status)) lock.current(e);
      else {
        message.error(e.message);
        await load();
      }
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }
  const canCheck = row?.enabled && pending.includes(row.status);
  const button = (
    <Button block type="primary" size="large" loading={busy} disabled={!!error} onClick={row?.personal ? checkIn : undefined}>
      {row?.personal ? "我很平安" : "家属代确认平安"}
    </Button>
  );
  return (
    <Card
      className="familySafety"
      title={<span className="familySafetyTitle"><ShieldCheck size={20} />平安守护</span>}
      extra={<Button type="link" size="small" onClick={load}>刷新</Button>}
    >
      {error && <Alert type="warning" title={error} showIcon />}
      {!row && !error && <Spin aria-label="正在加载签到信息" />}
      {row && (
        <>
          <div className="familySafetyToday">
            <strong>每日平安签到</strong>
            <Tag color={row.checked ? "green" : row.status === "超时待核实" ? "orange" : "default"}>{row.status}</Tag>
          </div>
          <p className="familySafetyHint">{row.day} · 北京时间</p>
          {!row.enabled ? (
            <Alert type="info" title="社区尚未为该长者开启每日平安签到" description="请联系社区工作人员在长者档案的「平安设置」中开启。" />
          ) : row.status === "暂停" ? (
            <Alert type="info" title="签到已暂停" description={row.pause ? `暂停至 ${row.pause}（含当天）` : "请联系社区工作人员了解恢复时间"} />
          ) : row.checked ? (
            <div className="familySafetyDone" role="status"><CheckCircle2 size={21} />今日已记录 · {row.status} · {row.checked}</div>
          ) : canCheck ? (
            <>
              <p className="familySafetyHint">每日 {row.deadline} 前确认平安{row.status === "超时待核实" ? "，今天仍可补签" : ""}</p>
              {row.personal ? button : (
                <Popconfirm title="确认长者平安" description="请确认已联系长者，了解其当前情况。" onConfirm={checkIn} okText="确认平安" cancelText="取消" disabled={busy || !!error}>
                  {button}
                </Popconfirm>
              )}
            </>
          ) : <p>签到信息正在准备中，请稍后刷新。</p>}
          <Button className="familySafetyToggle" type="link" aria-expanded={expanded} onClick={() => expand(!expanded)}>
            {expanded ? "收起签到月历" : "查看签到月历"}
          </Button>
          {expanded && <History row={row} />}
        </>
      )}
    </Card>
  );
}
