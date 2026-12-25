import { shareAppMessage } from "../../lib/share";
import { useShareAppMessage } from "@tarojs/taro";
import { useState } from "react";
import { View, Text } from "@tarojs/components";
import {
  Page,
  Section,
  Status,
  useLoad,
  ButtonX,
  ErrorBox,
  PersonAvatar,
  Icon,
  confirm,
} from "../../components/UI";
import { api, staff, family } from "../../lib/api";
import { session, clearSession, open } from "../../lib/session";
export default function Profile() {
  useShareAppMessage(shareAppMessage);
  const s = session(),
    fam = s?.mode === "family";
  const [busy, setBusy] = useState(false),
    [issue, setIssue] = useState<unknown>();
  const { data, error, loading, refresh } = useLoad(async () =>
    fam
      ? { name: (await family()).person.name + "的家属" }
      : { name: (await staff()).user?.name || "工作人员" },
  );
  async function logout() {
    if (
      !(await confirm(
        fam ? "退出家属端" : "退出登录",
        fam ? "退出后需要重新输入家属链接和授权码。" : "确认退出当前账号？",
      ))
    )
      return;
    setBusy(true);
    setIssue(undefined);
    try {
      if (fam) await api("family", "POST", { token: s?.token, mode: "logout" });
      else await api("logout", "POST", {});
      clearSession();
      open("index", {}, true);
    } catch (e) {
      setIssue(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Page title="我的" tab="profile">
      <Status {...{ error, loading }} retry={refresh} />
      {data && (
        <View className="identity-card">
          <PersonAvatar name={data.name} />
          <View className="grow">
            <Text className="name">{data.name}</Text>
            <Text className="sub">
              {fam
                ? "已授权家属设备"
                : s?.sites?.find((x) => x.id === s.site)?.name}
            </Text>
          </View>
        </View>
      )}
      {!fam && (
        <Section title="服务社区">
          {s?.sites?.map((site) => (
            <View className="info-row" key={site.id}>
              <View className="row">
                <Icon name="pin" size={17} />
                <Text>{site.name}</Text>
              </View>
              <Text>
                {site.role === "root"
                  ? "平台管理员"
                  : site.role === "admin"
                    ? "社区管理员"
                    : site.role === "caregiver"
                      ? "排班人员"
                      : "工作人员"}
              </Text>
            </View>
          ))}
        </Section>
      )}
      <Section title="关于安颐照护">
        <Text className="note">社区档案、服务记录和家属关怀，随时在手边。</Text>
        <Text className="sub">小程序开发版 0.1.0</Text>
        {s?.demo && (
          <Text className="sub">
            当前为演示模式，录入内容不会写入正式系统。
          </Text>
        )}
      </Section>
      {!!issue && <ErrorBox error={issue} />}
      <ButtonX muted busy={busy} onClick={logout}>
        {s?.demo ? "退出演示" : "退出登录"}
      </ButtonX>
    </Page>
  );
}
