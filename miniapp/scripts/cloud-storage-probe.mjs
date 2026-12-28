import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

// Build a disposable native mini-program, outside the production source tree.
const { values } = parseArgs({
  options: {
    env: { type: "string" },
    "file-id": { type: "string" },
    service: { type: "string" },
  },
});
if (!values.env || !values["file-id"]?.startsWith(`cloud://${values.env}.`)) {
  throw new Error("Pass --env and a --file-id belonging to that environment");
}
const root = fileURLToPath(new URL("../../", import.meta.url));
const target = path.join(root, ".checks", "cloud-storage-probe");
const project = JSON.parse(fs.readFileSync(path.join(root, "miniapp/project.config.json"), "utf8"));
const settings = { env: values.env, fileID: values["file-id"], service: values.service || "" };

function registerProbePage() {
  const settings = require("../../settings.js");
  function readableError(error) {
    const text = String(error?.errMsg || error?.message || error || "未知错误");
    return text.replace(/https?:\/\/[^\s"'<>]+/g, "[文件地址]").slice(0, 600);
  }
  Page({
    data: {
      busy: false,
      url: "",
      host: "",
      status: "等待检测",
      error: "",
      loaded: false,
      playing: false,
      advanced: false,
      ended: false,
      current: 0,
      duration: 0,
      width: 0,
      height: 0,
      service: settings.service,
      authBusy: false,
      loggedIn: false,
      formVisible: true,
      directResult: "未检测",
      anonymousResult: "未检测",
      authorizedResult: "未检测",
    },
    revision: 0,
    sessionCookie: "",
    onLoad() {
      if (!settings.service) this.inspect();
    },
    onHide() {
      wx.createVideoContext("sample").pause();
    },
    onUnload() {
      this.revision++;
      if (this.sessionCookie) this.cloudRequest("/api/logout", {}, this.sessionCookie).catch(() => {});
      this.sessionCookie = "";
    },
    async inspect() {
      if (this.data.busy) return;
      const revision = ++this.revision;
      this.setData({
        busy: true, url: "", host: "", status: "正在获取播放地址", error: "",
        loaded: false, playing: false, advanced: false, ended: false,
        current: 0, duration: 0, width: 0, height: 0,
      });
      try {
        if (!wx.cloud) throw new Error("当前微信版本不支持云存储，请更新微信后再试");
        const result = await wx.cloud.getTempFileURL({
          config: { env: settings.env },
          fileList: [settings.fileID],
        });
        if (revision !== this.revision) return;
        const item = result.fileList?.find((file) => file.fileID === settings.fileID);
        if (!item || (item.status !== undefined && item.status !== 0) || !item.tempFileURL) {
          throw new Error(item ? `获取文件失败 ${item.status ?? ""} ${item.errMsg || "未返回地址"}` : "云存储未返回文件");
        }
        if (!item.tempFileURL.startsWith("https://")) throw new Error("文件地址未使用 HTTPS");
        const host = item.tempFileURL.slice(8).split("/")[0].split("?")[0];
        this.setData({ url: item.tempFileURL, host, status: "地址已获取，请点击视频播放", directResult: "可以获取地址，尚未证明文件私有" });
      } catch (error) {
        if (revision === this.revision) this.setData({ error: readableError(error), status: "获取地址失败", directResult: `获取失败，需结合错误确认权限 ${readableError(error)}` });
      } finally {
        if (revision === this.revision) this.setData({ busy: false });
      }
    },
    async cloudRequest(path, data, cookie = "") {
      const result = await wx.cloud.callContainer({
        config: { env: settings.env }, path, method: "POST", data,
        header: { "Content-Type": "application/json", "X-WX-SERVICE": settings.service, Cookie: cookie },
        timeout: 20000,
      });
      let body = result.data;
      if (typeof body === "string") {
        try { body = JSON.parse(body); } catch { body = {}; }
      }
      return { ...result, data: body };
    },
    async checkAnonymous() {
      if (this.data.authBusy || this.data.busy) return;
      this.setData({ authBusy: true, error: "", anonymousResult: "检测中" });
      try {
        const result = await this.cloudRequest("/api/storage-probe/playback", {});
        this.setData({ anonymousResult: result.statusCode === 401 ? "已拒绝，符合预期（401）" : `未得到预期结果（${result.statusCode}）`, error: result.statusCode === 401 ? "" : readableError(result.data?.error || "请确认测试服务已部署") });
      } catch (error) {
        this.setData({ anonymousResult: "请求失败，未完成验证", error: readableError(error) });
      } finally {
        this.setData({ authBusy: false });
      }
    },
    async loginForProbe(event) {
      if (this.data.authBusy || this.data.busy) return;
      const username = String(event.detail.value.username || "").trim();
      const password = String(event.detail.value.password || "");
      if (!username || !password) { this.setData({ error: "请输入现有平台账号和密码" }); return; }
      this.setData({ authBusy: true, error: "", formVisible: false });
      try {
        const result = await this.cloudRequest("/api/login", { username, password });
        if (result.statusCode !== 200) throw new Error(result.data?.error || `登录失败（${result.statusCode}）`);
        const cookieHeader = Object.entries(result.header || {}).find(([name]) => name.toLowerCase() === "set-cookie")?.[1];
        const raw = result.cookies || cookieHeader || [];
        let cookie = "";
        for (const entry of Array.isArray(raw) ? raw : [raw]) {
          const match = String(entry).match(/(?:^|,\s*)anyi_session=([^;\s,]+)/);
          if (match) cookie = `anyi_session=${match[1]}`;
        }
        if (!cookie) throw new Error("登录成功但未取得会话，请检查云托管响应头");
        this.sessionCookie = cookie;
        this.setData({ loggedIn: true, authorizedResult: "已登录，请检测授权播放" });
      } catch (error) {
        this.setData({ error: readableError(error) });
      } finally {
        // Recreate the form to clear the password. Credentials never enter storage or the report.
        this.setData({ authBusy: false, formVisible: true });
      }
    },
    async inspectAuthorized() {
      if (this.data.authBusy || this.data.busy || !this.sessionCookie) return;
      const revision = ++this.revision;
      this.setData({ authBusy: true, url: "", host: "", error: "", status: "正在获取后台授权地址", authorizedResult: "检测中", loaded: false, playing: false, advanced: false, ended: false, current: 0, duration: 0 });
      try {
        const result = await this.cloudRequest("/api/storage-probe/playback", {}, this.sessionCookie);
        if (revision !== this.revision) return;
        if (result.statusCode === 401) {
          this.sessionCookie = "";
          this.setData({ loggedIn: false });
        }
        if (result.statusCode !== 200) throw new Error(result.data?.error || `请求失败（${result.statusCode}）`);
        const url = result.data?.url;
        if (typeof url !== "string" || !url.startsWith("https://")) throw new Error("后台未返回 HTTPS 播放地址");
        this.setData({ url, host: url.slice(8).split("/")[0].split("?")[0], status: "授权地址已获取，请播放样片", authorizedResult: "后台已授权，待确认播放" });
      } catch (error) {
        if (revision === this.revision) this.setData({ error: readableError(error), status: "授权播放失败", authorizedResult: "未通过" });
      } finally {
        if (revision === this.revision) this.setData({ authBusy: false });
      }
    },
    async logoutProbe() {
      if (this.data.authBusy) return;
      this.setData({ authBusy: true, error: "" });
      try {
        const result = await this.cloudRequest("/api/logout", {}, this.sessionCookie);
        if (result.statusCode >= 400 && result.statusCode !== 401) throw new Error(result.data?.error || "退出失败，请重试");
        this.sessionCookie = "";
        this.revision++;
        this.setData({ loggedIn: false, url: "", host: "", status: "已退出测试账号" });
      } catch (error) { this.setData({ error: readableError(error) }); }
      finally { this.setData({ authBusy: false }); }
    },
    loaded(event) {
      const { duration, width, height } = event.detail;
      this.setData({ loaded: true, duration: Math.round(duration), width, height });
    },
    played() {
      this.setData({ playing: true, status: "播放器已开始播放" });
    },
    progressed(event) {
      const { currentTime, duration } = event.detail;
      const current = Math.floor(currentTime);
      if (current !== this.data.current || duration !== this.lastDuration) {
        this.lastDuration = duration;
        this.setData({
          current,
          duration: Math.round(duration),
          advanced: this.data.advanced || (this.data.playing && currentTime >= 1),
          ...(this.data.playing && currentTime >= 1 ? { status: "视频播放进度正常" } : {}),
        });
      }
    },
    finished() {
      this.setData({ ended: true, status: "视频播放完成" });
    },
    failed(event) {
      this.setData({ error: readableError(event.detail), status: "播放器报告错误" });
    },
    copyReport() {
      const d = this.data;
      const device = typeof wx.getDeviceInfo === "function" ? wx.getDeviceInfo() : {};
      const report = [
        "安颐照护云存储播放测试",
        `设备 ${device.platform || "未知"} ${device.model || ""}`,
        `状态 ${d.status}`,
        `获取地址 ${d.url ? "成功" : "未成功"}`,
        `播放域名 ${d.host || "无"}`,
        `媒体信息 ${d.loaded ? "已加载" : "未加载"} ${d.width}×${d.height}`,
        `开始播放 ${d.playing ? "是" : "否"}`,
        `进度变化 ${d.advanced ? "是" : "否"}`,
        `当前进度 ${d.current}/${d.duration} 秒`,
        `完整播放 ${d.ended ? "是" : "否"}`,
        `错误 ${d.error || "无"}`,
        ...(settings.service ? [`客户端直接取地址 ${d.directResult}`, `未登录后台请求 ${d.anonymousResult}`, `后台授权 ${d.authorizedResult}`] : []),
        "本页仅验证样片播放，不代表家属访问权限已验证。",
      ].join("\n");
      wx.setClipboardData({ data: report });
    },
  });
}

const files = {
  "project.config.json": JSON.stringify({
    appid: project.appid,
    projectname: "anyi-storage-playback-test",
    compileType: "miniprogram",
    miniprogramRoot: "./",
    setting: { es6: true, minified: true, urlCheck: true, postcss: true },
  }, null, 2),
  "app.json": JSON.stringify({
    pages: ["pages/probe/index"],
    window: { navigationBarTitleText: "云存储播放测试", navigationBarBackgroundColor: "#edf8f4", backgroundColor: "#f3f7f6" },
  }, null, 2),
  "app.js": `const settings = require('./settings.js');\nApp({ onLaunch() { if (wx.cloud) wx.cloud.init({env: settings.env, traceUser: false}); } });\n`,
  "settings.js": `module.exports = ${JSON.stringify(settings)};\n`,
  "pages/probe/index.json": "{}\n",
  "pages/probe/index.js": `(${registerProbePage.toString()})();\n`,
  "pages/probe/index.wxml": `<view class="page">
  <view class="title">测试视频播放</view>
  <view class="intro">{{service ? '私有样片验证。先检测客户端和未登录请求，再用现有平台管理员账号测试后台授权播放。' : '请播放样片，检查声音和画面，再拖动进度条试一下。'}}</view>
  <view wx:if="{{service}}" class="card">
    <view class="status">访问权限验证</view>
    <button class="secondary" disabled="{{busy || authBusy}}" bindtap="inspect">检测客户端直接获取</button>
    <view class="note">{{directResult}}</view>
    <button class="secondary" disabled="{{busy || authBusy}}" bindtap="checkAnonymous">检测未登录访问</button>
    <view class="note">{{anonymousResult}}</view>
    <form wx:if="{{!loggedIn && formVisible}}" bindsubmit="loginForProbe">
      <input name="username" placeholder="现有平台管理员账号" autocomplete="off" />
      <input name="password" password="{{true}}" placeholder="密码" />
      <button class="primary" form-type="submit" disabled="{{busy || authBusy}}">登录测试账号</button>
    </form>
    <button wx:if="{{loggedIn}}" class="primary" disabled="{{busy || authBusy}}" bindtap="inspectAuthorized">检测后台授权播放</button>
    <view class="note">{{authorizedResult}}</view>
    <button wx:if="{{loggedIn}}" class="secondary" disabled="{{authBusy}}" bindtap="logoutProbe">退出测试账号</button>
  </view>
  <view class="card">
    <video wx:if="{{url}}" id="sample" src="{{url}}" controls="{{true}}" autoplay="{{false}}" object-fit="contain" bindloadedmetadata="loaded" bindplay="played" bindtimeupdate="progressed" bindended="finished" binderror="failed" />
    <view wx:else class="placeholder">{{status}}</view>
    <view class="status">{{status}}</view>
    <view class="row">获取播放地址<text>{{url ? '成功' : '等待'}}</text></view>
    <view class="row">加载媒体信息<text>{{loaded ? '成功' : '等待'}}</text></view>
    <view class="row">播放进度变化<text>{{advanced ? '正常' : '等待播放'}}</text></view>
    <view class="row">已播放<text>{{current}} / {{duration}} 秒</text></view>
    <view wx:if="{{error}}" class="error">{{error}}</view>
  </view>
  <button wx:if="{{!service}}" class="primary" loading="{{busy}}" disabled="{{busy}}" bindtap="inspect">重新检测</button>
  <button class="secondary" bindtap="copyReport">复制检测结果</button>
  <view class="note">本页仅测试样片播放。家属观看权限需要另行验证。</view>
</view>`,
  "pages/probe/index.wxss": `page{background:#f3f7f6;color:#183e35;font-family:system-ui,sans-serif}.page{padding:40rpx 30rpx}.title{font-size:42rpx;font-weight:600}.intro{font-size:27rpx;line-height:1.7;color:#637d75;margin:16rpx 0 30rpx}.card{background:#fff;border-radius:24rpx;padding:24rpx;margin-bottom:28rpx}video,.placeholder{width:100%;height:390rpx;background:#102c25;border-radius:14rpx}.placeholder{color:#fff;display:flex;align-items:center;justify-content:center;font-size:27rpx}.status{font-size:30rpx;font-weight:600;margin:26rpx 0 20rpx}.row{display:flex;justify-content:space-between;font-size:27rpx;padding:17rpx 0;border-bottom:1rpx solid #eef3f1}.row text{color:#008772}.error{margin-top:24rpx;background:#fff2e8;color:#97472c;padding:22rpx;font-size:25rpx;line-height:1.7;word-break:break-all;border-radius:12rpx}button{font-size:29rpx;border-radius:16rpx;line-height:2.8;margin:16rpx 0}button::after{border:0}.primary{background:#008772;color:white}.secondary{background:#e3f2ed;color:#12614f}.note{font-size:24rpx;color:#71877e;line-height:1.7;margin-top:28rpx}`,
};
for (const [name, content] of Object.entries(files)) {
  const file = path.join(target, name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, "utf8");
}
fs.appendFileSync(path.join(target, "pages/probe/index.wxss"), "\ninput{background:#f3f7f6;border-radius:12rpx;padding:20rpx;margin-top:20rpx;font-size:28rpx}.note{word-break:break-all}");
console.log(`Created playback test project at ${target}`);
