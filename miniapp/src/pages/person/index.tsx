import { View, Text, Button } from "@tarojs/components";
import Taro from "@tarojs/taro";
import { useState } from "react";
import {
  Page,
  Section,
  Status,
  useLoad,
  ButtonX,
  PersonAvatar,
  Chips,
  Empty,
  Link,
  Icon,
} from "../../components/UI";
import { api, directory, family, board } from "../../lib/api";
import { session, open, params } from "../../lib/session";
import type { Measure } from "../../lib/types";
import { stamp } from "../../lib/time";
import Health from "../../components/Health";
export default function Person() {
  const fam = session()?.mode === "family";
  const [tab, setTab] = useState(params().tab || "health"),
    [count, more] = useState(5);
  const { data, error, loading, refresh } = useLoad(async () => {
    if (fam) {
      const [f, b] = await Promise.all([family(), board()]);
      return {
        person: { ...f.person, id: b.people[0]?.id },
        entries: f.entries,
        measurements: f.measurements,
        limited: false,
      };
    }
    const d = await directory(),
      p = d.people.find((p) => p.id === Number(params().id));
    if (!p) throw new Error("没有找到长者，或当前账号没有访问权限");
    return {
      person: p,
      entries: d.entries.filter((r) => r.resident === p.id),
      limited: d.limited,
      measurements: d.limited
        ? []
        : await api<Measure[]>("people/" + p.id + "/measurements"),
    };
  });
  const p = data?.person;
  function editHealth(m?: Measure) {
    if (p)
      open("edit", {
        type: "measurement",
        id: p.id,
        ...(m?.id ? { record: m.id } : {}),
      });
  }
  return (
    <Page
      title={fam ? "长者近况" : "长者详情"}
      tab={fam ? "person" : undefined}
      back={!fam}
    >
      <Status {...{ error, loading }} retry={refresh} />
      {p && data && (
        <>
          <View className="profile-card">
            <View className="row">
              <PersonAvatar name={p.name} />
              <View className="grow">
                <Text className="profile-name">{p.name}</Text>
                <Text className="sub">
                  {[p.sex, p.age && p.age + " 岁", p.area]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </View>
              {!fam && !data.limited && (
                <Link
                  onClick={() => open("edit", { type: "person", id: p.id })}
                >
                  编辑
                </Link>
              )}
            </View>
            <Chips items={p.tags} />
            {p.living && (
              <View className="profile-line">
                <Icon name="pin" size={15} />
                {p.living}
              </View>
            )}
            {!fam && !data.limited && (
              <View className="actions">
                <ButtonX muted onClick={() => open("share", { id: p.id })}>
                  <Icon name="scan" size={18} />
                  家属二维码
                </ButtonX>
              </View>
            )}
          </View>
          {!data.limited && (
            <View className="segment">
              {[
                ["health", "健康监测"],
                ["records", "服务动态"],
                ["info", "基本信息"],
              ].map(([key, label]) => (
                <View
                  key={key}
                  className={"segment-item " + (tab === key ? "active" : "")}
                  onClick={() => setTab(key)}
                >
                  {label}
                </View>
              ))}
            </View>
          )}
          <Section
            title="长者风采"
            action={
              <Link onClick={() => open("videos", fam ? {} : { id: p.id })}>
                查看视频
              </Link>
            }
          >
            <Text className="sub">
              {fam
                ? "观看社区分享的活动与生活记录"
                : "上传活动视频，向对应长者的家属开放"}
            </Text>
          </Section>
          {data.limited ? (
            <Section title="联系与服务">
              <Text className="sub">
                {p.contact || "未登记联系人"} {p.phone}
              </Text>
              <Link onClick={() => open("calendar", { id: p.id })}>
                查看该长者的照护安排
              </Link>
            </Section>
          ) : tab === "health" ? (
            <Health
              rows={data.measurements}
              edit={fam ? undefined : editHealth}
            />
          ) : tab === "records" ? (
            <Section
              title="服务动态"
              action={
                !fam && (
                  <Link
                    onClick={() => open("edit", { type: "entry", id: p.id })}
                  >
                    新增
                  </Link>
                )
              }
            >
              {data.entries.length ? (
                data.entries.slice(0, count).map((r, i) => (
                  <View className="record" key={r.id || i}>
                    <View className="row between">
                      <Text className="fine">{stamp(r.at)}</Text>
                      {!fam && (
                        <Link
                          onClick={() =>
                            open("edit", {
                              type: "entry",
                              id: p.id,
                              record: r.id!,
                            })
                          }
                        >
                          编辑
                        </Link>
                      )}
                    </View>
                    <View className="row record-title">
                      <Text className="badge">{r.kind}</Text>
                      <Text className="row-title">{r.title}</Text>
                    </View>
                    <Text className="note">{r.body}</Text>
                    <Text className="fine">
                      {r.author}
                      {!fam
                        ? " · " + (r.visible ? "家属可见" : "仅内部可见")
                        : ""}
                    </Text>
                  </View>
                ))
              ) : (
                <Empty text="暂无服务记录" />
              )}
              {data.entries.length > count && (
                <Link onClick={() => more(count + 10)}>加载更多</Link>
              )}
            </Section>
          ) : (
            <Section title="基本信息">
              {[
                ["居住小区", p.area],
                ["居住情况", p.living],
                ["建档日期", p.registered],
                ["紧急联系人", p.contact],
                ["联系电话", p.phone],
              ].map(([label, value]) => (
                <View className="info-row" key={label}>
                  <Text>{label}</Text>
                  <Text>{value || "未填写"}</Text>
                </View>
              ))}
              {p.phone && (
                <Button
                  className="btn secondary"
                  onClick={() =>
                    Taro.makePhoneCall({
                      phoneNumber: p.phone.replace(/\s/g, ""),
                    })
                  }
                >
                  <Icon name="phone" size={18} />
                  拨打联系人电话
                </Button>
              )}
            </Section>
          )}
          {!fam && (
            <Button
              className="btn secondary"
              onClick={() => open("calendar", { id: p.id })}
            >
              查看照护安排
              <Icon name="right" size={17} />
            </Button>
          )}
        </>
      )}
    </Page>
  );
}
