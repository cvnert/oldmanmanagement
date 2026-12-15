import React, { useEffect, useState } from "react";
import { api } from "../shared/api";
import Brand from "../shared/Brand";
import Loading from "../shared/Loading";
import Profile from "../care/Profile";
import Records from "../care/Records";

export default function Family() {
  const [data, setData] = useState();
  const [error, setError] = useState();
  const sequence = React.useRef(0);
  async function load() {
    const id = ++sequence.current;
    setError("");
    setData(null);
    try {
      const result = await api("family", "POST", {
        token: location.hash.slice(1),
      });
      if (sequence.current === id) setData(result);
    } catch (e) {
      if (sequence.current === id) setError(e.message);
    }
  }
  useEffect(() => {
    document.title = "家属查看 · 安颐照护";
    load();
    window.addEventListener("hashchange", load);
    window.addEventListener("focus", load);
    return () => {
      window.removeEventListener("hashchange", load);
      window.removeEventListener("focus", load);
    };
  }, []);
  if (!data) return <Loading error={error} />;
  const { person: p, entries } = data;
  return (
    <main className="family">
      <div className="between">
        <Brand />
        {data.community}
      </div>
      <Profile p={p} />
      <Records entries={entries} family refresh={load} />
      <footer>仅供家属查看，请勿转发二维码或链接</footer>
    </main>
  );
}
