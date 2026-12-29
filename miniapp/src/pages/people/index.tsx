import { useState } from "react";
import { View, Text, Input, ScrollView } from "@tarojs/components";
import {
  Page,
  Status,
  useLoad,
  PersonAvatar,
  Chips,
  Empty,
  Link,
  Icon,
} from "../../components/UI";
import { directory } from "../../lib/api";
import { open } from "../../lib/session";
export default function People() {
  const { data, error, loading, refresh } = useLoad(directory);
  const [query, setQuery] = useState(""),
    [tag, setTag] = useState("");
  const people =
    data?.people.filter(
      (p) =>
        (p.name + p.area).includes(query.trim()) &&
        (!tag || p.tags?.includes(tag)),
    ) || [];
  const tags = [...new Set(data?.people.flatMap((p) => p.tags || []) || [])];
  return (
    <Page title="长者档案" tab="people">
      <View className="page-tools">
        <View className="searchbox">
          <Icon name="users-gray" />
          <Input
            value={query}
            ariaLabel="搜索长者"
            placeholder="搜索姓名、居住小区"
            onInput={(e) => setQuery(e.detail.value)}
          />
        </View>
        {data && !data.limited && (
          <Link onClick={() => open("edit", { type: "person" })}>新建</Link>
        )}
      </View>
      {tags.length > 0 && (
        <ScrollView scrollX className="tag-scroll">
          <View className="filter-row">
            {["全部", ...tags].map((t) => (
              <View
                key={t}
                className={
                  "filter-chip " +
                  ((t === "全部" ? !tag : t === tag) ? "selected" : "")
                }
                onClick={() => setTag(t === "全部" ? "" : t)}
              >
                {t}
              </View>
            ))}
          </View>
        </ScrollView>
      )}
      <Status {...{ error, loading }} retry={refresh} />
      {data && (
        <>
          <View className="list-caption">
            <Text>共 {people.length} 位长者</Text>
            {data.limited && <Text>仅显示负责的长者</Text>}
          </View>
          <View className="card people-list">
            {people.length ? (
              people.map((p) => (
                <View
                  className="person-row"
                  key={p.id}
                  onClick={() => open("person", { id: p.id })}
                >
                  <PersonAvatar name={p.name} />
                  <View className="grow">
                    <View className="row">
                      <Text className="name">{p.name}</Text>
                      {p.age && (
                        <Text className="fine">
                          {p.sex} · {p.age} 岁
                        </Text>
                      )}
                    </View>
                    <Text className="sub">
                      {p.area} {p.living && "· " + p.living}
                    </Text>
                    <Chips items={p.tags} />
                  </View>
                  <Icon name="right" size={17} />
                </View>
              ))
            ) : (
              <Empty text="没有符合条件的长者" />
            )}
          </View>
        </>
      )}
    </Page>
  );
}
