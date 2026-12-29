const { test } = require("node:test"),
  React = require("react"),
  ts = require("typescript"),
  assert = require("assert/strict"),
  vm = require("vm");
const { window } = new (require("jsdom").JSDOM)('<div id="app"></div>');
global.window = window;
global.document = window.document;
global.IS_REACT_ACT_ENVIRONMENT = true;
const { act, createElement: h } = React;
const root = require("react-dom/client").createRoot(
  document.querySelector("#app"),
);
let video,
  tick,
  now = 100,
  downloads = 0,
  finish,
  removed,
  abort = 0,
  retry = 0;
const taro = {
  getFileSystemManager: () => ({ unlink: (o) => (removed = o.filePath) }),
  downloadFile() {
    downloads++;
    const task = new Promise((resolve) => (finish = resolve));
    task.abort = () => abort++;
    return task;
  },
};
const mods = {
  react: React,
  "react/jsx-runtime": require("react/jsx-runtime"),
  "@tarojs/components": {
    View: "div",
    Text: "span",
    Video: (p) => {
      video = p;
      return null;
    },
  },
  "../../components/UI": { ButtonX: "button" },
  "@tarojs/taro": taro,
};
const out = {};
vm.runInNewContext(
  ts.transpileModule(
    require("fs").readFileSync(
      require("path").join(__dirname, "../src/pages/videos/WechatPlayer.tsx"),
      "utf8",
    ),
    {
      compilerOptions: {
        jsx: ts.JsxEmit.ReactJSX,
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2020,
        esModuleInterop: true,
      },
    },
  ).outputText,
  {
    require: (k) => mods[k],
    exports: out,
    Date: { now: () => now },
    setInterval: (f) => (tick = f),
    clearInterval: () => {},
  },
);
test("HLS renewal, seek, pause, fallback and temporary file cleanup", async () => {
  const props = {
    play: { url: "https://example.invalid/movie" },
    position: { current: 0 },
    paused: { current: false },
    retry: () => retry++,
  };
  const render = () => act(() => root.render(h(out.default, props)));
  props.play.hls = "https://example.invalid/view-1.m3u8";
  await render();
  assert.equal(video.src, props.play.hls);
  video.onPlay();
  video.onTimeUpdate({ detail: { currentTime: 236.5 } });
  const old = video;
  props.play = {
    url: "https://example.invalid/renewed",
    hls: "https://example.invalid/view-5.m3u8",
  };
  await render();
  assert.equal(video.src, props.play.hls);
  assert.equal(video.initialTime, 236.5);
  old.onTimeUpdate({ detail: { currentTime: 0 } });
  old.onPause();
  old.onError();
  assert.equal(props.position.current, 236.5);
  assert.equal(props.paused.current, false);
  video.onTimeUpdate({ detail: { currentTime: 105 } });
  video.onPause();
  props.play.hls = "https://example.invalid/view-2.m3u8";
  await render();
  assert.equal(video.autoplay, false);
  assert.equal(video.initialTime, 105);
  now += 9000;
  tick();
  assert.equal(video.src, props.play.hls);
  video.onPlay();
  await act(() => video.onError());
  assert.equal(video.src, props.play.url);
  assert.equal(video.initialTime, 105);
  assert.equal(downloads, 0);
  await act(() => root.render(null));
  props.position.current = 0;
  await render();
  now += 8100;
  await act(() => tick());
  assert.equal(video.src, props.play.url);
  assert.equal(downloads, 0);
  await act(() => root.render(h(out.default, props)));
  video.onPause();
  now += 9000;
  tick();
  assert.equal(downloads, 0);
  video.onPlay();
  video.onTimeUpdate({ detail: { currentTime: 3 } });
  now += 7999;
  tick();
  assert.equal(downloads, 0);
  now += 501;
  await act(() => {
    tick();
    tick();
  });
  assert.equal(downloads, 1);
  await act(async () =>
    finish({ tempFilePath: "wxfile://temp.mp4", statusCode: 200 }),
  );
  assert.equal(video.src, "wxfile://temp.mp4");
  assert.equal(video.initialTime, 3);
  now += 8500;
  await act(() => tick());
  assert.match(document.body.textContent, /重新播放/);
  await act(() => document.querySelector("button").click());
  assert.equal(retry, 1);
  await act(() => root.render(null));
  assert.equal(removed, "wxfile://temp.mp4");
  delete props.play.hls;
  await act(() => root.render(h(out.default, props)));
  await act(() => {
    video.onError();
  });
  await act(() => root.unmount());
  assert.equal(abort, 1);
});
