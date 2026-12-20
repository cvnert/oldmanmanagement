export const time = (offset = 0) =>
  new Date(Date.now() + 8 * 3600000 + offset).toISOString().slice(0, 16);
export const today = () => time().slice(0, 10);
export const stamp = (v: string) => v?.slice(0, 16).replace("T", " ") || "";
export const types = ["问诊", "评定", "治疗", "走访"];
export const livings = ["未登记", "独居", "与配偶同住", "与子女同住", "其他"];
export const readings = [
  { key: "systolic", name: "收缩压", unit: "mmHg" },
  { key: "diastolic", name: "舒张压", unit: "mmHg" },
  { key: "glucose", name: "血糖", unit: "mmol/L" },
  { key: "pulse", name: "心率", unit: "次/分" },
  { key: "weight", name: "体重", unit: "kg" },
] as const;
