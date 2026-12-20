import { useEffect, useState } from "react";
import { View, Text } from "@tarojs/components";
import Taro from "@tarojs/taro";
import {
  Page,
  Section,
  Status,
  useLoad,
  Field,
  Choice,
  DateTime,
  Toggle,
  ButtonX,
  ErrorBox,
  notify,
} from "../../components/UI";
import { api, board, directory, staff, plan, available } from "../../lib/api";
import { session, params, open } from "../../lib/session";
import { time, today, types, livings, readings } from "../../lib/time";
import type { Board, Person, Entry, Measure } from "../../lib/types";
const titles: Record<string, string> = {
  person: "长者档案",
  entry: "服务记录",
  measurement: "健康监测",
  booking: "服务预约",
  reminder: "日常提醒",
  finish: "完成服务",
};
export default function Edit() {
  const type = params().type || "entry",
    id = Number(params().id),
    record = Number(params().record),
    fam = session()?.mode === "family";
  const [values, setValues] = useState<Record<string, string>>({}),
    [visible, setVisible] = useState(false),
    [busy, setBusy] = useState(false),
    [issue, setIssue] = useState<unknown>();
  const [workers, setWorkers] = useState<{ id: number; name: string }[]>(),
    [checking, setChecking] = useState(false);
  const { data, error, loading, refresh } = useLoad(async () => {
    if (!fam) await staff();
    if (["booking", "reminder", "finish"].includes(type))
      return {
        board: await board(),
        people: [] as Person[],
        entries: [] as Entry[],
        measurement: undefined as Measure | undefined,
      };
    if (fam) throw new Error("家属不能修改社区档案和服务记录");
    const d = await directory();
    if (d.limited)
      throw new Error(
        "排班账号请通过预约完成服务，档案和健康监测由社区工作人员维护",
      );
    let measurement: Measure | undefined;
    if (type === "measurement" && record)
      measurement = (
        await api<Measure[]>("people/" + id + "/measurements")
      ).find((m) => m.id === record);
    if (type === "measurement" && record && !measurement)
      throw new Error("没有找到监测记录");
    return { ...d, board: undefined, measurement };
  });
  const people = data?.board?.people || data?.people || [];
  function change(k: string, v: string) {
    setValues((old) => ({ ...old, [k]: v }));
    setIssue(undefined);
    if (["service", "starts", "resident"].includes(k)) {
      setWorkers(undefined);
      setValues((old) => ({ ...old, [k]: v, worker: "" }));
    }
  }
  const field = (k: string) => ({
    value: values[k] || "",
    onChange: (v: string) => change(k, v),
  });
  useEffect(() => {
    if (!data) return;
    const person = data.people.find((p) => p.id === id),
      entry = data.entries.find((e) => e.id === record);
    const initial: any =
      type === "person"
        ? person
        : type === "entry"
          ? entry
          : type === "measurement"
            ? data.measurement
            : {};
    if (type === "person" && id && !person) {
      setIssue(new Error("档案不存在"));
      return;
    }
    const at = time(type === "reminder" ? 3600000 : 0);
    const first = people.find((p) => p.id === id) || people[0];
    const form: Record<string, string> = {
      resident: String(first?.id || ""),
      kind: types[0],
      at,
      sex: "男",
      living: "未登记",
      registered: today(),
      starts: time(86400000).slice(0, 10) + "T10:00",
      service: "",
      worker: "",
      title: "",
      frequency: "一次",
    };
    for (const [key, value] of Object.entries(initial || {})) {
      if (value != null)
        form[key] = Array.isArray(value) ? value.join("，") : String(value);
    }
    form.at = form.at.slice(0, 16);
    setVisible(initial?.visible ?? type === "entry");
    setValues(form);
    setWorkers(undefined);
  }, [data]);
  async function findWorkers() {
    if (!values.service || !values.starts) {
      setIssue(new Error("请先选择服务项目和时间"));
      return;
    }
    setChecking(true);
    setIssue(undefined);
    setWorkers(undefined);
    try {
      const list = await available({
        service: Number(values.service),
        starts: values.starts,
      });
      setWorkers(list);
      setValues((v) => ({ ...v, worker: "" }));
    } catch (e) {
      setIssue(e);
    } finally {
      setChecking(false);
    }
  }
  async function save() {
    if (busy || !data) return;
    setBusy(true);
    setIssue(undefined);
    try {
      let body: any,
        path = "",
        method: "POST" | "PUT" = "POST";
      const resident = Number(values.resident || id);
      if (type === "person") {
        if (
          !values.name?.trim() ||
          !values.area?.trim() ||
          !Number.isInteger(Number(values.age)) ||
          Number(values.age) < 1 ||
          Number(values.age) > 125
        )
          throw new Error("请填写姓名、小区及有效年龄");
        const tags = [
          ...new Set(
            (values.tags || "")
              .split(/[,，]/)
              .map((s) => s.trim())
              .filter(Boolean),
          ),
        ];
        if (tags.length > 10 || tags.some((t) => [...t].length > 16))
          throw new Error("标签最多10个，每个限16字");
        body = {
          ...values,
          name: values.name.trim(),
          area: values.area.trim(),
          age: Number(values.age),
          tags,
        };
        path = id ? "people/" + id : "people";
        if (id) method = "PUT";
      } else if (type === "entry") {
        if (!resident || !values.title?.trim() || !values.body?.trim())
          throw new Error("请选择长者并填写项目与服务内容");
        body = {
          resident,
          kind: values.kind,
          title: values.title.trim(),
          body: values.body.trim(),
          at: values.at,
          visible,
        };
        path = record ? "entries/" + record : "entries";
        if (record) method = "PUT";
      } else if (type === "measurement") {
        body = {
          resident,
          at: values.at,
          note: values.note || "",
          timing: values.timing || "",
          visible,
        };
        let count = 0;
        for (const { key, name } of readings) {
          const raw = values[key]?.trim(),
            num = raw ? Number(raw) : null;
          if (
            num !== null &&
            (!Number.isFinite(num) ||
              num <= 0 ||
              (!["glucose", "weight"].includes(key) && !Number.isInteger(num)))
          )
            throw new Error("请检查" + name + "，数值需大于零");
          body[key] = num;
          if (num !== null) count++;
        }
        if (!count) throw new Error("请至少填写一项测量值");
        if (
          (body.systolic === null) !== (body.diastolic === null) ||
          (body.systolic !== null && body.systolic <= body.diastolic)
        )
          throw new Error("请同时填写有效的收缩压和舒张压");
        if (body.glucose !== null && !body.timing)
          throw new Error("请选择血糖测量时段");
        path = record ? "measurements/" + record : "measurements";
        if (record) method = "PUT";
      } else if (type === "booking") {
        if (values.starts <= time()) throw new Error("预约时间应晚于当前时间");
        if (
          !resident ||
          !values.service ||
          !values.worker ||
          !values.address?.trim()
        )
          throw new Error("请选择服务、可预约工作人员并填写地址");
        await plan({
          action: "book",
          resident,
          service: Number(values.service),
          worker: Number(values.worker),
          starts: values.starts,
          address: values.address.trim(),
          note: values.note || "",
        });
      } else if (type === "reminder") {
        if (!resident || !values.title?.trim())
          throw new Error("请选择长者并填写提醒事项");
        await plan({
          action: "rule",
          resident,
          title: values.title.trim(),
          kind: values.reminderKind || "自定义",
          frequency: values.frequency,
          first: values.at.slice(0, 10),
          times: [values.at.slice(11, 16)],
          note: values.note || "",
          last: "",
        });
      } else if (type === "finish") {
        if (!values.reason?.trim()) throw new Error("请填写本次服务情况");
        await plan({
          action: "finish",
          resident: id,
          id: record,
          reason: values.reason.trim(),
        });
      }
      if (path) {
        if (
          ["entry", "measurement"].includes(type) &&
          (!values.at || values.at > time())
        )
          throw new Error("测量或服务时间不能晚于当前时间");
        await api(path, method, body);
      }
      notify(type === "booking" ? "预约成功" : "已保存");
      await Taro.navigateBack().catch(() => open("home", {}, true));
    } catch (e) {
      setIssue(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Page
      title={
        (record || (id && type === "person") ? "编辑" : "新增") +
        (titles[type] || "记录")
      }
      back
    >
      <Status {...{ error, loading }} retry={refresh} />
      {data && (
        <View className="card form-card">
          {!["person", "finish"].includes(type) && (
            <Choice
              label="服务长者"
              value={
                people.find((p) => p.id === Number(values.resident))?.name || ""
              }
              index={people.findIndex((p) => p.id === Number(values.resident))}
              options={people.map((p) => p.name + " · " + p.area)}
              onSelect={(i) => change("resident", String(people[i].id))}
            />
          )}
          {type === "person" && (
            <>
              <Field label="姓名" {...field("name")} max={24} />
              <View className="two">
                <Choice label="性别" {...field("sex")} options={["男", "女"]} />
                <Field label="年龄" {...field("age")} type="number" max={3} />
              </View>
              <Field label="居住小区" {...field("area")} max={24} />
              <Choice label="居住情况" {...field("living")} options={livings} />
              <Field
                label="建档日期"
                {...field("registered")}
                placeholder="YYYY-MM-DD"
                max={10}
              />
              <Field label="紧急联系人" {...field("contact")} max={40} />
              <Field label="联系电话" {...field("phone")} max={24} />
              <Field
                label="标签（仅工作人员可见）"
                {...field("tags")}
                placeholder="如重点关注，独居，定期随访"
                max={170}
              />
              <Text className="fine">多个标签用逗号分隔，最多10个。</Text>
            </>
          )}
          {type === "entry" && (
            <>
              <Choice label="服务类型" {...field("kind")} options={types} />
              <Field
                label="服务项目"
                {...field("title")}
                max={60}
                placeholder="如社区健康随访"
              />
              <DateTime {...field("at")} label="服务时间（北京时间）" />
              <Field
                label="服务内容"
                {...field("body")}
                area
                placeholder="填写真实开展的服务内容和后续安排"
              />
              <Toggle value={visible} onChange={setVisible} label="家属可见" />
            </>
          )}
          {type === "measurement" && (
            <>
              <DateTime {...field("at")} label="测量时间（北京时间）" />
              <Text className="fine">至少填写一项，未测项目留空。</Text>
              <View className="two">
                {readings.map(({ key, name, unit }) => (
                  <Field
                    key={key}
                    label={name + "（" + unit + "）"}
                    {...field(key)}
                    type={
                      ["glucose", "weight"].includes(key) ? "digit" : "number"
                    }
                    max={8}
                  />
                ))}
              </View>
              <Choice
                label="血糖测量时段"
                {...field("timing")}
                options={["空腹", "餐前", "餐后2小时", "随机", "其他"]}
                optional
              />
              <Field label="测量备注" {...field("note")} area max={300} />
              <Toggle
                value={visible}
                onChange={setVisible}
                label="家属可见（含测量备注）"
              />
            </>
          )}
          {type === "booking" && (
            <>
              <Choice
                label="服务项目"
                value={
                  data.board?.services.find(
                    (s) => s.id === Number(values.service),
                  )?.name || ""
                }
                options={
                  data.board?.services
                    .filter((s) => s.enabled)
                    .map((s) => s.name) || []
                }
                onChange={(name) =>
                  change(
                    "service",
                    String(
                      data.board?.services.find((s) => s.name === name)?.id ||
                        "",
                    ),
                  )
                }
              />
              <DateTime
                {...field("starts")}
                label="预约时间（北京时间）"
                future
              />
              <ButtonX muted busy={checking} onClick={findWorkers}>
                查询可约工作人员
              </ButtonX>
              {workers && (
                <>
                  {workers.length ? (
                    <Choice
                      label="可约工作人员"
                      value={
                        workers.find((w) => w.id === Number(values.worker))
                          ?.name || ""
                      }
                      index={workers.findIndex(
                        (w) => w.id === Number(values.worker),
                      )}
                      options={workers.map((w) => w.name)}
                      onSelect={(i) => change("worker", String(workers[i].id))}
                    />
                  ) : (
                    <Text className="error-text">
                      该时段暂无可预约人员，请更换服务时间。
                    </Text>
                  )}
                </>
              )}
              <Field
                label="服务地址"
                {...field("address")}
                max={240}
                placeholder="填写小区、楼栋和门牌号"
              />
              <Field label="预约备注" {...field("note")} area max={300} />
            </>
          )}
          {type === "reminder" && (
            <>
              <Choice
                label="提醒类型"
                value={values.reminderKind || "自定义"}
                onChange={(v) => change("reminderKind", v)}
                options={["自定义", "喝水", "用餐", "复诊", "锻炼", "吃药"]}
              />
              <Field label="提醒事项" {...field("title")} max={60} />
              <DateTime {...field("at")} label="首次提醒时间（北京时间）" />
              <Choice
                label="重复"
                {...field("frequency")}
                options={["一次", "每天", "每周", "每月", "每年"]}
              />
              <Field label="备注" {...field("note")} area max={300} />
            </>
          )}
          {type === "finish" && (
            <Field
              label="本次服务情况"
              {...field("reason")}
              area
              placeholder="填写实际服务内容及长者反馈"
            />
          )}
          {!!issue && <ErrorBox error={issue} />}
          <ButtonX className="save-button" onClick={save} busy={busy}>
            {type === "booking"
              ? "确认预约"
              : type === "finish"
                ? "完成服务"
                : "保存"}
          </ButtonX>
        </View>
      )}
    </Page>
  );
}
