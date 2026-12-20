import "./trend.css";
import { useState } from "react";
const colors = ["#008670", "#5876cb"];
// X values are elapsed time, with one dot per measurement.
export default function Trend({ points, labels, unit, fromZero = false }) {
  const [selected, setSelected] = useState();
  const values = points.flatMap((p) => p.values);
  const high = Math.max(...values),
    low = fromZero ? 0 : Math.min(...values);
  const step = Math.max(1, Math.ceil((high - low) / 4));
  const min = fromZero
    ? 0
    : Math.max(
        0,
        Math.max(high - 4 * step, Math.floor((low + high - 4 * step) / 2)),
      );
  const max = min + 4 * step;
  const start = points[0].time,
    end = points.at(-1).time;
  const x = (p) =>
    start === end ? 50 : 2 + (96 * (p.time - start)) / (end - start);
  const y = (v) => 94 - (87 * (v - min)) / (max - min);
  const point = points[selected] || points.at(-1);
  const markers = [
    ...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1]),
  ];
  return (
    <div className="careTrend">
      <div className="chartReadout">
        {point.label}{" "}
        {labels.map((l, i) => (
          <span key={l} style={{ color: colors[i] }}>
            {l} <b>{point.values[i]}</b> {unit}
          </span>
        ))}
      </div>
      <div
        className="chartPlot"
        tabIndex="0"
        role="group"
        aria-label={labels.join("、") + "趋势，左右方向键查看数值"}
        onKeyDown={(e) => {
          if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
            e.preventDefault();
            setSelected(
              Math.max(
                0,
                Math.min(
                  points.length - 1,
                  points.indexOf(point) + (e.key === "ArrowLeft" ? -1 : 1),
                ),
              ),
            );
          }
        }}
        onPointerMove={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const pos = ((e.clientX - rect.left) / rect.width) * 100;
          setSelected(
            points.reduce(
              (a, p, i) =>
                Math.abs(x(p) - pos) < Math.abs(x(points[a]) - pos) ? i : a,
              0,
            ),
          );
        }}
        onPointerLeave={() => setSelected(undefined)}
      >
        {[0, 1, 2, 3, 4].map((n) => (
          <div
            className="gridRule"
            key={n}
            style={{ top: y(min + n * step) + "%" }}
          >
            <span>{+(min + n * step).toFixed(2)}</span>
          </div>
        ))}
        <svg
          width="100%"
          height="100%"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
        >
          {fromZero && (
            <>
              <defs>
                <linearGradient id="wash" x2="0" y2="1">
                  <stop stopColor="#10bb99" stopOpacity=".24" />
                  <stop offset="100%" stopColor="#10bb99" stopOpacity=".01" />
                </linearGradient>
              </defs>
              <polygon
                fill="url(#wash)"
                points={
                  "2,94 " +
                  points.map((p) => x(p) + "," + y(p.values[0])).join(" ") +
                  " 98,94"
                }
              />
            </>
          )}
          {labels.map((l, i) => (
            <polyline
              key={l}
              fill="none"
              stroke={colors[i]}
              strokeWidth="2.3"
              vectorEffect="non-scaling-stroke"
              points={points.map((p) => x(p) + "," + y(p.values[i])).join(" ")}
            />
          ))}
        </svg>
        {labels.map((l, i) =>
          points.map((p, j) => (
            <i
              key={l + j}
              className={p === point ? "chosen" : ""}
              style={{
                background: colors[i],
                left: x(p) + "%",
                top: y(p.values[i]) + "%",
              }}
            />
          )),
        )}
      </div>
      <div className="chartAxis">
        {markers.map((j) => (
          <span key={j}>{points[j].label.slice(5, 10)}</span>
        ))}
      </div>
    </div>
  );
}
