import { useState } from "react";
import { View, Text, Button } from "@tarojs/components";
import {
  Page,
  Section,
  Status,
  useLoad,
  Empty,
  Link,
  Icon,
  notify,
  confirm,
  ErrorBox,
} from "../../components/UI";
import { board, plan, staff } from "../../lib/api";
import { session, params, open } from "../../lib/session";
import { time, stamp, today } from "../../lib/time";
import type { Command } from "../../lib/types";
export default function Calendar() {
  const [tab, setTab] = useState(params().tab || "visits"),
    [period, setPeriod] = useState("待处理"),
    [busy, setBusy] = useState(false),
    [issue, setIssue] = useState<unknown>();
  const { data, error, loading, refresh } = useLoad(async () => {
    if (session()?.mode === "staff") await staff();
    return board();
  });
  const fam = session()?.mode === "family",
    person = Number(params().id);
  const filter = (r: { resident: number }) => !person || r.resident === person;
  const visits =
    data?.visits
      .filter(filter)
      .filter((v) =>
        period === "待处理"
          ? ["待服务", "服务中"].includes(v.state)
          : !["待服务", "服务中"].includes(v.state),
      )
      .sort((a, b) => a.starts.localeCompare(b.starts)) || [];
  const events =
    data?.events
      .filter(filter)
      .filter((e) => (period === "待处理" ? !e.completed : !!e.completed))
      .sort((a, b) => (a.snooze || a.due).localeCompare(b.snooze || b.due)) ||
    [];
  async function act(c: Command, label: string) {
    if (busy) return;
    if (!(await confirm(label, "确认对这条安排执行此操作？"))) return;
    setBusy(true);
    setIssue(undefined);
    try {
      await plan(c);
      notify("已更新");
      refresh();
    } catch (e) {
      setIssue(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Page
      title={
        person
          ? (data?.people.find((p) => p.id === person)?.name || "长者") +
            "的照护安排"
          : "照护日程"
      }
      tab={person ? undefined : "calendar"}
      back={!!person}
    >
      <View className="page-tools">
        <View className="segment">
          {[
            ["visits", "服务预约"],
            ["reminders", "日常提醒"],
          ].map(([k, t]) => (
            <View
              key={k}
              className={"segment-item " + (tab === k ? "active" : "")}
              onClick={() => setTab(k)}
            >
              {t}
            </View>
          ))}
        </View>
        {
          <Link
            onClick={() =>
              open("edit", {
                type: tab === "visits" ? "booking" : "reminder",
                ...(person ? { id: person } : {}),
              })
            }
          >
            {tab === "visits" ? "预约服务" : "新建提醒"}
          </Link>
        }
      </View>
      <View className="filter-row">
        {["待处理", "已结束"].map((t) => (
          <View
            key={t}
            className={"filter-chip " + (t === period ? "selected" : "")}
            onClick={() => setPeriod(t)}
          >
            {t}
          </View>
        ))}
      </View>
      <Status {...{ error, loading }} retry={refresh} />
      {!!issue && <ErrorBox error={issue} />}
      {data &&
        (tab === "visits" ? (
          visits.length ? (
            visits.map((v) => (
              <View className="card visit-card" key={v.id}>
                <View className="row between">
                  <View className="row">
                    <Icon name="calendar" />
                    <Text className="section-title">{v.title}</Text>
                  </View>
                  <Text
                    className={"badge " + (v.state === "已取消" ? "gray" : "")}
                  >
                    {v.state}
                  </Text>
                </View>
                <Text className="visit-date">{stamp(v.starts)}</Text>
                <Text className="sub">
                  {v.person} · {v.caregiver}
                </Text>
                <Text className="sub">{v.address}</Text>
                {v.note && <Text className="note">{v.note}</Text>}
                <View className="actions">
                  {!fam &&
                    v.state === "待服务" &&
                    v.starts.slice(0, 16) <= time() && (
                      <Button
                        disabled={busy}
                        className="btn primary"
                        onClick={() =>
                          act(
                            { action: "start", resident: v.resident, id: v.id },
                            "开始服务",
                          )
                        }
                      >
                        开始服务
                      </Button>
                    )}
                  {!fam && v.state === "服务中" && (
                    <Button
                      className="btn primary"
                      onClick={() =>
                        open("edit", {
                          type: "finish",
                          id: v.resident,
                          record: v.id,
                        })
                      }
                    >
                      完成服务
                    </Button>
                  )}
                  {v.state === "待服务" && (
                    <Button
                      disabled={busy}
                      className="btn secondary"
                      onClick={() =>
                        act(
                          { action: "cancel", resident: v.resident, id: v.id },
                          "取消预约",
                        )
                      }
                    >
                      取消预约
                    </Button>
                  )}
                </View>
              </View>
            ))
          ) : (
            <Empty
              text={period === "待处理" ? "暂无待处理预约" : "暂无历史预约"}
              icon="calendar"
            />
          )
        ) : events.length ? (
          events.map((e) => (
            <View className="card reminder-card" key={e.id + e.due}>
              <View className="row between">
                <Text className="badge">{e.kind}</Text>
                <Text className="fine">{stamp(e.snooze || e.due)}</Text>
              </View>
              <Text className="section-title reminder-title">{e.title}</Text>
              <Text className="sub">{e.person}</Text>
              {e.note && <Text className="note">{e.note}</Text>}
              {e.completed ? (
                <Text className="fine">
                  已确认 · {e.confirmed_by} {stamp(e.completed)}
                </Text>
              ) : (
                <View className="actions">
                  <Button
                    className="btn primary"
                    disabled={busy || (e.snooze || e.due).slice(0, 16) > time()}
                    onClick={() =>
                      act(
                        {
                          action: "done",
                          id: e.id,
                          resident: e.resident,
                          due: e.due,
                        },
                        "确认完成",
                      )
                    }
                  >
                    确认完成
                  </Button>
                  <Button
                    className="btn secondary"
                    disabled={busy || (e.snooze || e.due).slice(0, 16) > time()}
                    onClick={() =>
                      act(
                        {
                          action: "later",
                          id: e.id,
                          resident: e.resident,
                          due: e.due,
                        },
                        "延后 10 分钟",
                      )
                    }
                  >
                    延后10分钟
                  </Button>
                </View>
              )}
            </View>
          ))
        ) : (
          <Empty text="暂无相关提醒" icon="check" />
        ))}
      <Text className="page-footnote">
        返回页面或下拉可刷新安排。当前版本没有离线推送。
      </Text>
    </Page>
  );
}
