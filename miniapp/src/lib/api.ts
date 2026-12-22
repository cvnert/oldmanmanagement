import Taro from "@tarojs/taro";
import {
  session,
  setSession,
  clearSession,
  sessionRevision,
  expireSession,
} from "./session";
import { demoRequest } from "./demo";
import type { Board, Command, Family, Person, Entry, Session } from "./types";
declare const API_BASE: string;
declare const CLOUD_ENV: string;
declare const CLOUD_SERVICE: string;
let cloudInitialized = false;
export class APIError extends Error {
  constructor(
    message: string,
    public status: number,
    public routeMissing = false,
  ) {
    super(message);
  }
}
export async function api<T = any>(
  path: string,
  method: "GET" | "POST" | "PUT" | "DELETE" = "GET",
  body?: unknown,
): Promise<T> {
  const s = session();
  if (s?.demo) return demoRequest(path, method, body) as T;
  const requestRevision = sessionRevision();
  const native = process.env.TARO_ENV === "weapp";
  const jars: Record<string, string> =
    Taro.getStorageSync("anyi_mini_cookies") || {};
  const header: Record<string, string> = {
    "Content-Type": "application/json",
    "X-Community": String(s?.site || 0),
  };
  if (native) {
    const selected = Object.entries(jars).filter(([name]) =>
      path === "family"
        ? name.startsWith("anyi_device_")
        : name === "anyi_session",
    );
    header.Cookie = selected.map(([k, v]) => k + "=" + v).join("; ");
  }
  const throughCloud = native && !!CLOUD_ENV && !!CLOUD_SERVICE;
  let r: {
    statusCode: number;
    data: unknown;
    header?: Record<string, any>;
    cookies?: unknown;
  };
  try {
    if (throughCloud) {
      if (!cloudInitialized) {
        Taro.cloud.init({ traceUser: false });
        cloudInitialized = true;
      }
      r = await Taro.cloud.callContainer({
        config: { env: CLOUD_ENV },
        path: "/api/" + path,
        method,
        data: body,
        header: { ...header, "X-WX-SERVICE": CLOUD_SERVICE },
        timeout: 15000,
      });
    } else {
      r = await Taro.request({
        url: API_BASE.replace(/\/$/, "") + "/api/" + path,
        method,
        data: body,
        header,
        timeout: 18000,
      });
    }
  } catch {
    throw new APIError(
      native && !throughCloud && /^https?:\/\/(127\.0\.0\.1|localhost)(:|\/|$)/.test(API_BASE)
        ? "当前版本尚未接通账号服务，请返回首页选择工作人员演示或家属演示"
        : "暂时无法连接服务，请稍后重试或联系社区工作人员",
      0,
    );
  }
  if (r.statusCode === 401 && path !== "login") {
    // Keep the API error available if navigation fails.
    await expireSession(requestRevision).catch(() => {});
  }
  if (native && r.statusCode !== 401 && sessionRevision() === requestRevision) {
    const headers = r.header || {};
    const cookieHeader = Object.entries(headers).find(
      ([name]) => name.toLowerCase() === "set-cookie",
    )?.[1];
    const raw =
      Array.isArray(r.cookies) || typeof r.cookies === "string"
        ? r.cookies
        : cookieHeader || [];
    const latest: Record<string, string> =
      Taro.getStorageSync("anyi_mini_cookies") || {};
    for (const cookie of Array.isArray(raw) ? raw : [raw]) {
      for (const part of String(cookie).split(/,(?=\s*anyi_)/)) {
        const match = part.trim().match(/^(anyi_[^=]+)=([^;]*)/);
        if (match) {
          if (/Max-Age=0|Max-Age=-1/i.test(part) || !match[2])
            delete latest[match[1]];
          else latest[match[1]] = match[2];
        }
      }
    }
    Taro.setStorageSync("anyi_mini_cookies", latest);
  }
  // H5 turns a non-JSON response into null. WeChat can return the raw text.
  const missingRoute = r.statusCode === 404 || r.statusCode === 405;
  let data: any;
  try {
    data = typeof r.data === "string" ? JSON.parse(r.data) : r.data;
  } catch {
    // Go's default missing-route response is plain text. A missing record is JSON.
    throw new APIError(
      "服务暂时不可用，请稍后重试",
      r.statusCode,
      missingRoute,
    );
  }
  if (r.statusCode >= 400)
    throw new APIError(
      data?.error || "操作失败，请重试",
      r.statusCode,
      missingRoute && data == null,
    );
  return data as T;
}
export async function login(username: string, password: string) {
  clearSession();
  await api("login", "POST", { username, password });
  const me = await api("me");
  setSession({ mode: "staff", demo: false, ...me, site: me.sites[0]?.id });
}
export async function staff() {
  const s = session();
  if (!s || s.mode !== "staff") throw new APIError("请先登录", 401);
  const me = await api("me");
  const current = session();
  if (
    !current ||
    current.mode !== "staff" ||
    current.demo !== s.demo ||
    current.user?.id !== s.user?.id
  )
    throw new APIError("登录状态已变化，请重新进入", 401);
  const site = me.sites.find((x: any) => x.id === current.site) || me.sites[0];
  const next: Session = { ...current, ...me, site: site?.id };
  setSession(next);
  if (!site) throw new Error("尚未分配服务社区，请联系管理员");
  return next;
}
export async function board(): Promise<Board> {
  const s = session();
  return s?.mode === "family"
    ? api("family", "POST", { token: s.token, mode: "board" })
    : api("plan");
}
export async function plan(command: Command) {
  const s = session();
  return s?.mode === "family"
    ? api("family", "POST", { token: s.token, mode: "change", command })
    : api("plan", "POST", command);
}
export async function available(
  command: Command,
): Promise<{ id: number; name: string }[]> {
  const s = session();
  return s?.mode === "family"
    ? api("family", "POST", { token: s.token, mode: "available", command })
    : api("available", "POST", command);
}
export const family = (): Promise<Family> =>
  api("family", "POST", { token: session()?.token });
export async function directory(): Promise<{
  people: Person[];
  entries: Entry[];
  limited: boolean;
}> {
  const s = await staff();
  const worker = s.sites?.find((x) => x.id === s.site)?.role === "caregiver";
  if (worker) {
    const b = await board();
    return { people: b.people, entries: [], limited: true };
  }
  return { ...(await api("data")), limited: false };
}
