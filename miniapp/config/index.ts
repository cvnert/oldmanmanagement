import type { UserConfigExport } from "@tarojs/cli";
const useDefaultCloud = process.env.TARO_ENV === "weapp" && !process.env.MINIAPP_API_BASE;
const cloudEnv = process.env.MINIAPP_CLOUD_ENV ??
  (useDefaultCloud ? "anyi-prod-d1g1shpie807d2294" : "");
const cloudService = process.env.MINIAPP_CLOUD_SERVICE ??
  (useDefaultCloud ? "anyi-api" : "");
if (!!cloudEnv !== !!cloudService) {
  throw new Error("MINIAPP_CLOUD_ENV 和 MINIAPP_CLOUD_SERVICE 必须同时配置");
}
const config: UserConfigExport = {
  projectName: "anyi",
  date: "2026-12-19",
  designWidth: 375,
  deviceRatio: { 375: 2 },
  sourceRoot: "src",
  outputRoot: "dist/" + process.env.TARO_ENV,
  framework: "react",
  compiler: "webpack5",
  cache: { enable: false },
  defineConstants: {
    API_BASE: JSON.stringify(
      process.env.MINIAPP_API_BASE ||
        (process.env.TARO_ENV === "h5" ? "" : "http://127.0.0.1:3180"),
    ),
    DEMO_ENABLED: JSON.stringify(process.env.MINIAPP_DEMO !== "0"),
    CLOUD_ENV: JSON.stringify(cloudEnv),
    CLOUD_SERVICE: JSON.stringify(cloudService),
  },
  mini: {
    webpackChain(chain) {
      if (process.env.NODE_ENV === "production")
        chain.optimization.minimizer("terserPlugin").tap((args) => {
          args[0].parallel = false;
          return args;
        });
      if (process.env.NODE_ENV === "production")
        chain.optimization.minimizer("cssoWebpackPlugin").tap((args) => {
          args[0].parallel = false;
          return args;
        });
    },
  },
  h5: {
    webpackChain(chain) {
      if (process.env.NODE_ENV === "production")
        chain.optimization.minimizer("terserPlugin").tap((args) => {
          args[0].parallel = false;
          return args;
        });
      if (process.env.NODE_ENV === "production")
        chain.optimization.minimizer("cssoWebpackPlugin").tap((args) => {
          args[0].parallel = false;
          return args;
        });
    },
    publicPath: "/",
    staticDirectory: "static",
    router: { mode: "hash" },
    postcss: { pxtransform: { enable: true, config: {} } },
  },
};
export default config;
