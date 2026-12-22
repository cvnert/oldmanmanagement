# 安颐照护小程序开发版

使用 Taro、React 和 TypeScript，复用项目的 Go API。当前支持微信小程序构建和浏览器预览，两种界面使用相同的业务代码。

## 本地预览

在 miniapp 目录执行以下命令。

```powershell
npm ci
npm run build:h5
npm run preview
```

打开 http://127.0.0.1:5190。可以选择工作人员演示或家属演示，无需账号和网络服务。演示中的姓名、测量数值及服务记录均为虚构，修改仅保留在当前 JavaScript 会话，重新进入演示会重置。

通过真实账号登录时，请先在项目根目录执行 `npm run demo`。默认连接本机 3180 端口，演示账号口令由根目录 demo.ps1 生成，保存在已忽略的 data/demo-login.txt。浏览器预览代理仅监听 127.0.0.1，并只允许转发到本地 HTTP 服务。它用于开发调试。

## 目前可体验的流程

| 身份 | 功能 |
|---|---|
| 工作人员及管理员 | 账号登录、社区切换、社区工作台、搜索长者、标签筛选、建档及编辑、填写服务记录、录入及编辑健康监测 |
| 已启用排班的工作人员 | 负责的长者、预约、提醒、开始及完成服务，遵循原系统的访问范围 |
| 长者及家属 | 输入家属链接和一次性授权码、查看共享记录和健康监测、预约服务、日常提醒、退出设备授权 |
| 共用 | 查看与取消待服务预约、新建提醒、确认及延后提醒、手机布局 |

健康监测支持血压、血糖及测量时段、心率、体重。趋势按近 7、30、180 天筛选，以柱状图展示最近六次测量。服务记录新建时默认家属可见，健康监测默认仅内部可见。工作人员可编辑共享范围，家属刷新页面后生效。

家属入口沿用现有设备授权机制。有档案管理权限的工作人员可在小程序「长者 → 长者详情 → 家属二维码」生成或查看与电脑端共用的二维码，保存图片或复制链接。核实使用人后，单独发放 15 分钟内有效的一次性授权码。家属在小程序「扫码或授权进入」扫码或粘贴链接，输入授权码绑定。工作人员可撤销单台设备，也可停用二维码并撤销该长者的全部授权。开发版尚未接入微信账号自动登录和小程序码生成。平安守护可单独配置一次性微信订阅，详见项目根目录 README。

家属退出会撤销该设备的访问资格。其他已授权设备和长者二维码继续有效。后端的 family 请求支持 logout 模式，线上 Go 服务已更新此接口。

## 微信小程序构建

```powershell
npm run build:weapp
```

构建结果位于 dist/weapp。微信开发者工具导入 miniapp 目录即可读取 project.config.json。

项目已配置小程序 AppID `wx4241ba9403100fd6`。微信开发者工具已通过编译和扫码预览构建，模拟器中已验证工作人员工作台、档案、标签筛选、健康详情、家属日程及退出演示。账号密钥不应写入前端代码或提交到 Git。

当前上传版本为 `0.1.1`，已在微信后台作为体验版提供，入口为 `pages/index/index`。真实账号请求通过微信云托管转接到现有社区平台。工作人员演示和家属演示均使用虚构数据，与真实账号入口分开。

微信小程序默认使用云环境 `anyi-prod-d1g1shpie807d2294` 下的 `anyi-api` 服务，调用 `wx.cloud.callContainer`，复用原服务器的账号和数据。配置的环境 ID 和服务名属于公开路由信息。H5 预览继续连接本地开发服务。

如需在微信开发者工具内连接本机服务，可显式指定本地地址。此设置仅用于电脑调试，手机无法通过该地址连接电脑。

```powershell
$env:MINIAPP_API_BASE = 'http://127.0.0.1:3180'
npm run build:weapp
```

构建时也可以指定已配置好的 HTTPS 接口地址，并关闭演示入口。指定 API 地址后默认不启用云托管调用。

```powershell
$env:MINIAPP_API_BASE = 'https://your-api.example.com'
$env:MINIAPP_DEMO = '0'
npm run build:weapp
```

云转接服务的构建和部署说明见 [deploy/wechatproxy](../deploy/wechatproxy/README.md)。已通过微信开发者工具验证线上账号登录、会话 Cookie 保存、未授权社区访问限制及退出后会话失效，验证使用的临时账号已删除。未进行真机自动化验证。微信账号身份绑定和正式发布流程仍待完成。

## 验证

```powershell
npm run typecheck
npm run build:weapp
npm run build:h5
npm run test:demo
npm run test:transport
```

真实接口测试从项目根目录运行。

```powershell
. ./demo.ps1 -DatabaseOnly
$env:TEST_DATABASE_URL = $env:DATABASE_URL
$env:MINIAPP_E2E = '1'
go test -p 1 -run TestMiniappFlow -count=1 -v ./internal/httpapi
```

浏览器测试使用本机 Edge，依赖根项目的 playwright-core。真实接口测试在数据库事务内执行并回滚，覆盖建档、标签、服务记录、监测共享、家属设备绑定与撤销、预约和角色访问范围。
