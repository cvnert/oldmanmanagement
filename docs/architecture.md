# 安颐照护架构与生产部署

一个 Go 进程提供 HTTP API 和 Vite 构建的静态页面。PostgreSQL 保存业务数据和登录会话。社区是数据隔离边界。当前规模下，账号授权、业务写入和审计可以共用数据库事务，无需跨服务协调。

## 代码边界

| 目录 | 职责 |
| --- | --- |
| cmd/server | 选择运行模式、连接池生命周期、监听和停机 |
| internal/config | 解析环境变量并校验访问地址 |
| internal/httpapi | 路由、来源校验、会话、请求体限制、事务、审计和响应转换。账号管理及批量写入的部分 SQL 仍在对应处理器内 |
| internal/identity | 密码规则和社区角色权限 |
| internal/care | 档案和服务记录的输入模型、时间校验、社区范围查询与写入 |
| internal/family | 家属链接签发、撤销及允许共享的字段查询 |
| internal/importer | 表格读取、导入格式校验和行号定位 |
| internal/postgres | 连接池和事务共用的数据库接口、版本迁移、初始账号与演示数据 |
| src/portal、src/admin | 登录、社区切换、账号和社区管理 |
| src/care、src/family、src/shared | 照护工作台、家属页、通用组件与请求客户端 |

管理端请求通过会话获取账号，服务端按 X-Community 查询角色。写请求由 protect 开启事务，处理器使用当前请求的数据库对象。业务写入和审计都成功后才提交并返回响应。新写接口需在路由中声明权限和审计动作，查询条件使用已授权社区。家属接口单独按有效凭证读取允许的字段。

## 发布

在仓库根目录构建，将可执行文件和 dist 目录放在同一工作目录。SQL 已嵌入程序。

```sh
npm ci
npm run build
go vet ./...
go test ./...
go build -trimpath -o anyi ./cmd/server
```

1. 先备份数据库并验证恢复。使用迁移账号注入 DATABASE_URL，空库首次初始化时另设 ADMIN_PASSWORD。运行 `./anyi migrate`，成功后移除初始密码。生产命令拒绝 DEMO=1。
2. 为服务进程单独配置 DATABASE_URL。运行账号需要 community 模式的 USAGE、迁移表的 SELECT、业务表相应的读写权限及序列使用权限。无需建表权限。后续迁移新增表时同步维护授权。
3. 设置 STAFF_ORIGIN 和 FAMILY_ORIGIN 为实际 HTTPS 源地址，不带路径。反向代理保留原始 Host，仅允许代理访问应用端口。同机代理可设 BIND_ADDR=127.0.0.1。默认端口为 3180。
4. 从发布目录运行 `./anyi serve`。程序先校验已知迁移版本和摘要。检查 /livez 和 /readyz 均返回 204 后接入流量。数据库查询失败时 /readyz 返回 503。日志以 JSON 输出到标准输出。
5. 停机前移除流量，发送 SIGTERM。服务最多等待 25 秒完成 HTTP 请求，部署平台应预留足够的退出时间。

迁移文件按文件名排序，例如 `002_add_index.sql`。已应用的文件保持不变，改动写入新文件。迁移在事务内串行执行，摘要写入 community.schema_migrations。初始迁移保留原建表脚本的旧档案归属逻辑。升级旧库应先在备份副本验证。回退应用前确认表结构兼容，当前没有自动降级脚本。

## 回归与上线边界

使用专用测试数据库，设置 TEST_DATABASE_URL 和 BROWSER_CHANNEL=chrome，安装 Chrome 后运行 `npm run build` 和 `go test -count=1 -v ./...`。测试事务会回滚，但序列可能前移。GitHub Actions 使用独立 PostgreSQL 服务执行上述检查。

正式处理真实档案前，仍需落实家属身份核验和共享授权、登录限流、备份恢复演练与告警。当前持码人可见完整紧急联系人号码。管理端仍一次读取整个社区的档案和记录，需根据目标社区规模压测并规划分页。
