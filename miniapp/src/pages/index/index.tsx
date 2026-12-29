import { shareAppMessage, shareTimeline } from "../../lib/share";
import { useState } from "react";
import { View, Text, Image, Input } from "@tarojs/components";
import Taro, {
  useDidShow,
  useShareAppMessage,
  useShareTimeline,
} from "@tarojs/taro";
import { ButtonX, ErrorBox, Icon } from "../../components/UI";
import { login } from "../../lib/api";
import { session, open } from "../../lib/session";
import { startDemo } from "../../lib/demo";
import logo from "../../assets/logo.png";
import lake from "../../assets/lake.jpg";
declare const DEMO_ENABLED: boolean;
export default function Index() {
  useShareAppMessage(shareAppMessage);
  useShareTimeline(shareTimeline);
  const [username, setUsername] = useState(""),
    [password, setPassword] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState<unknown>();
  useDidShow(() => {
    if (session()) open("home", {}, true);
  });
  async function submit() {
    setError(undefined);
    setBusy(true);
    try {
      await login(username.trim(), password);
      setPassword("");
      await open("home", {}, true);
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <View className="welcome">
      {process.env.TARO_ENV !== "weapp" && (
        <View className="welcome-brand">
          <Image src={logo} className="brand-logo" />
          <Text>安颐照护</Text>
          <Text className="brand-sub">社区养老服务</Text>
        </View>
      )}
      <View className="welcome-art">
        <Image src={lake} className="hero-image" mode="aspectFill" />
        <View className="art-copy">
          <Text className="welcome-title">让照护更近一点</Text>
          <Text className="welcome-caption">
            社区服务在身边，家人关怀随时见。
          </Text>
        </View>
      </View>
      <View className="welcome-card">
        <Text className="section-title">工作人员登录</Text>
        <Text className="muted">使用社区分配的账号，开始今天的服务</Text>
        <View className="login-input">
          <Icon name="user" />
          <Input
            ariaLabel="账号"
            placeholder="工作人员账号"
            value={username}
            onInput={(e) => setUsername(e.detail.value)}
          />
        </View>
        <View className="login-input">
          <Icon name="lock" />
          <Input
            ariaLabel="密码"
            password
            placeholder="登录密码"
            value={password}
            onInput={(e) => setPassword(e.detail.value)}
            onConfirm={submit}
          />
        </View>
        {!!error && <ErrorBox error={error} />}
        <ButtonX
          onClick={submit}
          busy={busy}
          disabled={!username.trim() || !password}
        >
          登录工作台
        </ButtonX>
        <View className="separator">
          <Text>长者及家属</Text>
        </View>
        <ButtonX muted onClick={() => open("bind")}>
          扫码或授权进入
          <Icon name="scan" size={20} />
        </ButtonX>
        <Text className="login-help">首次使用请向工作人员领取专属邀请码</Text>
      </View>
      {DEMO_ENABLED && (
        <View className="demo-entry">
          <Text>先体验一下</Text>
          <View className="row">
            <ButtonX
              muted
              onClick={() => {
                startDemo("staff");
                open("home", {}, true);
              }}
            >
              工作人员演示
            </ButtonX>
            <ButtonX
              muted
              onClick={() => {
                startDemo("family");
                open("home", {}, true);
              }}
            >
              家属演示
            </ButtonX>
          </View>
          <Text className="fine">
            演示数据仅保存在当前会话，退出后可重新体验
          </Text>
        </View>
      )}
    </View>
  );
}
