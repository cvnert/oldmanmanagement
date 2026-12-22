import React, { useEffect, useState } from "react";
import {
  Button,
  Card,
  Input,
  Select,
  Space,
  Table,
  Tag,
  Modal,
  Form,
  Switch,
  Alert,
  message,
} from "antd";
import { api } from "../shared/api";

const pending = ["超时待核实", "跟进中", "待签到"];
const results = [
  "电话确认",
  "上门确认",
  "家属确认",
  "无法联系",
  "需要协助",
  "转交跟进",
];
const options = (xs) => xs.map((value) => ({ label: value, value }));
const group = (r) => (r.checked ? "已确认" : r.status);
const past = (r) =>
  r.history.filter((h) => h.day !== r.day && pending.includes(h.status));
export default function Safety({ worker, initial }) {
  const [rows, setRows] = useState([]),
    [query, search] = useState(""),
    [filter, select] = useState("全部"),
    [modal, show] = useState(null),
    [busy, save] = useState(false),
    [error, setError] = useState("");
  async function load(openID) {
    try {
      const data = await api("safety");
      setRows(data);
      const selected = data.find((r) => r.id === openID);
      if (selected && !worker) show({ row: selected, type: "设置" });
      setError("");
    } catch (e) {
      setError(e.message);
    }
  }
  useEffect(() => {
    load(initial);
    const t = setInterval(load, 30000);
    return () => clearInterval(t);
  }, []);
  async function submit(v) {
    save(true);
    try {
      await api("safety", "POST", { resident: modal.row.id, ...v });
      show(null);
      message.success("已保存");
      await load();
    } catch (e) {
      message.error(e.message);
    } finally {
      save(false);
    }
  }
  const matches = (r, f) =>
    f === "全部" || group(r) === f || (f === "往日未结" && past(r).length);
  const row = modal?.row;
  return (
    <Card title="平安守护" extra={<Button onClick={() => load()}>刷新</Button>}>
      {error && <Alert type="error" message={error} />}
      <p>北京时间 · 超时表示尚未确认，请联系核实。请同时检查往日未结事项。</p>
      <Space wrap style={{ marginBottom: 18 }}>
        {["全部", ...pending, "已确认", "暂停", "未开启", "往日未结"].map(
          (f) => (
            <Button
              key={f}
              danger={f === "超时待核实"}
              type={filter === f ? "primary" : "default"}
              onClick={() => select(f)}
            >
              {f} {rows.filter((r) => matches(r, f)).length}
            </Button>
          ),
        )}
        <Input.Search
          allowClear
          placeholder="姓名、小区或负责人"
          onChange={(e) => search(e.target.value)}
        />
      </Space>
      <Table
        rowKey="id"
        scroll={{ x: 840 }}
        dataSource={rows
          .filter(
            (r) =>
              matches(r, filter) &&
              [r.name, r.area, r.worker].join(" ").includes(query.trim()),
          )
          .sort(
            (a, b) =>
              ((pending.indexOf(a.status) + 4) % 4) -
              ((pending.indexOf(b.status) + 4) % 4),
          )}
        columns={[
          {
            title: "长者",
            render: (_, r) => (
              <>
                {r.name} · {r.living}
              </>
            ),
          },
          { title: "小区", dataIndex: "area" },
          { title: "负责人", dataIndex: "worker" },
          { title: "紧急联系电话", dataIndex: "phone" },
          { title: "截止", dataIndex: "deadline" },
          {
            title: "今日",
            render: (_, r) => (
              <Tag
                color={
                  r.checked
                    ? "green"
                    : r.status === "超时待核实"
                      ? "red"
                      : "blue"
                }
              >
                {r.status} {r.escalation}{" "}
                {r.checked || (r.status === "暂停" ? "至" + r.pause : "")}
              </Tag>
            ),
          },
          {
            title: "操作",
            render: (_, r) => (
              <Space>
                {pending.includes(r.status) && (
                  <Button
                    onClick={() => show({ row: r, type: "跟进", day: r.day })}
                  >
                    跟进
                  </Button>
                )}
                <Button
                  danger={!!past(r).length}
                  onClick={() => show({ row: r, type: "记录" })}
                >
                  记录{past(r).length ? " · 未结" + past(r).length : ""}
                </Button>
                {!worker && (
                  <Button onClick={() => show({ row: r, type: "设置" })}>
                    设置
                  </Button>
                )}
              </Space>
            ),
          },
        ]}
      />
      {row && (
        <Modal
          open
          footer={null}
          onCancel={() => show(null)}
          title={row.name + " · " + modal.type + " " + (modal.day || "")}
        >
          {modal.type === "记录" ? (
            <div style={{ maxHeight: "60vh", overflow: "auto" }}>
              {!row.history.length && "暂无记录"}
              {row.history.map((h) => (
                <Card size="small" key={h.day}>
                  {h.day}　{h.day === row.day ? row.status : h.status}{" "}
                  {h.checked}
                  {pending.includes(h.status) && (
                    <Button
                      size="small"
                      onClick={() => show({ row, type: "跟进", day: h.day })}
                    >
                      跟进
                    </Button>
                  )}
                  {h.events?.map((e, i) => (
                    <p key={i}>
                      {e.at} {e.actor} · {e.result} {e.note}
                    </p>
                  ))}
                </Card>
              ))}
            </div>
          ) : (
            <Form
              layout="vertical"
              onFinish={submit}
              initialValues={{
                ...row,
                day: modal.day,
                personal: row.devices?.find((d) => d.personal)?.id || 0,
              }}
            >
              {modal.type === "设置" ? (
                <>
                  <Form.Item
                    name="enabled"
                    label="每日平安守护"
                    valuePropName="checked"
                  >
                    <Switch />
                  </Form.Item>
                  <Form.Item
                    name="deadline"
                    label="签到截止时间（北京时间）"
                    rules={[{ required: true }]}
                  >
                    <Input type="time" />
                  </Form.Item>
                  <Form.Item
                    name="personal"
                    label="长者本人设备（其余设备均记为家属确认）"
                  >
                    <Select
                      options={[
                        { value: 0, label: "尚未指定" },
                        ...(row.devices || []).map((d) => ({
                          value: d.id,
                          label: d.label + " #" + d.id,
                        })),
                      ]}
                    />
                  </Form.Item>
                  <Form.Item
                    name="pause"
                    label="请假至（含当天，清空立即恢复）"
                  >
                    <Input type="date" />
                  </Form.Item>
                  <Form.Item name="reason" label="暂停原因">
                    <Input maxLength={80} placeholder="如外出、住院" />
                  </Form.Item>
                </>
              ) : (
                <>
                  <Form.Item name="day" hidden>
                    <Input />
                  </Form.Item>
                  <Form.Item
                    name="result"
                    label="核实结果"
                    rules={[{ required: true }]}
                  >
                    <Select options={options(results)} />
                  </Form.Item>
                  <Form.Item name="note" label="内部备注">
                    <Input.TextArea maxLength={300} />
                  </Form.Item>
                </>
              )}
              <Button htmlType="submit" type="primary" loading={busy}>
                保存
              </Button>
            </Form>
          )}
        </Modal>
      )}
    </Card>
  );
}
