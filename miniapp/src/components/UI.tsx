import {
  View,
  Text,
  Button,
  Image,
  Picker,
  Input,
  Textarea,
  Switch,
} from "@tarojs/components";
import Taro, { useDidShow, usePullDownRefresh } from "@tarojs/taro";
import { useState, useRef, useEffect, ReactNode } from "react";
import { session, open, errorText } from "../lib/session";
import { APIError } from "../lib/api";
import { icons } from "../assets/icons";
export const Icon = ({ name, size = 22 }: { name: string; size?: number }) => (
  <Image
    className="icon"
    src={icons[name] || icons.heart}
    style={{ width: size + "px", height: size + "px" }}
    mode="aspectFit"
  />
);
export function ButtonX({
  children,
  onClick,
  muted = false,
  busy = false,
  disabled = false,
  className = "",
}: {
  children: ReactNode;
  onClick: () => void;
  muted?: boolean;
  busy?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Button
      className={"btn " + (muted ? "secondary" : "primary") + " " + className}
      onClick={onClick}
      loading={busy}
      disabled={busy || disabled}
    >
      {children}
    </Button>
  );
}
export function Page({
  children,
  title,
  tab,
  back = false,
  action,
}: {
  children: ReactNode;
  title: string;
  tab?: string;
  back?: boolean;
  action?: ReactNode;
}) {
  const native = process.env.TARO_ENV === "weapp";
  useEffect(() => {
    if (native) Taro.setNavigationBarTitle({ title });
  }, [native, title]);
  const s = session();
  return (
    <View
      className={
        "page " + (native ? "native-page " : "") + (tab ? "with-tabs" : "")
      }
    >
      {s?.demo && (
        <View className="demo-banner">演示模式 · 当前均为虚构数据</View>
      )}
      {native ? (
        action && <View className="native-actions">{action}</View>
      ) : (
        <View className="page-head">
          <View className="row">
            {back && (
              <Button
                className="icon-btn"
                ariaLabel="返回"
                onClick={() =>
                  Taro.navigateBack().catch(() => open("home", {}, true))
                }
              >
                <Icon name="back" />
              </Button>
            )}
            <Text className="page-title">{title}</Text>
          </View>
          {action}
        </View>
      )}
      {children}
      {tab && (
        <View className="bottom-nav">
          {(s?.mode === "family"
            ? [
                ["home", "首页", "home"],
                ["person", "健康", "heart"],
                ["calendar", "照护", "calendar"],
                ["profile", "我的", "user"],
              ]
            : [
                ["home", "工作台", "home"],
                ["people", "长者", "users"],
                ["calendar", "日程", "calendar"],
                ["profile", "我的", "user"],
              ]
          ).map(([key, name, icon]) => (
            <Button
              key={key}
              className={"nav-item " + (tab === key ? "active" : "")}
              onClick={() => tab !== key && open(key, {}, true)}
            >
              <Icon name={tab === key ? icon : icon + "-gray"} size={23} />
              <Text>{name}</Text>
            </Button>
          ))}
        </View>
      )}
    </View>
  );
}
export function Field({
  label,
  value,
  onChange,
  type = "text",
  area = false,
  placeholder = "",
  max = 3000,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  type?: "text" | "number" | "digit";
  area?: boolean;
  placeholder?: string;
  max?: number;
}) {
  return (
    <View className="field">
      <Text className="field-label">{label}</Text>
      {area ? (
        <Textarea
          className="control textarea"
          value={value}
          placeholder={placeholder}
          maxlength={max}
          onInput={(e) => onChange(e.detail.value)}
          autoHeight
        />
      ) : (
        <Input
          className="control"
          ariaLabel={label}
          value={value}
          type={type}
          maxlength={max}
          placeholder={placeholder}
          onInput={(e) => onChange(e.detail.value)}
        />
      )}
    </View>
  );
}
export function Choice({
  label,
  value,
  options,
  onChange,
  optional = false,
  index,
  onSelect,
}: {
  label: string;
  value: string;
  options: string[];
  onChange?: (s: string) => void;
  index?: number;
  onSelect?: (index: number) => void;
  optional?: boolean;
}) {
  const list = optional ? ["未选择", ...options] : options;
  return (
    <View className="field">
      <Text className="field-label">{label}</Text>
      <Picker
        mode="selector"
        range={list}
        value={Math.max(0, index ?? list.indexOf(value))}
        onChange={(e) => {
          if (onSelect) onSelect(Number(e.detail.value));
          else
            onChange?.(
              optional && Number(e.detail.value) === 0
                ? ""
                : list[Number(e.detail.value)],
            );
        }}
      >
        <View className="control selector">
          <Text>{value || "请选择"}</Text>
          <Icon name="down" size={16} />
        </View>
      </Picker>
    </View>
  );
}
export function DateTime({
  value,
  onChange,
  label = "时间（北京时间）",
  future = false,
}: {
  value: string;
  onChange: (s: string) => void;
  label?: string;
  future?: boolean;
}) {
  return (
    <View className="field">
      <Text className="field-label">{label}</Text>
      <View className="two">
        <Picker
          mode="date"
          value={value.slice(0, 10)}
          onChange={(e) => onChange(e.detail.value + "T" + value.slice(11, 16))}
        >
          <View className="control">{value.slice(0, 10)}</View>
        </Picker>
        <Picker
          mode="time"
          value={value.slice(11, 16)}
          onChange={(e) => onChange(value.slice(0, 10) + "T" + e.detail.value)}
        >
          <View className="control">{value.slice(11, 16)}</View>
        </Picker>
      </View>
    </View>
  );
}
export function Toggle({
  value,
  onChange,
  label,
}: {
  value: boolean;
  onChange: (v: boolean) => void;
  label: string;
}) {
  return (
    <View className="toggle row between">
      <Text>{label}</Text>
      <Switch
        checked={value}
        color="#008772"
        onChange={(e) => onChange(e.detail.value)}
        ariaLabel={label}
      />
    </View>
  );
}
export function Empty({
  text = "暂无记录",
  icon = "clipboard",
}: {
  text?: string;
  icon?: string;
}) {
  return (
    <View className="empty">
      <Icon name={icon + "-gray"} size={32} />
      <Text>{text}</Text>
    </View>
  );
}
export function ErrorBox({
  error,
  retry,
}: {
  error: unknown;
  retry?: () => void;
}) {
  return (
    <View className="error-box">
      <Text>{errorText(error)}</Text>
      {retry && (
        <Button className="text-btn" onClick={retry}>
          重试
        </Button>
      )}
      {error instanceof APIError && error.status === 401 && (
        <Button
          className="text-btn"
          onClick={() =>
            open(session()?.mode === "family" ? "bind" : "index", {}, true)
          }
        >
          重新验证
        </Button>
      )}
    </View>
  );
}
export function useLoad<T>(loader: () => Promise<T>) {
  const [data, setData] = useState<T>(),
    [error, setError] = useState<unknown>(),
    [loading, setLoading] = useState(true);
  const mounted = useRef(true),
    sequence = useRef(0),
    loadRef = useRef(loader);
  loadRef.current = loader;
  useEffect(
    () => () => {
      mounted.current = false;
      sequence.current++;
    },
    [],
  );
  async function refresh() {
    const seq = ++sequence.current;
    setLoading(true);
    setError(undefined);
    setData(undefined);
    try {
      const d = await loadRef.current();
      if (mounted.current && seq === sequence.current) setData(d);
    } catch (e) {
      if (mounted.current && seq === sequence.current) setError(e);
    } finally {
      if (mounted.current && seq === sequence.current) setLoading(false);
      Taro.stopPullDownRefresh();
    }
  }
  useDidShow(() => {
    if (!session()) {
      open("index", {}, true);
      return;
    }
    refresh();
  });
  usePullDownRefresh(refresh);
  return { data, setData, error, loading, refresh };
}
export function Status({
  error,
  loading,
  retry,
}: {
  error: unknown;
  loading: boolean;
  retry: () => void;
}) {
  return error ? (
    <ErrorBox error={error} retry={retry} />
  ) : loading ? (
    <View className="loading">
      <View className="spinner" />
      <Text>正在加载…</Text>
    </View>
  ) : null;
}
export function Chips({ items }: { items: string[] }) {
  return (
    <View className="chips">
      {items?.map((t) => (
        <Text className={"chip " + (t === "重点关注" ? "amber" : "")} key={t}>
          {t}
        </Text>
      ))}
    </View>
  );
}
export function Section({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <View className="card">
      <View className="section-head">
        <Text className="section-title">{title}</Text>
        {action}
      </View>
      {children}
    </View>
  );
}
export function Link({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <Button className="text-btn" onClick={onClick}>
      {children}
      <Icon name="right" size={14} />
    </Button>
  );
}
export function PersonAvatar({ name }: { name: string }) {
  return <View className="avatar">{name.slice(-1)}</View>;
}
export const notify = (title: string) =>
  Taro.showToast({ title, icon: "success" });
export const confirm = async (title: string, content: string) =>
  (await Taro.showModal({ title, content, confirmColor: "#008772" })).confirm;
