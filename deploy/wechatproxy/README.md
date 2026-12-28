# 微信云托管接口转接服务

该服务把小程序的 `wx.cloud.callContainer` 请求转发到现有 Go API，继续使用原服务器的账号、社区权限和 PostgreSQL 数据。云托管中无需再部署数据库。

## 部署参数

- 服务名使用 `anyi-api`。
- 监听端口为 `8080`。
- 环境变量 `UPSTREAM_URL` 为 `https://101.35.131.94`。
- 健康检查可以使用 `GET /livez`，正常返回 204。
- `Dockerfile.wechatproxy` 位于项目根目录，构建上下文也使用项目根目录。
- 当前环境 ID 为 `anyi-prod-d1g1shpie807d2294`。
- 容器规格为 0.25 核 CPU、0.5GB 内存，最少 1 个实例、最多 2 个实例。保留 1 个实例以减少冷启动等待。
- 默认公网域名和内网域名入口关闭，小程序通过 `callContainer` 访问。公网出口开启，用于连接现有服务器。

服务只转发 `/api/` 下的请求。上游必须使用受信任的 HTTPS 证书。账号会话、家属设备 Cookie 和社区选择会传递给原服务，Origin 及 Sec-Fetch-Site 也会保留，由原服务继续验证权限。转接服务没有保存账号密码和长者数据。

可选的私有样片测试接口由 `STORAGE_PROBE_ENV` 和 `STORAGE_PROBE_FILE_ID` 同时启用。它只允许已登录的平台管理员获取指定样片的地址，需要在「云调用」配置 `/tcb/batchdownloadfile`。具体步骤和验证范围见 [视频接入说明](../../docs/video-setup.md)。未配置这两个变量时，服务保持原来的转发行为。

## 构建源代码包

也可以直接从 Git 仓库部署，参数如下。

| 配置项 | 值 |
| --- | --- |
| 仓库 | `https://github.com/cvnert/oldmanmanagement` |
| 分支 | `main` |
| 构建上下文 | 仓库根目录 `.` |
| Dockerfile 名称 | `Dockerfile.wechatproxy` |
| 服务端口 | `8080` |

控制台要求 Dockerfile 与目标目录同级，因此目标目录填写 `.`，Dockerfile 名称填写 `Dockerfile.wechatproxy`。仓库方式构建的是云托管转接服务。视频业务服务、数据库迁移和网页使用各自的部署流程。启用私有样片测试时，仍需设置上文的两个测试环境变量。

在项目根目录运行以下命令。脚本只打包构建所需的源文件，不包含本地配置、数据库及凭据。

```powershell
./deploy/wechatproxy/package.ps1
```

输出为 `.checks/wechatproxy-source.zip`。在云托管服务中使用代码包部署，Dockerfile 路径为 `Dockerfile`，端口填写 `8080`，并设置上述环境变量。

## 小程序配置

云服务运行后，在构建小程序的终端中设置实际环境 ID 和服务名。

```powershell
$env:MINIAPP_CLOUD_ENV = '<控制台中的环境ID>'
$env:MINIAPP_CLOUD_SERVICE = 'anyi-api'
npm --prefix miniapp run build:weapp
```

小程序 AppID 必须具有该云环境的访问权限。构建只需要环境 ID 和服务名，不需要把云账号密钥放进客户端。H5 继续使用原有 HTTP 接口配置。

## 验证

```powershell
go test ./cmd/wechatproxy
npm --prefix miniapp run test:transport
npm --prefix miniapp run typecheck
```

已在微信开发者工具中验证线上登录、Cookie 保存、未分配社区时禁止读取档案、退出后会话失效。线上验证使用无社区权限的临时账号，验证后账号及会话已清理。真实档案数据未作为此次验证的输出。

本地接口测试另外覆盖家属授权和退出。真机界面与家属扫码仍需实际体验确认。
