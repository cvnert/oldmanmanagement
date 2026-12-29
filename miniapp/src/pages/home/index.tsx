import { shareAppMessage } from "../../lib/share";
import { useShareAppMessage } from "@tarojs/taro";
import Safety from "../../components/Safety";
import { View, Text, Image, Picker } from "@tarojs/components";
import {
  Page,
  Section,
  Status,
  useLoad,
  Link,
  Icon,
  Empty,
  PersonAvatar,
} from "../../components/UI";
import { api, staff, board, family } from "../../lib/api";
import { session, setSession, open } from "../../lib/session";
import type { Summary } from "../../lib/types";
import { today, stamp } from "../../lib/time";
import lake from "../../assets/lake.jpg";
export default function Home() {
  useShareAppMessage(shareAppMessage);
  const { data, error, loading, refresh } = useLoad(async () => {
    if (session()?.mode === "family") {
      const [f, b] = await Promise.all([family(), board()]);
      return { f, b, summary: undefined };
    }
    const s = await staff(),
      b = await board();
    const worker = s.sites?.find((x) => x.id === s.site)?.role === "caregiver";
    return {
      f: undefined,
      b,
      summary: worker ? undefined : await api<Summary>("dashboard"),
    };
  });
  const s = session(),
    fam = s?.mode === "family",
    site = s?.sites?.find((x) => x.id === s.site);
  const pending =
    data?.b.events.filter(
      (e) => !e.completed && (e.snooze || e.due).slice(0, 10) <= today(),
    ) || [];
  const visits =
    data?.b.visits.filter(
      (v) =>
        ["待服务", "服务中"].includes(v.state) && v.starts.startsWith(today()),
    ) || [];
  const entries = data?.f?.entries || data?.summary?.latest || [];
  const limited = !fam && !data?.summary;
  const stats = data?.summary
    ? [
        ["在册长者", data.summary.people],
        ["今日服务", data.summary.trend.at(-1) || 0],
        ["今日待办", data.summary.pending],
      ]
    : [
        [
          fam ? "共享服务" : "负责长者",
          fam ? entries.length : data?.b.people.length || 0,
        ],
        ["今日预约", visits.length],
        ["待确认提醒", pending.length],
      ];
  return (
    <Page
      title={fam ? "我的照护" : "社区工作台"}
      tab="home"
      action={
        !fam && s?.sites?.length ? (
          <Picker
            mode="selector"
            range={s.sites.map((x) => x.name)}
            value={s.sites.findIndex((x) => x.id === s.site)}
            onChange={(e) => {
              setSession({ ...s, site: s.sites![Number(e.detail.value)].id });
              refresh();
            }}
          >
            <View className="community-pill">
              <Icon name="pin" size={14} />
              <Text>{site?.name}</Text>
              <Icon name="down" size={12} />
            </View>
          </Picker>
        ) : undefined
      }
    >
      {fam && (
        <View className="family-video-entry" onClick={() => open("videos")}>
          <View className="family-video-icon">
            <View className="profile-play" />
          </View>
          <Text className="name grow">长者风采</Text>
          <Text>查看视频</Text>
          <Icon name="right" size={16} />
        </View>
      )}
      <Status {...{ error, loading }} retry={refresh} />
      {data && !s?.demo && <Safety key={s?.site || s?.token} />}
      {data && (
        <>
          <View className="hero">
            <Image src={lake} className="hero-image" mode="aspectFill" />
            <View className="hero-content">
              <Text className="eyebrow">
                {today().slice(5).replace("-", "月")}日 ·{" "}
                {fam ? data.f?.community : site?.name}
              </Text>
              <Text className="hero-title">
                {fam ? "每一份关怀，都有记录" : "今天，也把关怀带到身边"}
              </Text>
              <Text className="hero-sub">
                {fam
                  ? "查看长者近况，安排下一次照护"
                  : s?.user?.name + "，欢迎回到工作台"}
              </Text>
            </View>
          </View>
          {fam && data.f && (
            <View className="identity-card" onClick={() => open("person")}>
              <PersonAvatar name={data.f.person.name} />
              <View className="grow">
                <Text className="name">{data.f.person.name}</Text>
                <Text className="sub">
                  {data.f.person.sex} · {data.f.person.age} 岁 ·{" "}
                  {data.f.person.area}
                </Text>
              </View>
              <Icon name="right" />
            </View>
          )}
          <View className="stat-strip">
            {stats.map(([label, value]) => (
              <View key={label} className="stat-cell">
                <Text className="stat-num">{value}</Text>
                <Text>{label}</Text>
              </View>
            ))}
          </View>
          <View className="quick-grid">
            {(fam
              ? [
                  ["heart", "健康趋势", "person"],
                  ["calendar", "预约服务", "edit"],
                  ["clipboard", "服务动态", "person"],
                  ["check", "日常提醒", "calendar"],
                ]
              : [
                  ["users", "长者档案", "people"],
                  limited
                    ? ["calendar", "服务预约", "edit"]
                    : ["plus", "记录服务", "edit"],
                  ["heart", "健康监测", "people"],
                  ["calendar", "预约日程", "calendar"],
                ]
            ).map(([icon, label, page], i) => (
              <View
                key={label}
                className="quick-action"
                onClick={() =>
                  open(
                    page,
                    page === "edit"
                      ? { type: fam || limited ? "booking" : "entry" }
                      : page === "person"
                        ? { tab: i === 2 ? "records" : "health" }
                        : {},
                  )
                }
              >
                <View className={"quick-icon tone" + i}>
                  <Icon name={icon} size={25} />
                </View>
                <Text>{label}</Text>
              </View>
            ))}
          </View>
          <Section
            title="今日安排"
            action={<Link onClick={() => open("calendar")}>全部</Link>}
          >
            {!visits.length && !pending.length ? (
              <Empty text="今天暂无待办，可以查看后续预约" icon="calendar" />
            ) : (
              <>
                {visits.slice(0, 2).map((v) => (
                  <View
                    key={"v" + v.id}
                    className="task-row"
                    onClick={() => open("calendar")}
                  >
                    <View className="time-block">
                      <Text>{v.starts.slice(11, 16)}</Text>
                      <Text className="fine">预约服务</Text>
                    </View>
                    <View className="grow">
                      <Text className="row-title">{v.title}</Text>
                      <Text className="sub">
                        {fam ? v.caregiver : v.person} · {v.address}
                      </Text>
                    </View>
                    <Text className="badge">{v.state}</Text>
                  </View>
                ))}
                {pending.slice(0, 2).map((e) => (
                  <View
                    className="task-row"
                    key={"e" + e.id}
                    onClick={() => open("calendar", { tab: "reminders" })}
                  >
                    <View className="time-block">
                      <Text>{(e.snooze || e.due).slice(11, 16)}</Text>
                      <Text className="fine">日常提醒</Text>
                    </View>
                    <View className="grow">
                      <Text className="row-title">{e.title}</Text>
                      <Text className="sub">{e.person}</Text>
                    </View>
                    <Text className="badge amber">待确认</Text>
                  </View>
                ))}
              </>
            )}
          </Section>
          {data.summary && (
            <Section title="近 7 天服务">
              <View className="mini-bars">
                {data.summary.trend.slice(-7).map((n, i) => (
                  <View key={i} className="bar-col">
                    <Text>{n}</Text>
                    <View className="bar-track">
                      <View
                        className="bar"
                        style={{
                          height: n
                            ? Math.max(
                                4,
                                (n /
                                  Math.max(
                                    ...data.summary!.trend.slice(-7),
                                    1,
                                  )) *
                                  100,
                              ) + "%"
                            : "2px",
                        }}
                      />
                    </View>
                    <Text className="fine">
                      {i === 6
                        ? "今天"
                        : new Date(
                            Date.now() + (i - 6) * 86400000 + 8 * 3600000,
                          )
                            .toISOString()
                            .slice(5, 10)}
                    </Text>
                  </View>
                ))}
              </View>
            </Section>
          )}
          {entries.length > 0 && (
            <Section title="最近服务">
              <View className="recent-list">
                {entries.slice(0, 3).map((r, i) => (
                  <View
                    className="task-row"
                    key={r.id || i}
                    onClick={() =>
                      open("person", {
                        ...(r.resident ? { id: r.resident } : {}),
                        tab: "records",
                      })
                    }
                  >
                    <View className="round-icon">
                      <Icon name="clipboard" />
                    </View>
                    <View className="grow">
                      <Text className="row-title">{r.title}</Text>
                      <Text className="sub">
                        {stamp(r.at)} · {r.author}
                      </Text>
                    </View>
                    <Icon name="right" size={16} />
                  </View>
                ))}
              </View>
            </Section>
          )}
        </>
      )}
    </Page>
  );
}
