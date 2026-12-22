import Taro from "@tarojs/taro";
import type { Session } from "./types";
let revision = 0;
export const sessionRevision = () => revision;
export const session = (): Session | undefined =>
  Taro.getStorageSync("anyi_mini_session") || undefined;
export function setSession(s: Session) {
  Taro.setStorageSync("anyi_mini_session", s);
}
export function clearSession() {
  revision++;
  Taro.removeStorageSync("anyi_mini_session");
  Taro.removeStorageSync("anyi_mini_cookies");
}
export async function expireSession(expectedRevision: number) {
  const current = session();
  // An earlier request must not sign out a new login or trigger another redirect.
  if (!current || current.demo || revision !== expectedRevision) return;
  clearSession();
  if (current.mode === "family") {
    await open("bind", current.token ? { token: current.token } : {}, true);
  } else {
    await open("index", {}, true);
  }
}
export const isWorker = () =>
  session()?.sites?.find((s) => s.id === session()?.site)?.role === "caregiver";
export function open(
  page: string,
  params: Record<string, string | number> = {},
  replace = false,
) {
  const url =
    "/pages/" +
    page +
    "/index" +
    (Object.keys(params).length
      ? "?" +
        Object.entries(params)
          .map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(v))
          .join("&")
      : "");
  return replace ? Taro.reLaunch({ url }) : Taro.navigateTo({ url });
}
export const params = () => Taro.getCurrentInstance().router?.params || {};
export function errorText(e: unknown) {
  return e instanceof Error ? e.message : "操作失败，请稍后重试";
}
