import { useState, useEffect } from "react";
import {
  App,
  Alert,
  Badge,
  Button,
  Form,
  Input,
  Segmented,
  Switch,
  Table,
  Tabs,
  Tag,
  Typography,
  Grid,
} from "antd";
import { Plus, Search, Building2, Users, History, Upload } from "lucide-react";
import BatchImport from "../shared/BatchImport";
import { api } from "../shared/api";
import { FormModal, TextField, NewPassword } from "../shared/Forms";

const titles = ["账号管理", "社区管理", "操作日志"];
const icons = [Users, Building2, History];
const roles = { admin: "社区管理员", staff: "工作人员" };
const roleOptions = [
  { value: "", label: "未授权" },
  ...Object.entries(roles)
    .reverse()
    .map(([value, label]) => ({ value, label })),
];

function Authorization({ sites, site, row }) {
  const [filter, setFilter] = useState("");
  const grants = Form.useWatch("grants") || {};
  return (
    <>
      <Form.Item
        name="enabled"
        valuePropName="checked"
        label="启用账号"
        extra="关闭后，该账号在所有社区都将无法登录。"
      >
        <Switch />
      </Form.Item>
      <div className="between roleHeading">
        <strong>服务社区与角色</strong>
        <Tag color="cyan">
          已授权 {Object.values(grants).filter(Boolean).length} 个社区
        </Tag>
      </div>
      <Input
        prefix={<Search size={16} />}
        allowClear
        placeholder="搜索服务社区"
        aria-label="搜索服务社区"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        onPressEnter={(e) => e.preventDefault()}
      />
      <div className="roleList">
        {!sites.some((s) => s.name.includes(filter.trim())) && (
          <div className="empty">没有匹配的社区</div>
        )}
        {sites.map((s) => (
          <div
            className="roleLine"
            key={s.id}
            hidden={!s.name.includes(filter.trim())}
          >
            <span>{s.name}</span>
            <Form.Item
              noStyle
              name={["grants", String(s.id)]}
              initialValue={
                row ? row.grants[s.id] || "" : site.id === s.id ? "staff" : ""
              }
            >
              <Segmented aria-label={s.name + "的权限"} options={roleOptions} />
            </Form.Item>
          </div>
        ))}
      </div>
    </>
  );
}

