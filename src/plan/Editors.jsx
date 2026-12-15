import { useEffect, useState } from "react";
import { Alert, Button, Form, Input, InputNumber, Select, Switch } from "antd";
import { FormModal, TextField } from "../shared/Forms";
import { today, localTime } from "../shared/care";

const required = [{ required: true, message: "请填写此项" }];
const options = (list) =>
  list.map((x) =>
    typeof x === "string"
      ? { value: x, label: x }
      : { value: x.id, label: x.name },
  );
function Choice({
  name,
  label,
  list,
  multiple = false,
  optional = false,
  ...props
}) {
  return (
    <Form.Item name={name} label={label} rules={optional ? [] : required}>
      <Select
        mode={multiple ? "multiple" : undefined}
        showSearch={{ optionFilterProp: "label" }}
        options={options(list)}
        {...props}
      />
    </Form.Item>
  );
}
function Booking({ data, row, request }) {
  const form = Form.useFormInstance();
  const service = Form.useWatch("service", form);
  const starts = Form.useWatch("starts", form);
  const [available, setAvailable] = useState([]);
  const [hint, setHint] = useState("");
  useEffect(() => {
    let stale = false;
    setAvailable([]);
    if (!service || !starts) return;
    setHint("正在查询空闲工作人员…");
    const t = setTimeout(
      () =>
        request("available", { service, starts, id: row.id })
          .then((list) => {
            if (stale) return;
            setAvailable(list);
            const current = form.getFieldValue("worker");
            if (!list.some((x) => x.id === current))
              form.setFieldValue(
                "worker",
                list.length === 1 ? list[0].id : undefined,
              );
            setHint(list.length ? "" : "该时段暂无可预约工作人员，请更换时间");
          })
          .catch((e) => {
            if (!stale) setHint(e.message);
          }),
      180,
    );
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [service, starts]);
  return (
    <>
      <Choice
        name="service"
        label="服务项目"
        list={data.services
          .filter((s) => s.enabled)
          .map((s) => ({ ...s, name: s.name + " · " + s.minutes + " 分钟" }))}
      />
      <p>{data.services.find((s) => s.id === service)?.description}</p>
      <TextField
        type="datetime-local"
        name="starts"
        label="预约时间（北京时间）"
        min={localTime()}
      />
      <Choice
        name="worker"
        label="空闲工作人员"
        placeholder={hint || "选择工作人员"}
        disabled={!available.length}
        list={available}
      />
      {hint && <p>{hint}</p>}
      <TextField name="address" label="服务地址" maxLength={160} />
      <TextField name="note" label="备注" optional maxLength={500} />
    </>
  );
}
function Reminder() {
  const frequency = Form.useWatch("frequency");
  const form = Form.useFormInstance();
  const kind = Form.useWatch("kind");
  const [interval, setIntervalHours] = useState(2);
  function repeat() {
    const start = mins(form.getFieldValue("times")?.[0] || "08:00");
    const times = [];
    for (let value = start; value < 1440; value += interval * 60)
      times.push(clock(value));
    form.setFieldValue("times", times);
  }
  return (
    <>
      <Choice
        name="kind"
        label="类型"
        list={["吃药", "锻炼", "生日", "喝水", "用餐", "复诊", "自定义"]}
      />
      <TextField name="title" label="提醒标题" maxLength={60} />
      <TextField name="note" label="说明" optional maxLength={300} />
      <div className="formPair">
        <TextField name="first" label="开始日期" type="date" />
        <Choice
          name="frequency"
          label="重复"
          list={["一次", "每天", "每周", "每月", "每年"]}
        />
      </div>
      {frequency !== "一次" && (
        <TextField type="date" name="last" label="结束日期（选填）" optional />
      )}
      {kind === "喝水" && (
        <div className="repeatTimes">
          每
          <InputNumber
            min={1}
            max={12}
            precision={0}
            value={interval}
            onChange={setIntervalHours}
          />
          小时
          <Button disabled={!interval || interval < 1} onClick={repeat}>
            从首个时间排到当天结束
          </Button>
        </div>
      )}
      <Form.List name="times">
        {(fields, { add, remove }) => (
          <>
            {fields.map((f) => (
              <div className="clockField" key={f.key}>
                <Form.Item label="提醒时间" name={f.name} rules={required}>
                  <Input type="time" />
                </Form.Item>
                {fields.length > 1 && (
                  <Button onClick={() => remove(f.name)}>移除</Button>
                )}
              </div>
            ))}
            {fields.length < 24 && (
              <Button onClick={() => add("12:00")}>＋ 添加时间</Button>
            )}
          </>
        )}
      </Form.List>
    </>
  );
}
const week = ["一", "二", "三", "四", "五", "六", "日"].map((d, i) => ({
  name: "周" + d,
  id: i + 1,
}));
const clock = (n) =>
  String(Math.floor(n / 60)).padStart(2, "0") +
  ":" +
  String(n % 60).padStart(2, "0");
const mins = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
function Worker({ data }) {
  const all = Form.useWatch("all");
  return (
    <>
      <Alert
        type="info"
        showIcon
        title="保存后该账号在本社区将使用工作人员工作台，仅可查看负责的长者及当前预约对象。"
      />
      <Choice
        name="services"
        label="可提供的服务"
        multiple
        optional
        list={data.services}
      />
      <Choice
        name="residents"
        label="负责的长者"
        multiple
        optional
        list={data.people.map((p) => ({ ...p, name: p.name + " · " + p.area }))}
      />
      <Form.Item name="enabled" label="接受预约" valuePropName="checked">
        <Switch />
      </Form.Item>
      <Form.Item name="all" label="全天可约" valuePropName="checked">
        <Switch />
      </Form.Item>
      {!all && (
        <div className="formPair">
          <TextField name="open" type="time" label="上班" />
          <TextField name="close" type="time" label="下班" />
        </div>
      )}
      <Choice name="weekdays" label="工作日" multiple list={week} />
      <Form.Item name="buffer" label="服务后预留时间（分钟）" rules={required}>
        <InputNumber min={0} max={240} precision={0} />
      </Form.Item>
      <Form.List name="holidays">
        {(fields, { add, remove }) => (
          <>
            {fields.map((f) => (
              <div key={f.key} className="clockField">
                <Form.Item name={f.name} label="临时休息日" rules={required}>
                  <Input type="date" />
                </Form.Item>
                <Button onClick={() => remove(f.name)}>移除</Button>
              </div>
            ))}
            <Button onClick={() => add(today())}>＋ 添加休息日</Button>
          </>
        )}
      </Form.List>
    </>
  );
}
export default function Editor({ edit, close, save, data, request, person }) {
  const { action, row = {}, title } = edit;
  const config = row.config || {};
  const pick = ["book", "rule"].includes(action);
  const initial = {
    enabled: true,
    minutes: 60,
    first: row.first_day || today(),
    last: row.last_day || "",
    kind: "吃药",
    frequency: "每天",
    times: ["08:00"],
    ...row,
    resident: row.resident || person || undefined,
    starts: row.starts?.slice(0, 16),
    ...(action === "worker"
      ? {
          weekdays: week.map((x) => x.id),
          buffer: 0,
          ...config,
          open: clock(config.opens ?? 540),
          close: clock(config.closes === 1440 ? 1080 : (config.closes ?? 1080)),
          all: !config.opens && (!config.closes || config.closes === 1440),
        }
      : {}),
  };
  async function submit(values) {
    const body = {
      ...values,
      id: row.id,
      action,
      resident: row.resident || values.resident || person,
    };
    if (action === "worker") {
      body.worker = row.id;
      body.opens = values.all ? 0 : mins(values.open);
      body.closes = values.all ? 1440 : mins(values.close);
      if (body.opens >= body.closes) throw Error("下班时间应晚于上班时间");
    }
    if (action === "rule" && values.frequency === "一次") body.last = "";
    await save(body);
  }
  return (
    <FormModal
      title={title}
      initialValues={initial}
      close={close}
      save={submit}
      okText={action === "book" ? "确认预约" : "保存"}
    >
      {pick && (
        <Choice
          name="resident"
          label="长者"
          list={data.people}
          disabled={!!row.id || data.people.length === 1}
        />
      )}
      {action === "book" && <Booking data={data} row={row} request={request} />}
      {action === "rule" && <Reminder />}
      {action === "worker" && <Worker data={data} />}
      {action === "service" && (
        <>
          <TextField name="name" label="服务名称" maxLength={40} />
          <TextField
            name="description"
            label="服务方式与介绍"
            optional
            maxLength={240}
          />
          <Form.Item name="minutes" label="服务时长（分钟）" rules={required}>
            <InputNumber min={1} max={1440} precision={0} />
          </Form.Item>
          <Form.Item name="enabled" valuePropName="checked" label="开放预约">
            <Switch />
          </Form.Item>
        </>
      )}
      {["finish", "cancel", "absent"].includes(action) && (
        <TextField
          name="reason"
          label={action === "finish" ? "服务情况（写入内部服务记录）" : "原因"}
          maxLength={500}
        />
      )}
    </FormModal>
  );
}
