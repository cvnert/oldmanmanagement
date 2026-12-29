import { useEffect, useState } from "react";
import { View, Text, Button, Picker, Input } from "@tarojs/components";
import Taro from "@tarojs/taro";
import { api } from "../lib/api";
import { session } from "../lib/session";

type Day = { day: string; status: string; checked?: string };
type Row = Day & {
  id: number;
  template: string;
  name: string;
  enabled: boolean;
  escalation?: string;
  personal: boolean;
  deadline: string;
  history: Day[];
};
const pending = ["超时待核实", "跟进中", "待签到"];
const results = ["电话确认", "家属确认", "无法联系", "需要协助", "转交跟进"];

async function subscribe(row: Row) {
  try {
    const consent = await Taro.requestSubscribeMessage({
      tmplIds: [row.template],
      entityIds: [],
    });
    if (Reflect.get(consent, row.template) !== "accept") return;
    const { code } = await Taro.login();
    await api("family", "POST", {
      token: session()?.token,
      mode: "subscribeSafety",
      safety: { loginCode: code },
    });
    Taro.showToast({ title: "已订阅一次提醒" });
  } catch {
    Taro.showToast({ title: "订阅失败，请重试", icon: "none" });
  }
}

function Calendar({ row }: { row: Row }) {
  const [previous, set] = useState(false);
  const [y, m] = row.day.split("-").map(Number);
  const first = new Date(y, m - 1 - Number(previous), 1);
  const month =
    first.getFullYear() + "-" + String(first.getMonth() + 1).padStart(2, "0");
  const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const history = row.history.filter((x) => x.day.startsWith(month));
  return (
    <View>
      <View onClick={() => set(!previous)}>
        {month} · 已确认 {history.filter((x) => x.checked).length} 天　
        {previous ? "返回本月" : "查看上月"}
      </View>
      <View className="safe-grid">
        {Array.from("日一二三四五六").map((d) => (
          <Text key={d}>{d}</Text>
        ))}
        {Array.from({ length: first.getDay() + days }, (_, i) => {
          const n = i - first.getDay() + 1;
          const h = history.find((x) => Number(x.day.slice(-2)) === n);
          return (
            <View
              key={i}
              className={h?.checked ? "safe-ok" : ""}
              onClick={() =>
                h &&
                Taro.showToast({
                  title: h.status + " " + (h.checked || ""),
                  icon: "none",
                })
              }
            >
              {n > 0 ? n : ""}
            </View>
          );
        })}
      </View>
      <Text>绿色表示已确认，点日期查看详情</Text>
    </View>
  );
}

export default function Safety() {
  const s = session(),
    family = s?.mode === "family";
  const [rows, set] = useState<Row[]>([]),
    [expanded, toggle] = useState(false),
    [error, warn] = useState(""),
    [busy, lock] = useState(false),
    [notes, note] = useState<Record<number, string>>({});
  const fetchRows = () =>
    family
      ? api<Row[]>("family", "POST", { token: s?.token, mode: "safety" })
      : api<Row[]>("safety");
  useEffect(() => {
    let alive = true;
    async function load() {
      try {
        const next = await fetchRows();
        if (alive) {
          set(next);
          warn("");
        }
      } catch {
        if (alive) warn("平安守护暂时不可用，请下拉刷新");
      }
    }
    load();
    const timer = setInterval(load, 30000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [s?.site, s?.token]);
  async function submit(r: Row, result: string) {
    if (busy) return;
    if (
      !r.personal &&
      !(
        await Taro.showModal({
          title: result,
          content: "请确认已核实 " + r.name + " 的实际情况并提交。",
        })
      ).confirm
    )
      return;
    lock(true);
    try {
      if (family)
        await api("family", "POST", {
          token: s?.token,
          mode: "checkin",
          safety: { day: r.day },
        });
      else
        await api("safety", "POST", {
          resident: r.id,
          result,
          day: r.day,
          note: notes[r.id] || "",
        });
      note({ ...notes, [r.id]: "" });
      set(await fetchRows());
      Taro.showToast({ title: "已记录", icon: "success" });
    } catch (e) {
      Taro.showToast({ title: (e as Error).message, icon: "none" });
    } finally {
      lock(false);
    }
  }
  if (error) return <View className="safe-card">{error}</View>;
  const active = rows
    .filter((r) => r.enabled && (family || pending.includes(r.status)))
    .sort((a, b) => pending.indexOf(a.status) - pending.indexOf(b.status));
  if (!active.length) return null;
  return (
    <View className="safe-card">
      <View onClick={() => toggle(!expanded)}>
        <Text style={{ fontWeight: "bold" }}>平安守护</Text>　
        {family
          ? "签到月历"
          : "超时 " +
            active.filter((x) => x.status === "超时待核实").length +
            " · 待核实 " +
            active.length}
        　{expanded ? "收起 −" : "展开 +"}
      </View>
      {(family || expanded) &&
        active.map((r) => (
          <View key={r.id} className="safe-row">
            <View>
              {r.name} · {r.status} {r.checked || "　截止 " + r.deadline}
            </View>
            {!family && r.escalation && <View>{r.escalation}</View>}
            {pending.includes(r.status) &&
              (family ? (
                <Button
                  className="safe-button"
                  disabled={busy}
                  onClick={() =>
                    submit(r, r.personal ? "本人签到" : "家属确认")
                  }
                >
                  {r.personal ? "我很平安" : "家属代确认平安"}
                </Button>
              ) : (
                <>
                  <Input
                    placeholder="填写内部跟进备注"
                    maxlength={300}
                    value={notes[r.id] || ""}
                    onInput={(e) => note({ ...notes, [r.id]: e.detail.value })}
                  />
                  <Picker
                    mode="selector"
                    range={results}
                    onChange={(e) => submit(r, results[Number(e.detail.value)])}
                  >
                    <View className="safe-button">登记跟进结果</View>
                  </Picker>
                </>
              ))}
            {family && r.template && process.env.TARO_ENV === "weapp" && (
              <Button
                className="safe-subscribe"
                size="mini"
                onClick={() => subscribe(r)}
              >
                {r.personal ? "订阅一次签到提醒" : "订阅一次超时提醒"}
              </Button>
            )}
            {family && expanded && <Calendar row={r} />}
          </View>
        ))}
    </View>
  );
}
