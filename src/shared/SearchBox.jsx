import { Search } from "lucide-react";
import { Input } from "antd";

export default function SearchBox({ value, onChange, placeholder }) {
  return (
    <Input
      prefix={<Search size={17} />}
      allowClear
      aria-label={placeholder}
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
