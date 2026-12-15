export const kinds = ["问诊", "评定", "治疗", "走访", "预约"];
export const livings = ["未登记", "独居", "与配偶同住", "与子女同住", "其他"];
export function localTime(date = new Date()) {
  return new Date(+date + 8 * 3600000).toISOString().slice(0, 16);
}
export const today = () => localTime().slice(0, 10);
