import { useRef, useState } from "react";
import { View, Text } from "@tarojs/components";
import Taro from "@tarojs/taro";
import { Page, Field, ButtonX, ErrorBox, Icon } from "../../components/UI";
import { api } from "../../lib/api";
import { session, setSession, params, open } from "../../lib/session";

function invitation(raw: string) {
  return /^(?:[A-Z2-7]{26})$/.test(raw) ? raw : "";
}
export default function Bind() {
  const route = params();
  const [link, setLink] = useState(route.token || session()?.token || "");
  const [invite, setInvite] = useState(
    invitation(String(route.invite || route.scene || "")),
  );
  const [legacy, setLegacy] = useState(!!route.token);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const lock = useRef(false);
  async function scan() {
    setError(undefined);
    try {
      const r = await Taro.scanCode({ onlyFromCamera: false });
      const match = (r.path || r.result || "").match(
        /[?#&](?:invite|scene)=([A-Z2-7]{26})(?:&|$)/,
      );
      if (match) {
        setInvite(match[1]);
        return;
      }
      if (!r.result?.includes("#"))
        throw new Error("请扫描工作人员提供的专属邀请码");
      setLink(r.result);
      setLegacy(true);
    } catch (e) {
      if (!String((e as any)?.errMsg).includes("cancel"))
        setError(new Error("请扫描专属邀请码，或使用下方备用方式"));
    }
  }
  async function submit() {
    if (lock.current) return;
    if (session()) {
      setError(new Error("当前设备已登录，请先退出原账号，再重新打开邀请。"));
      return;
    }
    lock.current = true;
    setBusy(true);
    setError(undefined);
    try {
      let token = "";
      if (invite) {
        const result = await api("family", "POST", { mode: "redeem", invite });
        if (!result?.token) throw new Error("邀请无效，请联系工作人员");
        token = result.token;
      } else {
        token = decodeURIComponent(link.trim().split("#").pop() || "");
        if (!token || !code.trim())
          throw new Error("请填写家属链接和一次性授权码");
        await api("family", "POST", { token, code: code.trim() });
      }
      setSession({ mode: "family", demo: false, token });
      await open("home", {}, true);
    } catch (e) {
      setError(e);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <Page title="家属授权" back>
      <View className="binding-intro">
        <View className="big-icon">
          <Icon name="scan" size={36} />
        </View>
        <Text className="profile-name">
          {invite ? "收到专属绑定邀请" : "扫码绑定"}
        </Text>
        <Text className="muted">
          {invite
            ? "请确认这是工作人员单独发给您的邀请。本设备将可以查看长者共享资料，请勿在公共设备上绑定。"
            : "扫描工作人员提供的专属邀请码，无需输入授权码。"}
        </Text>
      </View>
      <View className="card action-stack">
        {invite ? (
          <>
            <ButtonX onClick={submit} busy={busy}>
              确认绑定
            </ButtonX>
            <ButtonX
              muted
              disabled={busy}
              onClick={() => {
                setInvite("");
                setError(undefined);
                if (session()) open("home", {}, true);
              }}
            >
              取消
            </ButtonX>
          </>
        ) : (
          <>
            {process.env.TARO_ENV === "weapp" && (
              <ButtonX onClick={scan}>扫描专属邀请码</ButtonX>
            )}
            <ButtonX muted onClick={() => setLegacy(!legacy)}>
              {legacy ? "收起备用方式" : "已有链接和授权码"}
            </ButtonX>
            {legacy && (
              <>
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
                <ButtonX onClick={submit} busy={busy}>
                  验证并进入
                </ButtonX>
              </>
            )}
          </>
        )}
        {!!error && <ErrorBox error={error} />}
        <Text className="fine">
          邀请 15 分钟内有效，仅可使用一次。工作人员可随时撤销授权。
        </Text>
      </View>
    </Page>
  );
}
