export function tagChoices(people, editing = false) {
  const preset = editing
    ? ["重点关注", "高龄", "独居", "行动不便", "定期随访", "康复中"]
    : [];
  return [...new Set([...preset, ...people.flatMap((p) => p.tags)])].map(
    (value) => ({ value, label: value }),
  );
}
export function Tags({ tags, brief }) {
  if (!tags?.length) return null;
  const list = brief ? tags.slice(0, 1) : tags;
  return (
    <div className="careTags">
      {list.map((t) => (
        <em key={t} className={t === "重点关注" ? "priority" : ""}>
          {t}
        </em>
      ))}
      {brief && tags.length > 1 && <small>+{tags.length - 1}</small>}
    </div>
  );
}
