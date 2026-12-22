import { Canvas, Image, Text, View } from "@tarojs/components";
import Taro from "@tarojs/taro";
import { useMemo, useRef, useState } from "react";
import {
  ButtonX,
  Field,
  Link,
  Page,
  Section,
  Status,
  confirm,
  useLoad,
} from "../../components/UI";
import { api, APIError } from "../../lib/api";
import { errorText, params, session } from "../../lib/session";
import { makeQR, saveQR } from "./qr";

type Device = { id: number; label: string; paired: boolean };
type Share = {
  legacy?: boolean;
  name: string;
  url: string;
  localOnly: boolean;
  devices: Device[];
};
type Grant = { id: number; code: string };

export default function FamilyShare() {
  const [resident] = useState(() => Number(params().id));
  const path = "share/" + resident;
  const [label, setLabel] = useState("");
  const [issued, setGrant] = useState<Grant>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const {
    data: info,
    setData: setInfo,
    error,
    loading,
    refresh,
  } = useLoad<Share>(async () => {
    if (session()?.mode !== "staff") throw new Error("请先登录工作台");
    try {
      return await api<Share>(path);
    } catch (e) {
      if (!(e instanceof APIError && e.routeMissing)) throw e;
      // Older servers only support POST, which can reactivate a stopped code.
      // Check staff access and show the resident before asking to issue it.
      const { people } = await api<{
        people: { id: number; name: string }[];
      }>("data");
      const person = people.find((p) => p.id === resident);
      if (!person) throw new Error("未找到档案");
      return {
        legacy: true,
        name: person.name,
        url: "",
        devices: [],
        localOnly: false,
      };
    }
  });
  const grant = info?.devices.some((d) => d.id === issued?.id && !d.paired)
    ? issued
    : undefined;
  const qr = useMemo(() => (info?.url ? makeQR(info.url) : null), [info?.url]);
  async function run(action: () => Promise<unknown>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await action();
    } catch (e) {
      const msg = String((e as { errMsg?: string })?.errMsg || "");
      if (!msg.includes("cancel"))
        Taro.showToast({
          icon: "none",
          title: msg.includes("auth deny")
            ? "请在小程序设置中允许保存到相册"
            : errorText(e),
        });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  async function issue() {
    if (!info) return;
    const result = await api<Omit<Share, "name">>(path, "POST", {});
    setInfo((current) => (current === info ? { ...info, ...result } : current));
  }
  async function refreshDevices() {
    if (!info?.legacy) return refresh();
    if (
      await confirm(
        "刷新家属设备",
        "如果二维码已在其他地方停用，刷新将生成新码。确定继续？",
      )
    )
      await issue();
  }
  async function updateDevices(devices: Device[]) {
    if (!info?.legacy) return refresh();
    setInfo((current) => (current === info ? { ...info, devices } : current));
  }
  async function authorize() {
    if (!info || !label.trim()) return;
    const result = await api<Grant>("devices", "POST", {
      resident,
      label: label.trim(),
    });
    setGrant(result);
    setLabel("");
    await updateDevices([
      ...info.devices,
      { id: result.id, label: label.trim(), paired: false },
    ]);
  }
  async function revoke(device: Device) {
    if (
      !info ||
      !(await confirm(
        "撤销授权",
        "确定撤销「" + device.label + "」的设备或待用授权码？",
      ))
    )
      return;
    await api("devices", "POST", { resident, id: device.id });
    if (grant?.id === device.id) setGrant(undefined);
    await updateDevices(info.devices.filter((d) => d.id !== device.id));
  }
  async function stop() {
    if (
      !(await confirm(
        "停用二维码",
        "原二维码和所有待用授权码将失效，已绑定的家属设备也将失去访问权限。",
      ))
    )
      return;
    await api(path, "DELETE", {});
    setGrant(undefined);
    await refresh();
    setLabel("");
    Taro.showToast({ title: "已停用" });
  }
  return (
    <Page title="家属二维码" back>
      <Status {...{ error, loading }} retry={refresh} />
      {info && (
        <>
          <Section title={info.name}>
            <Text className="sub">
              家属在小程序首页选择「扫码或授权进入」，扫描下方二维码或粘贴链接。
            </Text>
            {session()?.demo ? (
              <Text className="fine">仅供演示，无法实际绑定。</Text>
            ) : (
              info.url &&
              info.localOnly && (
                <Text className="fine">
                  当前为本地链接，其他设备可能无法直接打开。
                </Text>
              )
            )}
            {qr ? (
              <>
                <Image className="share-qr" mode="aspectFit" src={qr.src} />
                {process.env.TARO_ENV === "weapp" && (
                  <Canvas
                    canvasId="family-qr"
                    style={{
                      position: "fixed",
                      left: "-2000px",
                      width: qr.size + "px",
                      height: qr.size + "px",
                    }}
                  />
                )}
                <View className="actions">
                  <ButtonX
                    disabled={busy}
                    onClick={() => run(() => saveQR(qr))}
                  >
                    保存二维码
                  </ButtonX>
                  <ButtonX
                    muted
                    disabled={busy}
                    onClick={() =>
                      run(() => Taro.setClipboardData({ data: info.url }))
                    }
                  >
                    复制链接
                  </ButtonX>
                </View>
              </>
            ) : (
              <View className="actions">
                <ButtonX busy={busy} onClick={() => run(issue)}>
                  {info.legacy ? "查看或生成二维码" : "生成二维码"}
                </ButtonX>
              </View>
            )}
          </Section>
          {!!info.url && (
            <>
              <Section title="首次绑定">
                <Field
                  label="使用人"
                  value={label}
                  onChange={setLabel}
                  placeholder="如长者的女儿"
                  max={40}
                />
                <ButtonX
                  disabled={busy || !label.trim()}
                  onClick={() => run(authorize)}
                >
                  生成一次性授权码
                </ButtonX>
                {grant && (
                  <>
                    <Text className="share-code" selectable>
                      {grant.code}
                    </Text>
                    <ButtonX
                      muted
                      disabled={busy}
                      onClick={() =>
                        run(() => Taro.setClipboardData({ data: grant.code }))
                      }
                    >
                      复制授权码
                    </ButtonX>
                  </>
                )}
                <Text className="fine">
                  授权码 15 分钟内有效，仅可使用一次。请核实身份后单独交给家属。
                </Text>
              </Section>
              <Section
                title="家属设备"
                action={<Link onClick={() => run(refreshDevices)}>刷新</Link>}
              >
                {!info.devices.length && (
                  <Text className="sub">暂无授权设备</Text>
                )}
                {info.devices.map((device) => (
                  <View key={device.id} className="row share-device">
                    <View className="grow">
                      {device.label}
                      <Text className="sub">
                        {device.paired ? "已绑定" : "待绑定"}
                      </Text>
                    </View>
                    <Link onClick={() => run(() => revoke(device))}>撤销</Link>
                  </View>
                ))}
              </Section>
              <ButtonX
                className="share-stop"
                muted
                disabled={busy}
                onClick={() => run(stop)}
              >
                停用二维码
              </ButtonX>
            </>
          )}
        </>
      )}
    </Page>
  );
}
