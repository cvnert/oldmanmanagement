import { useState } from "react";
import { View, Text } from "@tarojs/components";
import Taro from "@tarojs/taro";
import { Page, Field, ButtonX, ErrorBox, Icon } from "../../components/UI";
import { api } from "../../lib/api";
import {
  session,
  setSession,
  clearSession,
  params,
  open,
} from "../../lib/session";
function parse(raw: string) {
  const s = raw.trim();
  return s.includes("#")
    ? decodeURIComponent(s.slice(s.lastIndexOf("#") + 1))
    : s;
}
export default function Bind() {
  const [link, setLink] = useState(params().token || session()?.token || ""),
    [code, setCode] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>();
  async function scan() {
    try {
      const r = await Taro.scanCode({ onlyFromCamera: false });
      setLink(r.result);
    } catch (e) {
      if (!String((e as any)?.errMsg).includes("cancel"))
        setError(new Error("当前环境无法扫码，可以粘贴工作人员提供的家属链接"));
    }
  }
  async function submit() {
    const token = parse(link);
    if (!token || !code.trim()) {
      setError(new Error("请填写家属链接和一次性授权码"));
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      clearSession();
      await api("family", "POST", { token, code: code.trim() });
      const f = await api("family", "POST", { token });
      setSession({ mode: "family", demo: false, token });
      setCode("");
      await open("home", {}, true);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Page title="家属授权" back>
      <View className="binding-intro">
        <View className="big-icon">
          <Icon name="scan" size={36} />
        </View>
        <Text className="profile-name">连接家人的照护信息</Text>
        <Text className="muted">
          请先向社区工作人员领取长者二维码和一次性授权码。
        </Text>
      </View>
      <View className="card">
        <ButtonX muted onClick={scan}>
          扫描长者二维码
        </ButtonX>
        <View className="separator">
          <Text>或粘贴家属链接</Text>
        </View>
        <Field
          label="家属链接或访问码"
          value={link}
          onChange={setLink}
          placeholder="粘贴工作人员提供的链接"
        />
        <Field
          label="一次性授权码"
          value={code}
          onChange={setCode}
          max={12}
          placeholder="12 位授权码"
        />
        {!!error && <ErrorBox error={error} />}
        <ButtonX onClick={submit} busy={busy}>
          验证并进入
        </ButtonX>
        <Text className="fine">
          授权成功后，本设备可直接进入。可由工作人员撤销授权。
        </Text>
      </View>
    </Page>
  );
}
