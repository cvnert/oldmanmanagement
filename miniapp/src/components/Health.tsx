import { View, Text } from "@tarojs/components";
import { useState } from "react";
import type { Measure } from "../lib/types";
import { Empty, Section, Link } from "./UI";
import { today, stamp } from "../lib/time";
const metrics = [
  { name: "血压", unit: "mmHg", keys: ["systolic", "diastolic"] },
  { name: "血糖", unit: "mmol/L", keys: ["glucose"] },
  { name: "心率", unit: "次/分", keys: ["pulse"] },
  { name: "体重", unit: "kg", keys: ["weight"] },
] as const;
export default function Health({
  rows,
  edit,
}: {
  rows: Measure[];
  edit?: (m?: Measure) => void;
}) {
  const [metric, setMetric] = useState(0),
    [days, setDays] = useState(30),
    [count, more] = useState(5);
  const m = metrics[metric],
    start = new Date(Date.parse(today() + "T00:00Z") - (days - 1) * 86400000)
      .toISOString()
      .slice(0, 10);
  const filtered = rows.filter((r) => r.at >= start && r[m.keys[0]] != null);
  const chart = filtered.slice(0, 6).reverse();
  const max = Math.max(
    1,
    ...chart.flatMap((r) => m.keys.map((k) => Number(r[k]))),
  );
  return (
    <>
      <Section
        title="最新监测"
        action={edit && <Link onClick={() => edit()}>新增</Link>}
      >
        <View className="health-grid">
          {metrics.map((m, i) => {
            const r = rows.find((r) => r[m.keys[0]] != null);
            return (
              <View
                key={m.name}
                className={"health-value " + (metric === i ? "chosen" : "")}
                onClick={() => setMetric(i)}
              >
                <Text>
                  {m.name}
                  <Text className="fine"> {m.unit}</Text>
                </Text>
                <Text className="measure-num">
                  {r ? m.keys.map((k) => r[k]).join("/") : "—"}
                </Text>
                <Text className="fine">
                  {r ? stamp(r.at).slice(5) : "暂无数据"}{" "}
                  {r && i === 1 ? r.timing : ""}
                </Text>
              </View>
            );
          })}
        </View>
      </Section>
      <Section title={m.name + "变化"}>
        <View className="filter-row">
          {[7, 30, 180].map((n) => (
            <View
              key={n}
              className={"filter-chip " + (n === days ? "selected" : "")}
              onClick={() => setDays(n)}
            >
              近{n}天
            </View>
          ))}
        </View>
        {!chart.length ? (
          <Empty text="这段时间没有测量记录" icon="heart" />
        ) : (
          <>
            <Text className="sub chart-caption">
              最近 {chart.length} 次测量 · {m.unit}
              {metric === 0 ? " · 绿色收缩压 / 浅绿舒张压" : ""}
            </Text>
            <View className="mini-bars health-bars">
              {chart.map((r, i) => (
                <View className="bar-col" key={i}>
                  <Text className="bar-number">
                    {m.keys.map((k) => r[k]).join("/")}
                  </Text>
                  <View className="bar-pair">
                    {m.keys.map((k, j) => (
                      <View
                        key={k}
                        className={"bar " + (j ? "light" : "")}
                        style={{ height: (Number(r[k]) / max) * 100 + "%" }}
                      />
                    ))}
                  </View>
                  <Text className="fine">{r.at.slice(5, 10)}</Text>
                  {metric === 1 && <Text className="fine">{r.timing}</Text>}
                </View>
              ))}
            </View>
            <Text className="fine">各柱从零起算，按测量顺序排列。</Text>
          </>
        )}
      </Section>
      <Section title="监测记录">
        {rows.length ? (
          rows.slice(0, count).map((r, i) => (
            <View className="reading" key={r.id || i}>
              <View className="row between">
                <Text className="row-title">{stamp(r.at)}</Text>
                {edit && <Link onClick={() => edit(r)}>编辑</Link>}
              </View>
              <View className="read-values">
                {metrics
                  .filter((m) => r[m.keys[0]] != null)
                  .map((m) => (
                    <Text key={m.name}>
                      {m.name}
                      {m.name === "血糖" ? "（" + r.timing + "）" : ""}{" "}
                      {m.keys.map((k) => r[k]).join("/")} {m.unit}
                    </Text>
                  ))}
              </View>
              {r.note && <Text className="note">{r.note}</Text>}
              {edit && (
                <Text className="fine">
                  {r.author} · {r.visible ? "家属可见" : "仅内部可见"}
                </Text>
              )}
            </View>
          ))
        ) : (
          <Empty text="暂无监测记录" icon="heart" />
        )}
        {rows.length > count && (
          <Link onClick={() => more(count + 10)}>加载更多</Link>
        )}
      </Section>
    </>
  );
}
