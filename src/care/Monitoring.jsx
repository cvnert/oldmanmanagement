import { Fragment, useEffect, useState } from "react";
import {
  App,
  Button,
  Alert,
  Form,
  Checkbox,
  InputNumber,
  Input,
  Select,
  Segmented,
  Pagination,
} from "antd";
import { Plus, HeartPulse, Pencil, ChevronDown, ChevronUp } from "lucide-react";
import dayjs from "dayjs";
import { localTime, today } from "../shared/care";
import { FormModal } from "../shared/Forms";
import { api } from "../shared/api";
import Trend from "../shared/Trend";
import "./monitor.css";

const metrics = [
  {
    name: "血压",
    unit: "mmHg",
    keys: ["systolic", "diastolic"],
    labels: ["收缩压", "舒张压"],
  },
  { name: "血糖", unit: "mmol/L", keys: ["glucose"] },
  { name: "心率", unit: "次/分", keys: ["pulse"] },
  { name: "体重", unit: "kg", keys: ["weight"] },
];
const display = (row, m) => m.keys.map((k) => row[k]).join("/");
const stamp = (r) => r.at.slice(0, 16).replace("T", " ");
function Editor({ person, row, close, reload }) {
  const { message } = App.useApp();
  async function save(values) {
    const body = {
      ...values,
      resident: person.id,
      timing: values.glucose != null ? values.timing : "",
    };
    await api(
      row.id ? "measurements/" + row.id : "measurements",
      row.id ? "PUT" : "POST",
      body,
    );
    message.success("已保存监测记录");
    reload();
  }
  return (
    <FormModal
      title={(row.id ? "编辑" : "新增") + "监测 · " + person.name}
      close={close}
      save={save}
      okText="保存监测"
      initialValues={{
        ...row,
        at: row.at?.slice(0, 16) || localTime(),
        visible: !!row.visible,
      }}
    >
      <Form.Item
        label="测量时间（北京时间）"
        name="at"
        rules={[{ required: true, message: "请选择测量时间" }]}
      >
        <Input name="at" type="datetime-local" max={localTime()} />
      </Form.Item>
      <p className="measureHint">
        至少填写一项，未测项目留空。血压需同时填写两项。
      </p>
      <div className="formPair">
        {metrics.map(({ keys, labels, name, unit }) => (
          <Fragment key={name}>
            {keys.map((k, i) => (
              <Form.Item
                key={k}
                name={k}
                label={(labels?.[i] || name) + "（" + unit + "）"}
              >
                <InputNumber
                  style={{ width: "100%" }}
                  name={k}
                  placeholder="未测"
                  min={0}
                  precision={["glucose", "weight"].includes(k) ? 2 : 0}
                  controls={false}
                />
              </Form.Item>
            ))}
            {name === "血糖" && (
              <Form.Item shouldUpdate noStyle>
                {({ getFieldValue }) => (
                  <Form.Item
                    label="血糖测量时段"
                    name="timing"
                    rules={[
                      {
                        required: getFieldValue("glucose") != null,
                        message: "请选择测量时段",
                      },
                    ]}
                  >
                    <Select
                      placeholder="请选择"
                      allowClear
                      options={[
                        "空腹",
                        "餐前",
                        "餐后2小时",
                        "随机",
                        "其他",
                      ].map((value) => ({ value, label: value }))}
                    />
                  </Form.Item>
                )}
              </Form.Item>
            )}
          </Fragment>
        ))}
      </div>
      <Form.Item label="测量备注" name="note">
        <Input.TextArea
          name="note"
          maxLength={300}
          rows={2}
          placeholder="如测量条件、设备等（选填）"
        />
      </Form.Item>
      <Form.Item name="visible" valuePropName="checked">
        <Checkbox name="shareMeasurement">家属可见（含本次测量备注）</Checkbox>
      </Form.Item>
    </FormModal>
  );
}

