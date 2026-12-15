import React from "react";
import { createRoot } from "react-dom/client";
import { ConfigProvider, App, Spin } from "antd";
import Brand from "./shared/Brand";
import "./style.css";
import zhCN from "antd/locale/zh_CN";
import dayjs from "dayjs";
import "dayjs/locale/zh-cn";
dayjs.locale("zh-cn");

const Family = React.lazy(() => import("./family/Family"));
const Staff = React.lazy(() => import("./care/Staff"));
const Portal = React.lazy(() =>
  import("./portal/Portal").then((m) => ({ default: m.Portal })),
);

const theme = {
  token: {
    colorPrimary: "#008571",
    colorLink: "#007f70",
    colorText: "#182f36",
    colorTextSecondary: "#5b717c",
    colorBorder: "#d9e4e4",
    colorBgLayout: "#f3f7f7",
    borderRadius: 9,
    controlHeight: 39,
    controlHeightLG: 46,
    fontFamily: '"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif',
  },
  components: {
    Button: { autoInsertSpace: false, primaryShadow: "0 2px 4px #00786216" },
    Table: { headerBg: "#f3f8f7", rowHoverBg: "#f5fcfa" },
    Modal: { titleFontSize: 19 },
    Form: { itemMarginBottom: 18 },
  },
};
createRoot(document.getElementById("root")).render(
  <ConfigProvider
    theme={theme}
    locale={zhCN}
    button={{ autoInsertSpace: false }}
  >
    <App>
      <React.Suspense
        fallback={
          <div className="empty">
            <Spin />
          </div>
        }
      >
        {location.pathname === "/family" ? (
          <Family />
        ) : (
          <Portal Staff={Staff} Brand={Brand} />
        )}
      </React.Suspense>
    </App>
  </ConfigProvider>,
);
