import { useState } from "react";
import { Alert, Form, Input, Modal } from "antd";

export function TextField({
  name,
  label,
  optional = false,
  secret = false,
  rules = [],
  ...props
}) {
  const Control = secret ? Input.Password : Input;
  return (
    <Form.Item
      name={name}
      label={label}
      rules={[
        { required: !optional, whitespace: true, message: "请填写" + label },
        ...rules,
      ]}
    >
      <Control name={name} {...props} />
    </Form.Item>
  );
}

export function FormModal({
  title,
  children,
  close,
  save,
  initialValues,
  okText = "保存",
  width = 560,
  danger = false,
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [form] = Form.useForm();
  async function submit(values) {
    if (busy) return;
    setBusy(true);
    try {
      await save(values);
      close();
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  return (
    <Modal
      open
      centered
      title={title}
      width={width}
      okText={okText}
      onOk={form.submit}
      okButtonProps={{ danger }}
      confirmLoading={busy}
      onCancel={() => !busy && close()}
      mask={{ closable: false }}
      className="careModal"
    >
      <Form
        form={form}
        initialValues={initialValues}
        layout="vertical"
        onFinish={submit}
        onValuesChange={() => setError("")}
        scrollToFirstError
      >
        {children}
        {error && <Alert type="error" showIcon title={error} />}
      </Form>
    </Modal>
  );
}
export function NewPassword({ optional = false }) {
  return (
    <TextField
      secret
      name="password"
      label={optional ? "重置密码" : "新密码"}
      optional={optional}
      autoComplete="new-password"
      rules={[{ min: 8, message: "密码至少需要 8 个字符" }]}
      placeholder={optional ? "留空则保持原密码" : "至少 8 个字符"}
    />
  );
}
