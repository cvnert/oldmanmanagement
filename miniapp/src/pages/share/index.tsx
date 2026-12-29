import { Button, Switch, Canvas, Image, Text, View } from "@tarojs/components";
import { shareAppMessage } from "../../lib/share";
import Taro, { useShareAppMessage } from "@tarojs/taro";
import { useEffect, useMemo, useRef, useState } from "react";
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
  invitations?: boolean;
  name: string;
  url: string;
  localOnly: boolean;
  devices: Device[];
};
type Invitation = {
  id: number;
  invite: string;
  url: string;
  miniCode: string;
  remainingMs?: number;
  until: number;
  label: string;
};
type Grant = { id: number; code: string };

export default function FamilyShare() {
  const [resident] = useState(() => Number(params().id));
  const path = "share/" + resident;
  const [label, setLabel] = useState("");
  const [personal, setPersonal] = useState(false);
  const [invitation, setInvitation] = useState<Invitation>();
  useEffect(() => {
    if (!invitation) return;
    const timer = setTimeout(
      () => {
        setInvitation(undefined);
        Taro.showToast({ title: "邀请已过期，请重新生成", icon: "none" });
      },
      Math.max(0, invitation.until - Date.now()),
    );
    return () => clearTimeout(timer);
  }, [invitation]);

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
  const active =
    invitation && info?.devices.some((d) => d.id === invitation.id && !d.paired)
      ? invitation
      : undefined;
  const image = useMemo(
    () => active?.miniCode || (active ? makeQR(active.url).src : ""),
    [active],
  );
  useShareAppMessage((event) => {
    const card = shareAppMessage();
    if (event.from !== "button" || !active || Date.now() >= active.until)
      return card;
    return {
      ...card,
      title: "巷口有牵挂｜专属绑定邀请，请勿转发",
      path: "/pages/bind/index?invite=" + active.invite,
    };
  });
  async function invite() {
    if (!info || !label.trim()) return;
    if (
      !info.url &&
      !(await confirm(
        "开启家属访问",
        "生成邀请将启用该长者的家属二维码，确认继续？",
      ))
    )
      return;
    const started = Date.now();
    const result = await api<Invitation>("devices", "POST", {
      resident,
      label: label.trim(),
      invite: true,
      personal,
    });
    if (!result.invite) {
      await refresh();
      throw new Error("服务暂不可用，请稍后重试");
    }
    setInvitation({
      ...result,
      until: started + (result.remainingMs ?? 900000),
      label: label.trim(),
    });
    setLabel("");
    setPersonal(false);
    await refresh();
  }
  async function reopen(device: Device) {
    const started = Date.now();
    setInvitation(undefined);
    try {
      const result = await api<Invitation>("devices", "POST", {
        resident,
        viewInvitation: device.id,
      });
      const until = started + (result.remainingMs ?? 0);
      if (!result.invite || result.id !== device.id || until <= Date.now())
        throw new Error("邀请已失效，请刷新后重试");
      setInvitation({ ...result, until });
      Taro.nextTick(() => Taro.pageScrollTo({ scrollTop: 0, duration: 200 }));
    } catch (e) {
      await refresh();
      await Taro.showModal({
        title: "无法查看二维码",
        content: errorText(e),
        showCancel: false,
      });
    }
  }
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
    if (invitation?.id === device.id) setInvitation(undefined);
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
    setInvitation(undefined);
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
          {!session()?.demo && info.invitations && (
            <>
              <Section title={info.name + " · 邀请绑定"}>
                {active && Date.now() < active.until ? (
                  <>
                    <Text className="name">{active.label} · 专属邀请</Text>
                    <Image className="share-qr" mode="aspectFit" src={image} />
                    <Text className="note">
                      {active.miniCode
                        ? "微信扫一扫，确认后进入小程序。"
                        : "请在小程序内扫码绑定。微信扫一扫将绑定网页版。"}{" "}
                    </Text>
                    <Text className="fine">
                      有效至 {new Date(active.until).toTimeString().slice(0, 8)}
                      ，仅可绑定一台设备。持码人可查看已共享资料，请核实身份，勿发群聊。
                    </Text>
                    <View className="action-stack action-after-note">
                      {process.env.TARO_ENV === "weapp" && (
                        <Button className="btn primary" openType="share">
                          微信发送专属邀请
                        </Button>
                      )}
                      <ButtonX muted onClick={() => setInvitation(undefined)}>
                        返回邀请列表
                      </ButtonX>
                    </View>
                  </>
                ) : (
                  <>
                    <View className="info-row">
                      <Text>长者本人设备</Text>
                      <Switch
                        checked={personal}
                        onChange={(e) => {
                          setPersonal(e.detail.value);
                          setLabel(e.detail.value ? "本人" : "");
                        }}
                      />
                    </View>
                    <Field
                      label="使用人"
                      value={label}
                      onChange={setLabel}
                      max={32}
                      placeholder="如女儿、儿子"
                    />
                    <Text className="fine">
                      核实身份后，面对面扫码或通过微信单独发送邀请。无需手输授权码。
                    </Text>
                    <ButtonX
                      className="action-after-note"
                      disabled={busy || !label.trim()}
                      onClick={() => run(invite)}
                    >
                      生成专属邀请
                    </ButtonX>
                  </>
                )}
              </Section>
            </>
          )}
          {(session()?.demo || !info.invitations) && (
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
                <Section title="首次绑定">
                  <Field
                    label="使用人"
                    value={label}
                    onChange={setLabel}
                    placeholder="如长者的女儿"
                    max={32}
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
                    授权码 15
                    分钟内有效，仅可使用一次。请核实身份后单独交给家属。
                  </Text>
                </Section>
              )}
            </>
          )}
          {!!info.url && (
            <>
              <Section
                title="家属设备"
                action={<Link onClick={() => run(refreshDevices)}>刷新</Link>}
              >
                {!info.devices.length && (
                  <Text className="sub">暂无授权设备</Text>
                )}
                {info.devices.map((device) => (
                  <View key={device.id} className="row share-device">
                    <View
                      className="grow"
                      onClick={() => {
                        if (
                          !device.paired &&
                          info.invitations &&
                          !session()?.demo
                        )
                          run(() => reopen(device));
                      }}
                    >
                      {device.label}
                      <Text className="sub">
                        {device.paired ? "已绑定" : "待绑定"}
                      </Text>
                    </View>
                    <View className="share-device-links">
                      {!device.paired &&
                        info.invitations &&
                        !session()?.demo && (
                          <Link onClick={() => run(() => reopen(device))}>
                            查看二维码
                          </Link>
                        )}
                      <Link onClick={() => run(() => revoke(device))}>
                        撤销
                      </Link>
                    </View>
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
