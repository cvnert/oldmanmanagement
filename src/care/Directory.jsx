import { useEffect, useState } from "react";
import { Upload, Plus, SlidersHorizontal, MapPin } from "lucide-react";
import { Button, Dropdown } from "antd";
import { livings } from "../shared/care";
import Avatar from "../shared/Avatar";
import SearchBox from "../shared/SearchBox";

export default function Directory({ people, selected, choose, add, onImport }) {
  const [query, setQuery] = useState("");
  const [living, setLiving] = useState("");

  useEffect(() => {
    document
      .querySelector(".person[aria-pressed=true]")
      ?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const filtered = people.filter(
    (p) =>
      (p.name + p.area).toLowerCase().includes(query.trim().toLowerCase()) &&
      (!living || living === p.living),
  );
  return (
    <aside className="panel">
      <div className="listTop">
        <div className="between">
          <h2>
            长者列表 <small>{filtered.length}</small>
          </h2>
          <div className="directoryActions">
            <Button type="link" onClick={onImport} icon={<Upload size={15} />}>
              批量导入
            </Button>
            <Button type="link" onClick={add} icon={<Plus size={17} />}>
              新增长者
            </Button>
          </div>
        </div>
        <div className="row">
          <SearchBox
            value={query}
            onChange={setQuery}
            placeholder="搜索姓名、小区"
          />
          <Dropdown
            trigger={["click"]}
            placement="bottomRight"
            menu={{
              selectable: true,
              selectedKeys: [living || "all"],
              onClick: ({ key }) => setLiving(key === "all" ? "" : key),
              items: ["全部居住情况", ...livings].map((label, i) => ({
                key: i ? label : "all",
                label,
              })),
            }}
          >
            <Button
              aria-label="筛选居住情况"
              type={living ? "primary" : "default"}
              icon={<SlidersHorizontal size={17} />}
            />
          </Dropdown>
        </div>
        {living && (
          <Button type="link" size="small" onClick={() => setLiving("")}>
            {living} · 清除筛选
          </Button>
        )}
      </div>
      <div className="list">
        {filtered.map((p) => (
          <button
            key={p.id}
            aria-pressed={p.id === selected}
            className="person"
            onClick={() => choose(p.id)}
          >
            <Avatar p={p} />
            <div>
              <strong>{p.name}</strong>
              <span>
                {p.sex}
                <i />
                {p.age} 岁
              </span>
            </div>
            <span className="area">
              <MapPin size={16} />
              {p.area}
            </span>
          </button>
        ))}
        {!filtered.length && (
          <div className="empty">
            {people.length ? "没有匹配的长者" : "暂无长者档案"}
          </div>
        )}
      </div>
    </aside>
  );
}
