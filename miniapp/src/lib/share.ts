import lake from "../assets/lake.jpg";
import logo from "../assets/logo.png";

const title = "巷口有牵挂｜社区日常与平安签到";

// Never include a resident URL, device code or page screenshot.
export function shareAppMessage() {
  return { title, path: "/pages/index/index", imageUrl: lake };
}

// Timeline opens the current page. Register only on the public entry.
export function shareTimeline() {
  return { title, query: "", imageUrl: logo };
}
