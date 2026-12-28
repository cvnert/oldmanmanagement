import { tagChoices } from "./Tags";
import { useEffect, useState } from "react";
import { Download, Smartphone, UserRound } from "lucide-react";
import {
  Alert,
  Button,
  Checkbox,
  DatePicker,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Segmented,
  Select,
  Spin,
} from "antd";
import dayjs from "dayjs";
import { kinds, livings, today, localTime } from "../shared/care";
import { api } from "../shared/api";
import { FormModal, TextField } from "../shared/Forms";
import QRCode from "qrcode";

const required = [{ required: true, message: "请填写此项" }];

function ProfileFields({ people }) {
  return (
    <>
      <div className="formPair">
        <TextField
          label="姓名"
          name="name"
          maxLength={24}
          placeholder="请输入姓名"
        />
        <Form.Item name="sex" label="性别" rules={required}>
          <Segmented block options={["男", "女"]} />
        </Form.Item>
        <Form.Item name="age" label="年龄" rules={required}>
          <InputNumber
            name="age"
            min={1}
            max={125}
            precision={0}
            placeholder="周岁"
          />
        </Form.Item>
        <TextField
          label="所属小区"
          name="area"
          maxLength={24}
          placeholder="如松柏花园"
        />
        <Form.Item label="建档日期" name="registered" rules={required}>
          <DatePicker maxDate={dayjs(today())} />
        </Form.Item>
        <Form.Item label="居住情况" name="living" rules={required}>
          <Select options={livings.map((value) => ({ value, label: value }))} />
        </Form.Item>
        <TextField
          label="出生日期（自动提醒生日）"
          name="birthday"
          type="date"
          max={today()}
          optional
        />
        <TextField
          label="紧急联系人"
          optional
          name="contact"
          maxLength={40}
          placeholder="姓名及关系"
        />
        <TextField
          label="联系电话"
          optional
          name="phone"
          type="tel"
          maxLength={24}
          placeholder="选填"
        />
      </div>
      <Form.Item
        name="tags"
        label="长者标签（仅工作人员可见）"
        rules={[
          {
            validator: (_, values = []) =>
              values.every((v) => v.trim() && [...v.trim()].length <= 16)
                ? Promise.resolve()
                : Promise.reject(new Error("每个标签限1至16字")),
          },
        ]}
      >
        <Select
          mode="tags"
          allowClear
          options={tagChoices(people, true)}
          maxCount={10}
          tokenSeparators={["，", ","]}
          placeholder="选择标签，或输入新标签后按回车"
        />
      </Form.Item>
    </>
  );
}

