import Safety from "./Safety";
import { ShieldCheck } from "lucide-react";
import React, { useEffect, useState } from "react";
import {
  Users,
  LayoutDashboard,
  ClipboardList,
  CalendarClock,
  Settings,
  Building2,
  ChevronDown,
  LogOut,
  KeyRound,
  ArrowRight,
} from "lucide-react";
import { api } from "../shared/api";
import "./portal.css";
import "./login.css";

const Dashboard = React.lazy(() => import("./Dashboard"));
const Plan = React.lazy(() => import("../plan/Plan"));
const roles = {
  caregiver: "工作人员",
  root: "超级管理员",
  admin: "社区管理员",
  staff: "工作人员",
};
import {
  Alert,
  Button,
  Checkbox,
  Dropdown,
  Form,
  Popover,
  Select,
  Spin,
} from "antd";
import {
  LockKeyhole,
  UserRound,
  QrCode,
  NotebookTabs,
  HandHeart,
  UsersRound,
} from "lucide-react";
import { FormModal, NewPassword, TextField } from "../shared/Forms";
const Management = React.lazy(() => import("../admin/Management"));

const accountKey = "anyi.remembered-account";
function savedAccount() {
  try {
    return localStorage.getItem(accountKey) || "";
  } catch {
    return "";
  }
}
function Login({ Brand, refresh }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [username] = useState(savedAccount);
  async function login({ username, password, remember }) {
    if (busy) return;
    setBusy(true);
    try {
      await api("login", "POST", { username, password });
      try {
        if (remember) localStorage.setItem(accountKey, username.trim());
        else localStorage.removeItem(accountKey);
      } catch {
        /* Login still works when persistent storage is disabled. */
      }
      sessionStorage.removeItem("community");
      await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="signIn">
      <div className="scenery" aria-hidden="true" />
      <Brand />
      <section className="signInIntro">
        <h1>社区养老服务平台</h1>
        <div className="services">
          <span>
            <NotebookTabs />
            长者档案
          </span>
          <span>
            <HandHeart />
            社区服务
          </span>
          <span>
            <UsersRound />
            家属共享
          </span>
        </div>
      </section>
      <section className="loginCard" aria-labelledby="welcome-title">
        <h2 id="welcome-title">
          欢迎回来
          <svg aria-hidden="true" viewBox="0 0 36 36">
            <path fill="#85bd77" d="M9 29C-1 23 0 12 4 6q11 7 5 23" />
            <path fill="#1aa588" d="M13 30Q13 9 34 8 31 29 13 30" />
          </svg>
        </h2>
        <p>请使用工作人员账号登录</p>
        <Form
          onFinish={login}
          layout="vertical"
          requiredMark={false}
          size="large"
          initialValues={{ username, remember: !!username }}
          onValuesChange={() => setError("")}
        >
          <TextField
            name="username"
            label="账号"
            prefix={<UserRound size={19} />}
            autoComplete="username"
            placeholder="请输入账号"
          />
          <TextField
            name="password"
            label="密码"
            secret
            prefix={<LockKeyhole size={19} />}
            autoComplete="current-password"
            placeholder="请输入密码"
          />
          <div className="signInOptions">
            <Form.Item noStyle name="remember" valuePropName="checked">
              <Checkbox>记住账号</Checkbox>
            </Form.Item>
            <Popover
              trigger="click"
              placement="topRight"
              title="忘记密码"
              content={
                <div style={{ maxWidth: 225 }}>
                  请联系平台管理员重置密码。重置后，请使用新密码重新登录。
                </div>
              }
            >
              <Button type="link" size="small">
                忘记密码？
              </Button>
            </Popover>
          </div>
          {error && <Alert title={error} showIcon type="error" />}
          <Button
            className="signInSubmit"
            type="primary"
            block
            htmlType="submit"
            loading={busy}
          >
            登录 <ArrowRight size={19} />
          </Button>
        </Form>
        <div className="familyNote">
          <QrCode size={17} />
          家属可直接扫描长者专属二维码查看
        </div>
      </section>
    </main>
  );
}

export function Portal({ Staff, Brand }) {
  const [session, setSession] = useState();
  const [error, setError] = useState("");
  const [page, setPage] = useState("工作台");
  const [initial, setInitial] = useState();
  const [menu, setMenu] = useState(false);
  const [password, setPassword] = useState(false);

  function navigate(next, id) {
    setPage(next);
    setInitial(id);
    setMenu(false);
  }
  async function refresh() {
    try {
      const next = await api("me");
      if (!next.sites.some((s) => s.id === Number(sessionStorage.community)))
        sessionStorage.community = next.sites[0]?.id || 0;
      setSession(next);
      setError("");
    } catch (e) {
      if (e.status === 401) {
        setSession(null);
        navigate("工作台");
        setPassword(false);
        setError("");
      } else setError(e.message);
    }
  }
  useEffect(() => {
    refresh();
    const show = (e) => navigate("长者档案", e.detail);
    const reset = () => {
      navigate("工作台");
      refresh();
    };
    const safety = (e) => navigate("平安守护", e.detail);
    window.addEventListener("open-safety", safety);
    window.addEventListener("open-person", show);
    window.addEventListener("refresh-login", reset);

    return () => {
      window.removeEventListener("open-safety", safety);
      window.removeEventListener("open-person", show);
      window.removeEventListener("refresh-login", reset);
    };
  }, []);
  useEffect(() => {
    if (!session) return;
    const timer = setInterval(refresh, 60000);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [session]);
  if (error)
    return (
      <main className="empty">
        {error}
        <button className="btn" onClick={refresh}>
          重试
        </button>
      </main>
    );
  if (session === undefined) return <main className="empty">正在加载…</main>;
  if (!session) return <Login Brand={Brand} refresh={refresh} />;
  const { user, sites } = session;
  const site = sites.find((s) => s.id === Number(sessionStorage.community));
  const admin = ["root", "admin"].includes(site?.role);
  const worker = site?.role === "caregiver";
  const current = worker && page !== "平安守护" ? "工作人员工作台" : page;
  const tabs = worker
    ? [
        ["工作人员工作台", CalendarClock],
        ["平安守护", ShieldCheck],
      ]
    : [
        ["工作台", LayoutDashboard],
        ["长者档案", Users],
        ["服务记录", ClipboardList],
        ["提醒预约", CalendarClock],
        ["平安守护", ShieldCheck],
        ...(admin ? [["系统管理", Settings]] : []),
      ];
  const logout = async () => {
    try {
      await api("logout", "POST", {});
      await refresh();
    } catch (e) {
      setError(e.message);
    }
  };
  return (
    <>
      <header>
        <div className="wrap bar">
          <Brand />
          {site && (
            <nav>
              {tabs.map(([t, Icon]) => (
                <button
                  key={t}
                  aria-pressed={current === t}
                  onClick={() => navigate(t)}
                >
                  <Icon />
                  {t}
                </button>
              ))}
            </nav>
          )}
          <div className="account">
            {site && (
              <Select
                className="switchSite"
                aria-label="切换社区"
                prefix={<Building2 size={17} />}
                showSearch={{ optionFilterProp: "label" }}
                value={site.id}
                popupMatchSelectWidth={230}
                options={sites.map((s) => ({ label: s.name, value: s.id }))}
                onChange={(id) => {
                  sessionStorage.community = id;
                  navigate("工作台");
                  setSession({ ...session });
                }}
              />
            )}
            <Dropdown
              trigger={["click"]}
              open={menu}
              onOpenChange={setMenu}
              placement="bottomRight"
              menu={{
                items: [
                  {
                    key: "user",
                    disabled: true,
                    label: user.name + " · " + user.username,
                  },
                  { type: "divider" },
                  {
                    key: "password",
                    icon: <KeyRound size={16} />,
                    label: "修改密码",
                  },
                  {
                    key: "logout",
                    icon: <LogOut size={16} />,
                    label: "退出登录",
                  },
                ],
                onClick: ({ key }) => {
                  setMenu(false);
                  if (key === "password") setPassword(true);
                  if (key === "logout") logout();
                },
              }}
            >
              <button
                className="who"
                aria-label="个人菜单"
                aria-expanded={menu}
              >
                <b>{user.name[0]}</b>
                <div>
                  {user.name}
                  <div>{roles[site?.role]}</div>
                </div>
                <ChevronDown size={16} />
              </button>
            </Dropdown>
          </div>
        </div>
      </header>
      {!site ? (
        <main className="empty">
          尚未分配服务社区，请联系管理员。
          <button className="btn" onClick={refresh}>
            刷新授权
          </button>
        </main>
      ) : (
        <React.Fragment
          key={user.id + "-" + site.id + "-" + site.role + "-" + page}
        >
          {page === "平安守护" ? (
            <Safety worker={worker} initial={initial} />
          ) : worker || page === "提醒预约" ? (
            <Plan
              initialResident={worker ? undefined : initial}
              admin={admin}
              worker={worker}
              user={user}
            />
          ) : page === "工作台" ? (
            <Dashboard
              site={site}
              multi={sites.filter((s) => s.role !== "caregiver").length > 1}
              go={(next, id, targetSite) => {
                if (targetSite && targetSite !== site.id) {
                  sessionStorage.community = targetSite;
                  setSession({ ...session });
                }
                navigate(next, id);
                window.scrollTo(0, 0);
              }}
            />
          ) : page === "系统管理" && admin ? (
            <React.Suspense
              fallback={
                <div className="empty">
                  <Spin />
                </div>
              }
            >
              <Management {...{ sites, site, user, refresh }} />
            </React.Suspense>
          ) : (
            <Staff
              site={site}
              all={page === "服务记录"}
              author={user.name}
              initialId={initial}
            />
          )}
        </React.Fragment>
      )}
      {password && (
        <FormModal
          title="修改密码"
          close={() => setPassword(false)}
          save={async (v) => {
            await api("password", "PUT", v);
            await refresh();
          }}
        >
          <TextField
            secret
            name="old"
            label="原密码"
            autoComplete="current-password"
          />
          <NewPassword />
          <p>修改后，请在所有设备上重新登录。</p>
        </FormModal>
      )}
    </>
  );
}
