import React from "react";

const palette = [
  ["#f9e4c5", "#f8f8f4", "#476977"],
  ["#f9dfdf", "#e1dfde", "#be6269"],
  ["#d9ebfb", "#596573", "#536daa"],
  ["#ede1f5", "#736e79", "#99649e"],
  ["#dfecda", "#eeefed", "#507b66"],
  ["#fce4cf", "#54535b", "#ce7050"],
  ["#e2e4fa", "#979ca2", "#586499"],
  ["#f6e1e9", "#fdf6ec", "#b5627e"],
  ["#f9e4c5", "#595961", "#8d6046"],
  ["#e0efe8", "#9d9aa2", "#448474"],
  ["#e3f1f8", "#eee", "#405e76"],
  ["#fae8d3", "#757684", "#b86d46"],
  ["#d3eee9", "#314155", "#fafafa"],
];

export default function Avatar({ p }) {
  const n = p.avatar,
    lady = p.sex === "女",
    staff = n === 12;
  if (n == null)
    return <span className="avatar initials">{p.name.slice(0, 1)}</span>;
  const [bg, hair, coat] = palette[n];
  const glasses = [0, 3, 6, 7, 8, 11].includes(n);
  const skin = "#ffcfaa";
  return (
    <svg viewBox="0 0 100 100" className="avatar" aria-hidden="true">
      <circle cx="50" cy="50" r="50" fill={bg} />
      {lady && (
        <g fill={hair}>
          {n % 4 === 1 && <circle cx="50" cy="16" r="14" />}
          <path d="M20 54Q11 41 21 30Q23 13 43 13Q62 7 73 23Q89 33 80 58Q83 77 50 76Q18 78 20 54" />
        </g>
      )}
      <path d="M9 104Q12 81 40 78H60Q89 81 91 104" fill={coat} />
      <path d="M40 68H60V80Q51 96 40 80Z" fill="#efac84" />
      {!lady && (
        <>
          <path
            d="M39 77L50 86 61 77 64 80 53 100H47L36 80"
            fill={staff ? "#529da8" : "#fff"}
          />
          <path
            d="M39 78L32 81 37 92 50 86 63 92 68 81 61 78 50 86"
            fill={staff ? "#43a0ac" : "#d0dee4"}
          />
        </>
      )}
      {lady && (
        <path
          d="M37 79Q50 99 63 79"
          fill="none"
          stroke="#fff5dd"
          strokeWidth="4"
          strokeDasharray="1 5"
          strokeLinecap="round"
        />
      )}
      <path
        d="M23 47Q13 43 16 55Q17 61 25 60M77 47Q87 43 84 55Q83 61 75 60"
        fill={skin}
      />
      <rect x="22" y="17" width="56" height="60" rx="27" fill={skin} />
      <path
        fill={hair}
        d={
          lady || staff
            ? "M22 51Q10 17 41 13Q64 6 72 23Q86 26 78 49L74 44Q64 42 57 27Q47 39 25 43Z"
            : n % 3 === 1
              ? "M22 52Q11 20 34 19Q27 23 27 38L24 49ZM78 52Q89 20 66 19Q73 23 73 38L76 49Z"
              : "M22 52Q11 25 28 22Q32 12 45 13Q57 13 65 7Q78 7 74 24Q86 29 78 51L74 42Q74 30 67 27Q59 35 32 31Q26 31 26 43Z"
        }
      />
      {!lady && n % 3 !== 1 && (
        <path
          d="M31 25Q58 36 74 17Q77 25 67 28Q61 37 30 32"
          fill="#607282"
          opacity=".19"
        />
      )}
      <g fill="none" strokeLinecap="round">
        <path
          d="M31 44Q36 41 41 43M59 43Q64 41 69 44"
          stroke={staff ? hair : "#81665a"}
          strokeWidth="2.5"
        />
        <path d="M49 52L47 57Q48 59 51 58" stroke="#dc8864" strokeWidth="1.6" />
        <path d="M43 64Q50 70 57 64" stroke="#934f3b" strokeWidth="2" />
        {glasses && (
          <g stroke="#374452" strokeWidth="2">
            <circle cx="36" cy="53" r="9" />
            <circle cx="64" cy="53" r="9" />
            <path d="M45 52Q50 50 55 52M27 51L22 48M73 51L78 48" />
          </g>
        )}
      </g>
      {[36, 64].map((x) => (
        <g key={x}>
          <ellipse cx={x} cy="52" rx="2" ry="2.9" fill="#392d30" />
          <ellipse
            cx={x === 36 ? 31 : 69}
            cy="60"
            rx="4.5"
            ry="2.6"
            fill="#f58b75"
            opacity=".44"
          />
        </g>
      ))}
      {n === 4 && <path d="M36 65Q40 58 50 61Q60 58 64 65L50 63" fill={hair} />}
    </svg>
  );
}