export default function Monitoring({ person, shared }) {
  const [data, setData] = useState();
  const [error, setError] = useState("");
  const [version, refresh] = useState(0);
  const [open, setOpen] = useState(false);
  const [row, edit] = useState();
  const [idx, select] = useState(() =>
    Math.max(
      0,
      metrics.findIndex((m) => shared?.[0]?.[m.keys[0]] != null),
    ),
  );
  const [days, range] = useState(30);
  const [page, paginate] = useState(1);
  const rows = shared || data;
  const active = metrics[idx];
  useEffect(() => {
    if (!person) return;
    let live = true;
    setError("");
    api("people/" + person.id + "/measurements")
      .then((d) => {
        if (live) {
          setData(d);
          if (version === 0 || !d.some(r=>r[active.keys[0]]!=null)) {
            const i = metrics.findIndex((m) => d[0]?.[m.keys[0]] != null);
            if (i >= 0) select(i);
          }
        }
      })
      .catch((e) => {
        if (live) setError(e.message);
      });
    return () => {
      live = false;
    };
  }, [person?.id, version]);
  const start = dayjs(today())
    .subtract(days - 1, "day")
    .format("YYYY-MM-DD");
  const filtered = open
    ? rows?.filter((r) => r.at >= start && r[active.keys[0]] != null) || []
    : [];
  const points = filtered
    .slice()
    .reverse()
    .map((r) => ({
      time: Date.parse(r.at + "Z"),
      label: stamp(r) + (idx === 1 ? " · " + r.timing : ""),
      values: active.keys.map((k) => r[k]),
    }));
  const current = Math.min(page, Math.ceil((rows?.length || 1) / 5));
  return (
    <section className="panel monitor">
      <div className="between">
        <h2>
          <HeartPulse size={20} color="#008571" />
          健康监测
        </h2>
        {person && (
          <Button
            type="primary"
            icon={<Plus size={16} />}
            onClick={() => edit({})}
          >
            新增监测
          </Button>
        )}
      </div>
      {error ? (
        <Alert
          type="warning"
          title={error}
          action={<Button onClick={() => refresh((v) => v + 1)}>重试</Button>}
        />
      ) : !rows?.length ? (
        <p className="measureHint">
          {rows ? "暂无监测记录，可录入血压、血糖、心率和体重。" : "正在加载…"}
        </p>
      ) : (
        <>
          <div className="latestMeasures">
            {metrics.map((m, i) => {
              const r = rows.find((r) => r[m.keys[0]] != null);
              return (
                <button
                  key={m.name}
                  aria-pressed={open && idx === i}
                  onClick={() => {
                    select(i);
                    setOpen(true);
                  }}
                >
                  <span>
                    {m.name} <small>{m.unit}</small>
                  </span>
                  <b>{r ? display(r, m) : "—"}</b>
                  <small>
                    {r ? stamp(r).slice(5) : "暂无数据"} {i === 1 && r?.timing}
                  </small>
                </button>
              );
            })}
          </div>
          <button
            className="toggleHistory"
            onClick={() => setOpen(!open)}
            aria-expanded={open}
          >
            {open ? "收起详情" : "查看趋势与历史记录"}
            {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
          {open && (
            <>
              <div className="between trendHeader">
                <h3>{active.name}趋势</h3>
                <Segmented
                  options={[7, 30, 180].map((value) => ({
                    value,
                    label: value === 180 ? "近180天" : "近" + value + "天",
                  }))}
                  value={days}
                  onChange={range}
                />
              </div>
              {points.length ? (
                <Trend
                  key={idx + "-" + days}
                  points={points}
                  labels={active.labels || [active.name]}
                  unit={active.unit}
                />
              ) : (
                <p className="measureHint">这段时间没有{active.name}记录</p>
              )}
              <h3>全部监测记录 · {rows.length}</h3>
              {rows.slice((current - 1) * 5, current * 5).map((r, i) => (
                <div className="measureRow" key={r.id || i}>
                  <div className="between">
                    <strong>{stamp(r)}</strong>
                    {person && (
                      <Button
                        size="small"
                        type="text"
                        aria-label="编辑监测"
                        icon={<Pencil size={15} />}
                        onClick={() => edit(r)}
                      >
                        编辑
                      </Button>
                    )}
                  </div>
                  <div>
                    {metrics
                      .filter((m) => r[m.keys[0]] != null)
                      .map((m) => (
                        <span key={m.name}>
                          {m.name}
                          {m.name === "血糖" ? "（" + r.timing + "）" : ""}{" "}
                          {display(r, m)} {m.unit}
                        </span>
                      ))}
                  </div>
                  {r.note && <p>{r.note}</p>}
                  {person && (
                    <small>
                      {r.author} · {r.visible ? "家属可见" : "仅内部可见"}
                    </small>
                  )}
                </div>
              ))}
              <Pagination
                size="small"
                hideOnSinglePage
                showSizeChanger={false}
                total={rows.length}
                current={current}
                pageSize={5}
                onChange={paginate}
              />
            </>
          )}
        </>
      )}
      {row && (
        <Editor
          person={person}
          row={row}
          close={() => edit(null)}
          reload={() => {
            paginate(1);
            refresh((v) => v + 1);
          }}
        />
      )}
    </section>
  );
}
