import React, { useState } from "react";
import { CalendarCheck, Plus, Pencil, UserRound, Stethoscope, ClipboardCheck, Activity, HandHeart, Eye, EyeOff, ChevronRight, RefreshCw } from "lucide-react";
import { Button, Tabs, Empty, Tooltip } from "antd";
import { today, localTime, kinds } from "../shared/care";
import dayjs from "dayjs";
import SearchBox from "../shared/SearchBox";
const DatePicker = React.lazy(() => import("antd/es/date-picker"));

const icons = {
  问诊: Stethoscope,
  评定: ClipboardCheck,
  治疗: Activity,
  走访: HandHeart,
  预约: CalendarCheck,
};
function dateLabel(at) {
  const day = at.slice(0, 10);
  return day === today()
    ? "今天"
    : day === localTime(new Date(Date.now() - 86400000)).slice(0, 10)
      ? "昨天"
      : day.startsWith(today().slice(0, 4))
        ? day.slice(5).replace("-", "月") + "日"
        : day;
}
export default function Records({ entries, people, open, choose, family = false, refresh }) {
  const [kind, setKind] = useState("");
  const [day, setDay] = useState("");
  const [query, setQuery] = useState("");
  const all = !!people;
  const map = new Map(people?.map((p) => [p.id, p]));
  const filtered = entries.filter(
    (r) =>
      (!kind || kind === r.kind) &&
      r.at.startsWith(day) &&
      (!all ||
        [map.get(r.resident).name, r.title, r.author, r.body]
          .join(" ")
          .includes(query.trim())),
  );
  return (
    <section className="panel records">
      <div className="between heading">
        <h2>{all ? "服务记录" : "服务动态"}</h2>
        {family ? (
          <Button type="link" onClick={refresh} icon={<RefreshCw size={16} />}>
            刷新
          </Button>
        ) : (
          <Button
            type="primary"
            onClick={() => open("新增记录", null, kind)}
            icon={<Plus size={18} />}
          >
            新增记录
          </Button>
        )}
      </div>
      {all && (
        <SearchBox
          value={query}
          onChange={setQuery}
          placeholder="搜索长者、记录内容或记录人"
        />
      )}
      <div className="recordFilters">
        <Tabs
          activeKey={kind || "all"}
          onChange={(k) => setKind(k === "all" ? "" : k)}
          items={["", ...kinds].map((k) => ({
            key: k || "all",
            label: (
              <>
                {k || "全部"}
                {kind === k && <small>{filtered.length}</small>}
              </>
            ),
          }))}
        />
        {!family && (
          <React.Suspense fallback={<div className="filterDay" />}>
            <DatePicker
              className="filterDay"
              aria-label="按日期筛选"
              placeholder="全部日期"
              maxDate={dayjs(today())}
              onChange={(d) => setDay(d ? d.format("YYYY-MM-DD") : "")}
            />
          </React.Suspense>
        )}
      </div>
      <div className="timeline">
        {filtered.map((r, i) => {
          const Icon = icons[r.kind];
          return (
            <article key={r.id || i} className={"kind" + kinds.indexOf(r.kind)}>
              <time dateTime={r.at} title={r.at.replace("T", " ")}>
                <b>{dateLabel(r.at)}</b> {r.at.slice(11)}
              </time>
              <div className="track">
                <span>
                  <Icon size={20} />
                </span>
              </div>
              <div className="note">
                <div className="noteHead">
                  <span className="tag">{r.kind}</span>
                  <h3>{r.title}</h3>
                  {all && (
                    <button className="link" onClick={() => choose(r.resident)}>
                      {map.get(r.resident).name}
                      <ChevronRight size={14} />
                    </button>
                  )}
                  {!family && (
                    <Tooltip title="编辑记录">
                      <Button
                        type="text"
                        className="edit"
                        aria-label={"编辑" + r.title}
                        onClick={() => open("编辑记录", r)}
                        icon={<Pencil size={16} />}
                      />
                    </Tooltip>
                  )}
                </div>
                <p>{r.body}</p>
                <div className="meta">
                  <UserRound />
                  {r.author}
                  {!family && (
                    <>
                      <i />
                      {r.visible ? (
                        <>
                          <Eye />
                          家属可见
                        </>
                      ) : (
                        <>
                          <EyeOff />
                          仅内部可见
                        </>
                      )}
                    </>
                  )}
                </div>
              </div>
            </article>
          );
        })}
        {!filtered.length && (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description={family ? "暂无相关的共享记录" : "暂无符合条件的记录"}
          />
        )}
      </div>
    </section>
  );
}
