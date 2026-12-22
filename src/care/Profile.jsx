import {
  MapPin,
  QrCode,
  Pencil,
  CalendarDays,
  UserRound,
  Phone,
  House,
} from "lucide-react";
import { Button } from "antd";
import { Tags } from "./Tags";
import Avatar from "../shared/Avatar";

export default function Profile({ p, open }) {
  const readOnly = !open;
  const items = [
    ...(readOnly
      ? [
          [MapPin, "居住小区", p.area],
          [House, "居住情况", p.living],
        ]
      : []),
    [CalendarDays, "建档日期", p.registered],
    [UserRound, "紧急联系人", p.contact],
    [Phone, "联系电话", p.phone],
  ];
  return (
    <section className="panel profile">
      <div className="identity">
        <Avatar p={p} />
        <div>
          <div className="row">
            <h1>{p.name}</h1>
            <span className="status">在册</span>
          </div>
          <div className="details">
            <span>{p.sex}</span>
            <i />
            {p.age} 岁
            {!readOnly && (
              <>
                <i />
                <span>
                  <MapPin size={17} />
                  {p.area}
                </span>
                <i />
                <span>
                  <House size={17} />
                  {p.living}
                </span>
              </>
            )}
          </div>
          {!readOnly && <Tags tags={p.tags} />}
        </div>
      </div>
      {!readOnly && (
        <div className="actions">
          <Button
            onClick={() =>
              window.dispatchEvent(
                new CustomEvent("open-safety", { detail: p.id }),
              )
            }
          >
            平安设置
          </Button>
          <Button onClick={() => open("编辑档案")} icon={<Pencil size={16} />}>
            编辑档案
          </Button>
          <Button
            color="primary"
            variant="outlined"
            onClick={() => open("家属二维码")}
            icon={<QrCode size={17} />}
          >
            家属二维码
          </Button>
        </div>
      )}
      <div className="facts">
        {items.map(([Icon, k, v]) => (
          <div key={k}>
            <span>
              <Icon size={15} />
              {k}
            </span>
            <b>{v || "未填写"}</b>
          </div>
        ))}
      </div>
    </section>
  );
}
