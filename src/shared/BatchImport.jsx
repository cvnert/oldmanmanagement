import { useState } from "react";
import {
  Alert,
  Button,
  Input,
  Modal,
  Segmented,
  Table,
  Tag,
  Upload,
} from "antd";
import { Download, FileSpreadsheet, UploadCloud } from "lucide-react";
import { api } from "./api";

function encode(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(",")[1]);
    reader.onerror = () => reject(new Error("无法读取文件，请重新选择"));
    reader.readAsDataURL(file);
  });
}

export default function BatchImport({ close, complete, site }) {
  const people = !!site;
  const path = people ? "people" : "sites";
  const unit = people ? " 份档案" : " 个社区";
  const [mode, setMode] = useState("上传文件");
  const [text, setText] = useState("");
  const [rows, setRows] = useState();
  const [source, setSource] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const accepted = rows?.filter((row) => !row.issue) || [];
  async function template() {
    setError("");
    try {
      const res = await fetch("/api/" + path + "/template", {
        headers: { "X-Community": sessionStorage.community },
      });
      if (!res.ok) throw new Error("无法下载模板，请确认登录状态后重试");
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.download = people ? "长者档案导入模板.xlsx" : "社区导入模板.xlsx";
      a.href = url;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (e) {
      setError(e.message);
    }
  }
  async function preview(file) {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      if (file && file.size > 2 * 1024 * 1024)
        throw new Error("文件超过 2 MB，请拆分后再试");
      if (new Blob([text]).size > 2 * 1024 * 1024 && !file)
        throw new Error("名单过长，请拆分后再试");
      const body = file
        ? {
            format: file.name.split(".").pop().toLowerCase(),
            file: await encode(file),
          }
        : { format: "text", text };
      const list = await api(path + "/preview", "POST", body);
      setSource(file?.name || "粘贴名单");
      setRows(list);
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  async function submit() {
    if (!rows) return preview();
    if (!accepted.length || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api(
        path + "/import",
        "POST",
        people
          ? { rows: accepted, site: site.id }
          : { names: accepted.map((row) => row.name) },
      );
      await complete(result.added, rows.length - result.added, result.first);
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  function back() {
    if (busy) return;
    setError("");
    if (rows) setRows(null);
    else close();
  }
  return (
    <Modal
      title={people ? "批量导入长者档案" : "批量导入社区"}
      open
      centered
      className="careModal importSites"
      width={people && rows ? 800 : 640}
      mask={{ closable: false }}
      onCancel={() => !busy && close()}
      closable={!busy}
      footer={
        <div className="importActions">
          <Button disabled={busy} onClick={back}>
            {rows ? "上一步" : "取消"}
          </Button>
          {(rows || mode === "粘贴名单") && (
            <Button
              key={rows ? "confirm" : "preview"}
              type="primary"
              loading={busy}
              onClick={submit}
              disabled={rows ? !accepted.length : !text.trim()}
            >
              {rows ? "确认导入 " + accepted.length + unit : "预览名单"}
            </Button>
          )}
        </div>
      }
    >
      {people && (
        <div className="importTarget">
          导入至 <strong>{site.name}</strong> · 仅新建档案，保留已有内容
        </div>
      )}
      {rows ? (
        <div className="preview">
          <p>
            {source} · 共 {rows.length} 行
          </p>
          <Alert
            type={accepted.length === rows.length ? "success" : "warning"}
            showIcon
            title={
              "可新增 " +
              accepted.length +
              unit +
              "，跳过 " +
              (rows.length - accepted.length) +
              " 行"
            }
          />
          <Table
            size="small"
            rowKey="line"
            tableLayout="fixed"
            dataSource={rows}
            pagination={{
              pageSize: 8,
              showSizeChanger: false,
              hideOnSinglePage: true,
              simple: true,
            }}
            columns={[
              { title: "行号", dataIndex: "line", width: 56 },
              {
                title: people ? "长者信息" : "社区名称",
                dataIndex: "name",
                render: (name, x) =>
                  people ? (
                    <div className="importPerson">
                      <strong>{name || "未填写姓名"}</strong> · {x.sex || "—"} ·{" "}
                      {x.age ? x.age + " 岁" : "—"}
                      <div>
                        {x.area || "未填写小区"} · {x.living || "未登记"} ·{" "}
                        {x.registered || "—"}
                      </div>
                      {(x.contact || x.phone) && (
                        <div>
                          {x.contact} {x.phone}
                        </div>
                      )}
                    </div>
                  ) : (
                    name || "—"
                  ),
              },
              {
                title: "检查结果",
                dataIndex: "issue",
                width: 146,
                filters: [
                  { text: "可新增", value: "ok" },
                  { text: "将跳过", value: "skip" },
                ],
                onFilter: (value, row) => !!row.issue === (value === "skip"),
                render: (issue) => (
                  <Tag color={issue ? "orange" : "green"}>
                    {issue || "可新增"}
                  </Tag>
                ),
              },
            ]}
          />
        </div>
      ) : (
        <>
          <div className="between importMode">
            <Segmented
              options={["上传文件", "粘贴名单"]}
              value={mode}
              disabled={busy}
              onChange={(v) => {
                setMode(v);
                setError("");
              }}
            />
            <Button
              type="link"
              icon={<Download size={16} />}
              onClick={template}
            >
              下载 Excel 模板
            </Button>
          </div>
          {mode === "上传文件" ? (
            <Upload.Dragger
              accept=".xlsx,.csv"
              disabled={busy}
              showUploadList={false}
              beforeUpload={(file, list) => {
                if (list.length > 1) setError("每次请选择一个文件");
                else preview(file);
                return Upload.LIST_IGNORE;
              }}
            >
              <div className="importDrop">
                {busy ? (
                  <FileSpreadsheet size={36} />
                ) : (
                  <UploadCloud size={36} />
                )}
                <strong>
                  {busy ? "正在检查名单…" : "点击选择文件，或将文件拖到这里"}
                </strong>
                <p>支持 .xlsx 和 UTF-8 CSV，最大 2 MB</p>
              </div>
            </Upload.Dragger>
          ) : (
            <Input.TextArea
              aria-label={people ? "长者名单" : "社区名单"}
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={7}
              disabled={busy}
              placeholder={
                people
                  ? "可从 Excel 复制多行，用制表符分列，如\n王芳\t女\t72\t春晖家园"
                  : "每行一个社区，例如\n春晖社区\n桂花社区"
              }
            />
          )}
          {people ? (
            <div className="importTips">
              <p>
                <strong>必填</strong>　姓名、性别（男 / 女）、年龄、所属小区。
              </p>
              <p>
                <strong>选填</strong>
                　建档日期（YYYY-MM-DD）、居住情况、紧急联系人、联系电话。
              </p>
              <p>
                {mode === "上传文件"
                  ? "请使用模板，仅导入首张工作表。"
                  : "从表格复制时可包含表头，无表头时请按上述顺序分列。"}
                每次最多 1000 行。
              </p>
              <p>
                建档日期默认今天，居住情况默认未登记。社区内四项必填信息相同的档案会跳过，请单独核对。
              </p>
            </div>
          ) : (
            <div className="importTips">
              <p>每行填写一个社区名称，最多 48 个字符，每次最多 1000 行。</p>
              {mode === "上传文件" && (
                <p>
                  请只填写第一列，表头为“社区名称”。Excel 仅读取首张工作表。
                </p>
              )}
              <p>已有社区和重复名称会自动跳过，确认后才会创建社区。</p>
            </div>
          )}
        </>
      )}
      {error && <Alert type="error" title={error} showIcon />}
    </Modal>
  );
}