function EntryFields({ entry, all, people, author, owner, defaultType }) {
  const type = Form.useWatch("kind") || defaultType;
  const example = {
    问诊: "社区健康问诊",
    走访: "上门走访",
    预约: "预约服务",
    评定: "日常生活能力评定",
    治疗: "下肢康复训练",
  };
  return (
    <>
      {all && !entry ? (
        <Form.Item label="长者" name="resident" rules={required}>
          <Select
            showSearch={{ optionFilterProp: "label" }}
            placeholder="选择或搜索长者"
            options={people.map((p) => ({
              value: p.id,
              label: p.name + " · " + p.area,
            }))}
          />
        </Form.Item>
      ) : (
        <div className="recordOwner">
          <UserRound size={17} />
          {owner.name} · {owner.area}
        </div>
      )}
      <Form.Item name="kind">
        <Segmented options={kinds} block />
      </Form.Item>
      <TextField
        name="title"
        label={type + "项目"}
        maxLength={60}
        placeholder={"如" + example[type]}
      />
      <div className="formPair">
        <Form.Item name="at" label="记录时间" rules={required}>
          <DatePicker
            showTime={{ format: "HH:mm" }}
            format="YYYY-MM-DD HH:mm"
            maxDate={dayjs(today())}
          />
        </Form.Item>
        <Form.Item label="记录人">
          <Input value={entry?.author || author} readOnly />
        </Form.Item>
      </div>
      <Form.Item
        name="body"
        label={type + "内容"}
        rules={[
          { required: true, whitespace: true, message: "请填写记录内容" },
        ]}
      >
        <Input.TextArea
          name="body"
          showCount
          rows={4}
          maxLength={3000}
          placeholder={
            type === "评定"
              ? "请填写评定结果、分数及变化情况"
              : "请填写" + type + "过程及相关情况"
          }
        />
      </Form.Item>
      <Form.Item name="visible" valuePropName="checked">
        <Checkbox name="visible">家属可见</Checkbox>
      </Form.Item>
    </>
  );
}
function Share({ p, done }) {
  const [share, setShare] = useState();
  const [error, setError] = useState();

  const [label, setLabel] = useState("");
  const [code, setCode] = useState("");
  const [invitation, setInvitation] = useState();
  const [personal, setPersonal] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!invitation) return;
    const timeout = setTimeout(
      () => setInvitation(null),
      Math.max(0, invitation.until - Date.now()),
    );
    return () => clearTimeout(timeout);
  }, [invitation]);
  async function authorize(id, invite = false) {
    if (busy) return;
    setBusy(true);
    const until = Date.now() + 900000;
    try {
      const result = await api("devices", "POST", {
        resident: p.id,
        label,
        id,
        invite,
        personal: invite && personal,
      });
      if (invite && result.invite) {
        const image =
          result.miniCode ||
          (await QRCode.toDataURL(result.url, { width: 640, margin: 4 }));
        setInvitation({ image, mini: !!result.miniCode, label, until });
      }
      setPersonal(false);
      setCode(result.code || "");
      setLabel("");
      setError("");
      const fresh = await api(path);
      setShare((prev) => ({ ...prev, devices: fresh.devices }));
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const path = "share/" + p.id;
  useEffect(() => {
    api(path, "POST", {})
      .then(async (info) => {
        const qr = await QRCode.toDataURL(info.url, { width: 640, margin: 4 });
        setShare({ ...info, qr });
      })
      .catch((e) => setError(e.message));
  }, [path]);
  async function revoke() {
    try {
      await api(path, "DELETE", {});
      done("二维码已停用");
    } catch (e) {
      setError(e.message);
    }
  }
  return (
    <div className="qr">
      <h3>
        {p.name} · {p.area}
      </h3>
      {share ? (
        <>
          <div className="pairControls">
            <Input
              aria-label="设备使用人"
              placeholder="使用人，如本人、女儿小李"
              maxLength={32}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
          </div>
          {share.invitations && (
            <>
              <Checkbox
                checked={personal}
                onChange={(e) => {
                  setPersonal(e.target.checked);
                  setLabel(e.target.checked ? "本人" : "");
                }}
              >
                长者本人设备
              </Checkbox>
              <Button
                type="primary"
                loading={busy}
                disabled={!label.trim()}
                onClick={() => authorize(undefined, true)}
              >
                生成专属邀请
              </Button>
              <Modal
                open={!!invitation}
                title={invitation?.label + " · 专属邀请"}
                footer={null}
                onCancel={() => setInvitation(null)}
                destroyOnHidden
              >
                {invitation && (
                  <div style={{ textAlign: "center" }}>
                    <img
                      width={260}
                      src={invitation.image}
                      alt="一次性绑定邀请"
                    />
                    <p>
                      {invitation.mini
                        ? "微信扫一扫，确认绑定小程序"
                        : "小程序内扫码可绑定小程序，微信扫一扫可绑定网页版"}
                    </p>
                    <p>
                      15
                      分钟内仅可使用一次，请仅向核实过身份的本人或家属出示。关闭窗口不会撤销邀请。
                    </p>
                  </div>
                )}
              </Modal>
            </>
          )}
          <p>备用方式 · 固定二维码和授权码</p>
          <Button
            disabled={busy || personal || !label.trim()}
            onClick={() => authorize()}
          >
            生成授权码
          </Button>

          <img src={share.qr} width={238} alt={p.name + "的家属二维码"} />
          <strong>
            {share.localOnly
              ? "未检测到局域网，请先连接网络"
              : share.url.startsWith("https://")
                ? "请家属使用手机扫码查看"
                : "手机连接同一局域网后扫码查看"}
          </strong>
          <p>
            首次扫码需另外验证授权码。请核实使用人身份后单独交付，每台设备使用一个码。
          </p>
          <div className="row">
            <Button
              icon={<Smartphone size={16} />}
              href={share.url}
              target="_blank"
              rel="noreferrer"
            >
              预览家属页
            </Button>
            <Button
              type="primary"
              icon={<Download size={16} />}
              download={p.name + "-家属二维码.png"}
              href={share.qr}
            >
              保存二维码
            </Button>
          </div>
          {code && (
            <p>
              15 分钟内有效 · <b className="deviceCode">{code}</b>
            </p>
          )}
          {share.devices.map((d) => (
            <div className="between" key={d.id}>
              {d.label} · {d.paired ? "已绑定" : "待验证"}
              <Popconfirm
                title="撤销此设备授权？"
                onConfirm={() => authorize(d.id)}
              >
                <Button type="link" danger>
                  撤销
                </Button>
              </Popconfirm>
            </div>
          ))}
          <Popconfirm
            title="确定停用此二维码？"
            description="原码和所有设备授权将立即失效"
            okText="确定停用"
            onConfirm={revoke}
            okButtonProps={{ danger: true }}
          >
            <Button type="text" danger>
              停用此二维码
            </Button>
          </Popconfirm>
        </>
      ) : (
        !error && <Spin />
      )}
      {error && <Alert type="error" title={error} />}
    </div>
  );
}

export default function Dialog({
  title,
  p,
  entry,
  kind,
  author,
  people,
  all,
  close,
  done,
}) {
  const editing = title.startsWith("编辑");
  const record = title.endsWith("记录");
  const owner = entry ? people.find((x) => x.id === entry.resident) : p;
  const defaultType = entry?.kind || kind || "走访";
  if (title === "家属二维码")
    return (
      <Modal
        open
        centered
        title={title}
        width={430}
        onCancel={close}
        footer={null}
      >
        <Share p={p} done={done} />
      </Modal>
    );
  const initialValues = record
    ? {
        ...entry,
        kind: defaultType,
        at: dayjs(entry?.at || localTime()),
        visible: entry ? entry.visible : true,
      }
    : editing
      ? { ...p, registered: dayjs(p.registered) }
      : { sex: "男", living: livings[0], registered: dayjs(today()) };
  async function save(values) {
    const path = record ? "entries" : "people";
    const body = record
      ? {
          ...values,
          at: values.at.format("YYYY-MM-DDTHH:mm"),
          resident: values.resident || owner.id,
        }
      : { ...values, registered: values.registered.format("YYYY-MM-DD") };
    const result = await api(
      path + (editing ? "/" + (entry?.id || p.id) : ""),
      editing ? "PUT" : "POST",
      body,
    );
    await done(record ? "已保存记录" : "已保存档案", result.id);
  }
  return (
    <FormModal
      {...{ title, close, save, initialValues }}
      okText={record ? "保存记录" : "保存档案"}
    >
      {record ? (
        <EntryFields {...{ entry, all, people, author, owner, defaultType }} />
      ) : (
        <ProfileFields people={people} />
      )}
    </FormModal>
  );
}
