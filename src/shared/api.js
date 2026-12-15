export async function api(path, method = "GET", body) {
  let response;
  try {
    response = await fetch("/api/" + path, {
      method,
      headers: {
        "Content-Type": "application/json",
        "X-Community": sessionStorage.getItem("community") || "0",
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new Error("无法连接服务，请检查网络后重试");
  }
  const data = await response.json();
  if (!response.ok) {
    if (
      [401, 403].includes(response.status) &&
      !["login", "family", "me"].includes(path)
    )
      window.dispatchEvent(new Event("refresh-login"));
    throw Object.assign(new Error(data.error || "操作失败"), {
      status: response.status,
    });
  }
  return data;
}
