import React, { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { App, Spin } from "antd";
import { api } from "../shared/api";
import Loading from "../shared/Loading";
import Directory from "./Directory";
import Monitoring from "./Monitoring";
import Profile from "./Profile";
import Records from "./Records";
import Videos from "./Videos";
const BatchImport = React.lazy(() => import("../shared/BatchImport"));
const Dialog = React.lazy(() => import("./Dialog"));

export default function Staff({ all, author, initialId, site }) {
  const [importing, setImporting] = useState(false);
  const [data, setData] = useState();
  const [id, setId] = useState(initialId);
  const [error, setError] = useState();
  const [modal, setModal] = useState();

  const [detail, setDetail] = useState(!!initialId);
  const [listKey, reset] = useState(0);
  const { message: notice } = App.useApp();
  useEffect(() => {
    api("data")
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);
  if (!data) return <Loading error={error} />;
  const { people, entries } = data;
  const p = people.find((p) => p.id === id) || people[0];
  const open = (title, entry, kind) => setModal({ title, entry, kind });
  function choose(id) {
    setId(id);
    if (all)
      window.dispatchEvent(new CustomEvent("open-person", { detail: id }));
    setDetail(true);
    window.scrollTo(0, 0);
  }
  async function done(message, newId) {
    if (newId) {
      setData(await api("data"));
      if (!all) {
        choose(newId);
        if (modal.title === "新增长者") reset((v) => v + 1);
      }
    }
    setModal(null);
    notice.success(message);
  }
  return (
    <>
      {all && p ? (
        <main className="wrap archive">
          <Records
            people={people}
            entries={entries}
            choose={choose}
            open={open}
          />
        </main>
      ) : (
        <main className={"wrap layout " + (detail ? "detail" : "")}>
          <Directory
            key={listKey}
            selected={p?.id}
            people={people}
            choose={choose}
            add={() => open("新增长者")}
            onImport={() => setImporting(true)}
          />
          <div className="right">
            {p ? (
              <>
                <button className="back link" onClick={() => setDetail(false)}>
                  <ArrowLeft size={17} />
                  长者列表
                </button>
                <Profile p={p} open={open} />
                <Monitoring key={"monitor" + p.id} person={p} />
                <Videos key={"videos" + p.id} person={p} people={people} />
                <Records
                  key={p.id}
                  entries={entries.filter((e) => e.resident === p.id)}
                  open={open}
                />
              </>
            ) : (
              <div className="panel empty">
                <button
                  className="btn primary"
                  onClick={() => open("新增长者")}
                >
                  建立第一份档案
                </button>
              </div>
            )}
          </div>
        </main>
      )}
      {importing && (
        <React.Suspense fallback={<Spin fullscreen />}>
          <BatchImport
            site={site}
            close={() => setImporting(false)}
            complete={async (added, skipped, first) => {
              setImporting(false);
              notice.success(
                "新增 " + added + " 份长者档案，跳过 " + skipped + " 行",
              );
              try {
                setData(await api("data"));
                if (first) {
                  setId(first);
                  reset((v) => v + 1);
                }
              } catch {
                notice.warning("导入已完成，列表加载失败，请刷新页面");
              }
            }}
          />
        </React.Suspense>
      )}
      {modal && (
        <React.Suspense fallback={<Spin fullscreen />}>
          <Dialog
            author={author}
            {...modal}
            p={p}
            people={people}
            all={all}
            done={done}
            close={() => setModal(null)}
          />
        </React.Suspense>
      )}
    </>
  );
}