export default function Management({ sites, site, user, refresh }) {
  const { message } = App.useApp();
  const { root } = user;
  const [tab, setTab] = useState(0);
  const [query, setQuery] = useState("");
  const [data, setData] = useState([]);
  const [loading, setLoading] = useState(true);
  const [version, reload] = useState(0);
  const [error, setError] = useState("");
  const [edit, setEdit] = useState();
  const [importing, setImporting] = useState(false);
  const row = edit?.row;
  const remove = edit?.title === "移出本社区";
  const join = edit?.title === "添加已有账号";
  const compact = !Grid.useBreakpoint().md;
  const open = (title, x) => setEdit({ title, row: x });
  useEffect(() => {
    let active = true;
    setError("");
    setData([]);
    setLoading(tab !== 1);
    if (tab !== 1)
      api(tab === 2 ? "audit" : "accounts")
        .then((rows) => {
          if (active) setData(rows);
        })
        .catch((e) => {
          if (active) setError(e.message);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    return () => {
      active = false;
    };
  }, [tab, version]);
  const rows = (tab === 1 ? sites : data).filter((x) =>
    [
      x.username,
      x.name,
      x.action,
      x.site,
      ...sites.filter((s) => x.grants?.[s.id]).map((s) => s.name),
    ]
      .join(" ")
      .toLowerCase()
      .includes(query.trim().toLowerCase()),
  );
  async function save(values) {
    if (tab === 1) {
      await api(
        row ? "sites/" + row.id : "sites",
        row ? "PUT" : "POST",
        values,
      );
      await refresh();
    } else if (join) await api("members", "POST", values);
    else if (remove) await api("members/" + row.id, "DELETE", {});
    else {
      const grants = Object.fromEntries(
        Object.entries(values.grants || {}).filter(([, role]) => role),
      );
      await api(row ? "accounts/" + row.id : "accounts", row ? "PUT" : "POST", {
        ...values,
        grants,
      });
    }
    setQuery("");
    reload((v) => v + 1);
    message.success(edit.title + "成功");
  }
  const identity = (x) => (
    <div className="member">
      <strong>{x.name}</strong>
      <div>{x.username}</div>
    </div>
  );
  const status = (x) => (
    <Badge
      status={x.enabled ? "success" : "default"}
      text={x.enabled ? "已启用" : "已停用"}
    />
  );
  const grants = (x) => (
    <div className="grants">
      {sites
        .filter((s) => x.grants[s.id])
        .map((s) => (
          <Tag
            key={s.id}
            color={x.grants[s.id] === "admin" ? "geekblue" : "cyan"}
          >
            {s.name} · {roles[x.grants[s.id]]}
          </Tag>
        ))}
      {!Object.keys(x.grants).length && "未分配社区"}
    </div>
  );
  const action = (x) =>
    root ? (
      <Button type="link" onClick={() => open("编辑账号", x)}>
        编辑授权
      </Button>
    ) : (
      x.grants[site.id] === "staff" && (
        <Button danger type="link" onClick={() => open("移出本社区", x)}>
          移出本社区
        </Button>
      )
    );
  const columns = [
    [
      {
        title: "姓名 / 账号",
        key: "member",
        render: identity,
        width: 180,
        sorter: (a, b) => a.name.localeCompare(b.name, "zh"),
      },
      {
        title: "服务社区与角色",
        key: "site",
        render: grants,
        filters: sites.map((s) => ({ text: s.name, value: s.id })),
        filterSearch: true,
        onFilter: (id, x) => !!x.grants[id],
      },
      {
        title: "账号状态",
        key: "status",
        width: 135,
        render: status,
        filters: [
          { text: "已启用", value: true },
          { text: "已停用", value: false },
        ],
        onFilter: (v, x) => x.enabled === v,
      },
      { title: "操作", key: "action", width: 130, render: action },
    ],
    [
      {
        title: "社区名称",
        dataIndex: "name",
        sorter: (a, b) => a.name.localeCompare(b.name, "zh"),
      },
      {
        title: "操作",
        key: "action",
        width: 130,
        render: (x) => (
          <Button type="link" onClick={() => open("编辑社区", x)}>
            编辑社区
          </Button>
        ),
      },
    ],
    [
      {
        title: "操作时间",
        dataIndex: "time",
        sorter: (a, b) => a.time.localeCompare(b.time),
      },
      { title: "所属社区", dataIndex: "site", render: (v) => v || "平台" },
      { title: "操作人员", key: "member", render: identity },
      { title: "操作内容", dataIndex: "action" },
      {
        title: "对象编号",
        dataIndex: "target",
        render: (v) => (v ? "#" + v : "—"),
      },
    ],
  ][tab];
  const mobile = [
    {
      title: titles[tab],
      key: "summary",
      render: (x) =>
        tab === 0 ? (
          <div className="mobileItem">
            <div className="between">
              {identity(x)}
              {status(x)}
            </div>
            {grants(x)}
            {action(x)}
          </div>
        ) : (
          <div className="mobileItem">
            {identity(x)}
            {x.time} · {x.site || "平台"}
            <strong>
              {x.action} {x.target && "#" + x.target}
            </strong>
          </div>
        ),
    },
  ];
  return (
    <main className="wrap archive panel management">
      <Tabs
        items={titles.flatMap((label, i) => {
          const Icon = icons[i];
          return i === 1 && !root
            ? []
            : [{ key: String(i), label, icon: <Icon size={17} /> }];
        })}
        activeKey={String(tab)}
        onChange={(k) => {
          setTab(Number(k));
          setQuery("");
        }}
      />
      <div className="toolbar">
        <Input
          prefix={<Search size={17} />}
          allowClear
          value={query}
          aria-label="搜索管理列表"
          onChange={(e) => setQuery(e.target.value)}
          placeholder={
            [
              "搜索姓名、账号或社区",
              "搜索社区名称",
              "搜索操作人、社区或操作内容",
            ][tab]
          }
        />
        {tab === 0 && !root && (
          <Button onClick={() => open("添加已有账号")}>添加已有账号</Button>
        )}
        {root && tab === 1 && (
          <Button
            icon={<Upload size={17} />}
            onClick={() => setImporting(true)}
          >
            批量导入
          </Button>
        )}
        {tab !== 2 && (
          <Button
            type="primary"
            icon={<Plus size={17} />}
            onClick={() => open(tab === 1 ? "新增社区" : "新建账号")}
          >
            {tab === 1 ? "新增社区" : "新建账号"}
          </Button>
        )}
      </div>
      <Typography.Text type="secondary">
        {root ? "全部社区" : site.name} ·{" "}
        {tab === 2 ? "最近 100 条操作" : "共 " + rows.length + " 项"}
      </Typography.Text>
      {error && <Alert showIcon type="error" title={error} />}
      <Table
        key={tab}
        rowKey="id"
        loading={loading}
        dataSource={rows}
        columns={compact && tab !== 1 ? mobile : columns}
        rowClassName="manageRow"
        pagination={{
          defaultPageSize: 10,
          hideOnSinglePage: true,
          showSizeChanger: true,
          showTotal: (n) => "共 " + n + " 项",
        }}
      />
      {root && importing && (
        <BatchImport
          close={() => setImporting(false)}
          complete={async (added, skipped) => {
            setImporting(false);
            setQuery("");
            await refresh();
            message.success(
              "新增 " + added + " 个社区，跳过 " + skipped + " 行",
            );
          }}
        />
      )}
      {edit && (
        <FormModal
          title={edit.title}
          close={() => setEdit(null)}
          save={save}
          danger={remove}
          okText={remove ? "确认移出" : "保存"}
          initialValues={{
            name: row?.name,
            username: row?.username,
            enabled: row?.enabled ?? true,
          }}
        >
          {tab === 1 ? (
            <TextField name="name" label="社区名称" maxLength={48} />
          ) : remove ? (
            <Alert
              type="warning"
              title={"将" + row.name + "移出" + site.name + "？"}
              description="该账号在其他社区的权限将保留。"
              showIcon
            />
          ) : join ? (
            <TextField
              label={"添加至" + site.name + "，角色为工作人员"}
              placeholder="请输入完整账号"
              name="username"
            />
          ) : (
            <>
              <div className="formPair">
                <TextField name="name" label="姓名" maxLength={24} />
                <TextField
                  name="username"
                  label="登录账号"
                  maxLength={40}
                  autoComplete="off"
                />
              </div>
              <NewPassword optional={!!row} />
              {root ? (
                <Authorization {...{ sites, site, row }} />
              ) : (
                <Tag color="cyan">{site.name} · 工作人员</Tag>
              )}
            </>
          )}
        </FormModal>
      )}
    </main>
  );
}
