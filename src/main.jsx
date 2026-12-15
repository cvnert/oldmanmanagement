import React, { useState, useEffect } from "react";
import { createRoot } from "react-dom/client";
import {
  Upload,
  Plus,
  Search,
  SlidersHorizontal,
  MapPin,
  QrCode,
  Pencil,
  CalendarDays,
  UserRound,
  Phone,
  House,
  Stethoscope,
  ClipboardCheck,
  Activity,
  HandHeart,
  Eye,
  EyeOff,
  ChevronRight,
  ArrowLeft,
  RefreshCw,
} from "lucide-react";
import { kinds, livings, today, localTime } from "../shared";
import Avatar from "./Avatar";
import {
  ConfigProvider,
  App,
  Button,
  Input,
  Dropdown,
  Tabs,
  Empty,
  Spin,
  Tooltip,
} from "antd";
import zhCN from "antd/locale/zh_CN";
import dayjs from "dayjs";
import "dayjs/locale/zh-cn";
dayjs.locale("zh-cn");
const BatchImport = React.lazy(() => import("./BatchImport"));
const Dialog = React.lazy(() => import("./Dialog"));
const DatePicker = React.lazy(() => import("antd/es/date-picker"));
const Portal = React.lazy(() =>
  import("./Portal").then((m) => ({ default: m.Portal })),
);
import { api } from "./api";
import "./style.css";

function Brand() {
  return (
    <div className="brand">
      <img src="/logo.svg" width="38" alt="" />
      安颐照护
    </div>
  );
}

function SearchBox({ value, onChange, placeholder }) {
  return (
    <Input
      prefix={<Search size={17} />}
      allowClear
      aria-label={placeholder}
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

function Directory({ people, selected, choose, add, onImport }) {
  const [query, setQuery] = useState("");
  const [living, setLiving] = useState("");

  useEffect(() => {
    document
      .querySelector(".person[aria-pressed=true]")
      ?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const filtered = people.filter(
    (p) =>
      (p.name + p.area).toLowerCase().includes(query.trim().toLowerCase()) &&
      (!living || living === p.living),
  );
  return (
    <aside className="panel">
      <div className="listTop">
        <div className="between">
          <h2>
            长者列表 <small>{filtered.length}</small>
          </h2>
          <div className="directoryActions">
            <Button type="link" onClick={onImport} icon={<Upload size={15} />}>
              批量导入
            </Button>
            <Button type="link" onClick={add} icon={<Plus size={17} />}>
              新增长者
            </Button>
          </div>
        </div>
        <div className="row">
          <SearchBox
            value={query}
            onChange={setQuery}
            placeholder="搜索姓名、小区"
          />
          <Dropdown
            trigger={["click"]}
            placement="bottomRight"
            menu={{
              selectable: true,
              selectedKeys: [living || "all"],
              onClick: ({ key }) => setLiving(key === "all" ? "" : key),
              items: ["全部居住情况", ...livings].map((label, i) => ({
                key: i ? label : "all",
                label,
              })),
            }}
          >
            <Button
              aria-label="筛选居住情况"
              type={living ? "primary" : "default"}
              icon={<SlidersHorizontal size={17} />}
            />
          </Dropdown>
        </div>
        {living && (
          <Button type="link" size="small" onClick={() => setLiving("")}>
            {living} · 清除筛选
          </Button>
        )}
      </div>
      <div className="list">
        {filtered.map((p) => (
          <button
            key={p.id}
            aria-pressed={p.id === selected}
            className="person"
            onClick={() => choose(p.id)}
          >
            <Avatar p={p} />
            <div>
              <strong>{p.name}</strong>
              <span>
                {p.sex}
                <i />
                {p.age} 岁
              </span>
            </div>
            <span className="area">
              <MapPin size={16} />
              {p.area}
            </span>
          </button>
        ))}
        {!filtered.length && (
          <div className="empty">
            {people.length ? "没有匹配的长者" : "暂无长者档案"}
          </div>
        )}
      </div>
    </aside>
  );
}

function Profile({ p, open }) {
  const readOnly = !open;
  const items = [
    ...(readOnly
      ? [
          [MapPin, "居住小区", p.area],
          [House, "居住情况", p.living],
        ]
      : []),
    [CalendarDays, "建档日期", p.registered],
    [UserRound, "紧急联系人", p.contact],
    [Phone, "联系电话", p.phone],
  ];
  return (
    <section className="panel profile">
      <div className="identity">
        <Avatar p={p} />
        <div>
          <div className="row">
            <h1>{p.name}</h1>
            <span className="status">在册</span>
          </div>
          <div className="details">
            <span>{p.sex}</span>
            <i />
            {p.age} 岁
            {!readOnly && (
              <>
                <i />
                <span>
                  <MapPin size={17} />
                  {p.area}
                </span>
                <i />
                <span>
                  <House size={17} />
                  {p.living}
                </span>
              </>
            )}
          </div>
        </div>
      </div>
      {!readOnly && (
        <div className="actions">
          <Button onClick={() => open("编辑档案")} icon={<Pencil size={16} />}>
            编辑档案
          </Button>
          <Button
            color="primary"
            variant="outlined"
            onClick={() => open("家属二维码")}
            icon={<QrCode size={17} />}
          >
            家属二维码
          </Button>
        </div>
      )}
      <div className="facts">
        {items.map(([Icon, k, v]) => (
          <div key={k}>
            <span>
              <Icon size={15} />
              {k}
            </span>
            <b>{v || "未填写"}</b>
          </div>
        ))}
      </div>
    </section>
  );
}

const icons = {
  问诊: Stethoscope,
  评定: ClipboardCheck,
  治疗: Activity,
  走访: HandHeart,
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
function Records({ entries, people, open, choose, family = false, refresh }) {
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

function Staff({ all, author, initialId, site }) {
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

function Loading({ error }) {
  return (
    <main className="empty">
      <Brand />
      {error || "正在加载…"}
      {error && (
        <button className="btn" onClick={() => location.reload()}>
          重试
        </button>
      )}
    </main>
  );
}
function Family() {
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

const theme = {
  token: {
    colorPrimary: "#008571",
    colorLink: "#007f70",
    colorText: "#182f36",
    colorTextSecondary: "#5b717c",
    colorBorder: "#d9e4e4",
    colorBgLayout: "#f3f7f7",
    borderRadius: 9,
    controlHeight: 39,
    controlHeightLG: 46,
    fontFamily: '"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif',
  },
  components: {
    Button: { autoInsertSpace: false, primaryShadow: "0 2px 4px #00786216" },
    Table: { headerBg: "#f3f8f7", rowHoverBg: "#f5fcfa" },
    Modal: { titleFontSize: 19 },
    Form: { itemMarginBottom: 18 },
  },
};
createRoot(document.getElementById("root")).render(
  <ConfigProvider
    theme={theme}
    locale={zhCN}
    button={{ autoInsertSpace: false }}
  >
    <App>
      <React.Suspense
        fallback={
          <div className="empty">
            <Spin />
          </div>
        }
      >
        {location.pathname === "/family" ? (
          <Family />
        ) : (
          <Portal Staff={Staff} Brand={Brand} />
        )}
      </React.Suspense>
    </App>
  </ConfigProvider>,
);
