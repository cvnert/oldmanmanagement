import React, { useEffect, useState } from "react";
import { Alert, Button, Input } from "antd";
import { api } from "../shared/api";
import Brand from "../shared/Brand";
import Loading from "../shared/Loading";
import Monitoring from "../care/Monitoring";
import Profile from "../care/Profile";
import Records from "../care/Records";
import Plan from "../plan/Plan";
import Safety from "./Safety";
import Videos from "../care/Videos";

export default function Family() {
  const [token, setToken] = useState(location.hash.slice(1));
  useEffect(() => {
    document.title = "我的照护 · 安颐照护";
    const change = () => setToken(location.hash.slice(1));
    window.addEventListener("hashchange", change);
    return () => window.removeEventListener("hashchange", change);
  }, []);
  if (token.startsWith("invite="))
    return <Invitation key={token} invite={token.slice(7)} />;
  return <Device key={token} token={token} />;
}

function Invitation({ invite }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function bind() {
    setBusy(true);
    try {
      const res = await api("family", "POST", { mode: "redeem", invite });
      if (!res.token) throw new Error("邀请无效");
      location.replace(location.pathname + "#" + res.token);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <main className="family">
      <Brand />
      <h2>确认绑定此浏览器</h2>
      <p>
        仅在本人设备上确认。绑定后可查看长者共享资料。如需使用小程序，请改用小程序内扫码，勿重复绑定。
      </p>
      {error && <Alert type="error" message={error} />}
      <Button type="primary" loading={busy} onClick={bind}>
        确认绑定
      </Button>
    </main>
  );
}

function Device({ token }) {
  const [data, setData] = useState();
  const [error, setError] = useState("");
  const [locked, setLocked] = useState(false);
  const [code, setCode] = useState("");
  const seq = React.useRef(0);
  function lock(e) {
    setData(null);
    setLocked(e.status === 401);
    setError(e.message);
  }
  async function load() {
    const n = ++seq.current;
    try {
      const next = await api("family", "POST", { token });
      if (n === seq.current) {
        setData(next);
        setLocked(false);
        setError("");
      }
    } catch (e) {
      if (n === seq.current) lock(e);
    }
  }
  async function verify(e) {
    e.preventDefault();
    try {
      await api("family", "POST", { token, code });
      setCode("");
      await load();
    } catch (e) {
      lock(e);
    }
  }
  useEffect(() => {
    load();
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, []);
  if (locked)
    return (
      <main className="family">
        <Brand />
        <form className="pairing" onSubmit={verify}>
          <h1>首次使用，验证设备</h1>
          <p>
            请向工作人员索取一次性授权码。验证后，本设备可直接扫码使用，请勿在公共设备上绑定。
          </p>
          <Input
            size="large"
            aria-label="授权码"
            placeholder="输入 12 位授权码"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          {error && error !== "请先验证设备" && (
            <Alert type="warning" title={error} />
          )}
          <Button
            size="large"
            type="primary"
            htmlType="submit"
            disabled={!code.trim()}
          >
            验证并进入
          </Button>
        </form>
      </main>
    );
  if (!data) return <Loading error={error} />;
  return (
    <main className="family">
      <div className="between">
        <Brand />
        {data.community}
      </div>
      <Safety token={token} onLock={lock} />
      <Plan token={token} onLock={lock} />
      <Profile p={data.person} />
      <Videos token={token} onLock={lock} />
      {data.measurements.length > 0 && (
        <Monitoring shared={data.measurements} />
      )}
      <Records entries={data.entries} family refresh={load} />
      <footer>仅限本人和授权家属使用，请勿转发二维码或授权码</footer>
    </main>
  );
}
