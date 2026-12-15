import Brand from "./Brand";

export default function Loading({ error }) {
  return (
    <main className="empty">
      <Brand />
      {error || "正在加载…"}
      {error && (
        <button className="btn" onClick={() => location.reload()}>
          重试
        </button>
      )}
    </main>
  );
}
