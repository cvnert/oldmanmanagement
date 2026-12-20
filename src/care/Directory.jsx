import { useEffect, useState } from "react";
import { Upload, Plus, SlidersHorizontal, MapPin } from "lucide-react";
import { Button, Dropdown, Select } from "antd";
import { livings } from "../shared/care";
import { tagChoices, Tags } from "./Tags";
import Avatar from "../shared/Avatar";
import SearchBox from "../shared/SearchBox";

export default function Directory({ people, selected, choose, add, onImport }) {
  const [query, setQuery] = useState("");
  const [tag, setTag] = useState();
  const [living, setLiving] = useState("");

  useEffect(() => {
    document
      .querySelector(".person[aria-pressed=true]")
      ?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const filtered = people.filter(
    (p) =>
      (p.name + p.area).toLowerCase().includes(query.trim().toLowerCase()) &&
      (!living || living === p.living) &&
      (!tag || p.tags.includes(tag)),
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
        {(tag || people.some((p) => p.tags.length > 0)) && (
          <Select
            className="tagFilter"
            showSearch
            allowClear
            aria-label="筛选长者标签"
            placeholder="全部标签"
            options={tagChoices(people)}
            value={tag}
            onChange={setTag}
          />
        )}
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
              <Tags tags={p.tags} brief />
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
