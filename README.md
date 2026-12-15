# FTC Team Site

A headless website backend for robotics teams. Publish build stories, organize seasons and share resources without redeploying a frontend. A private roster and a separate public profile let a team keep its history without publishing every member’s details.

面向机器人队伍的独立官网后端。编辑可以发布工程故事、整理历届赛季、更新共享资料，无需重新部署前端。队员档案与公开简介分开管理，保留队史不等于公开每位队员的信息。

**API only · 仅提供 API** — Bring your own public website and editor. 本仓库不含访客网页或可视化编辑器。

[中文说明](#中文说明) · [OpenAPI 3.1](docs/backend/openapi.json) · [Configuration / 配置](apps/api/.env.example)

## What you can build

- **Publish once, reuse across pages.** Assign a post to an event or season, then show it on the homepage and in relevant collections. Preview drafts, detect conflicting edits and restore an older revision without immediately replacing the live page.
- **Keep the roster private.** Record a member’s roles and contributions without creating a login. A public profile needs approval for its exact revision. Withdrawing that approval removes the profile from public listings and search.
- **Share the right version.** Publish files or HTTPS links with credits, terms of use, tags and an optional expiry. Resources default to team access. A stable download URL checks the current release and permissions on each request.
- **Change teams without changing authorship.** Sign in through GitHub OAuth or OpenID Connect. Bind multiple identities to one account, grant time-limited roles and revoke access without removing past work.

## Run the demo

Use **Node.js 24.12+** and **pnpm 11**. The demo uses an in-memory PGlite database with fictional data. No separate database or OAuth application is needed.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Open the [API index](http://127.0.0.1:8347/) or try these GET requests:

| Endpoint | Result / 返回内容 |
| --- | --- |
| [`/api/v1/site`](http://127.0.0.1:8347/api/v1/site) | Navigation, categories and current season · 导航、分类与本季 |
| [`/api/v1/resolve?path=/`](http://127.0.0.1:8347/api/v1/resolve?path=/) | The homepage as ordered content blocks · 首页区块 |
| [`/api/v1/members`](http://127.0.0.1:8347/api/v1/members) | Approved public profiles · 获准公开的队员简介 |
| [`/api/v1/resources`](http://127.0.0.1:8347/api/v1/resources) | Public files and links · 公开资料 |
| [`/openapi.json`](http://127.0.0.1:8347/openapi.json) | API contract for the enabled modules · 已启用模块的接口契约 |

To try member access, send `POST /api/v1/auth/demo` with JSON `{"as":"member"}` and the `X-Site-Request: 1` header. Keep the returned cookie in the same client and request `GET /api/v1/team/resources`. The demo login is not registered in normal development or production. Keep the demo on loopback and use fictional data only. Stopping the process clears the database.

## Integrate and build

The API uses TypeScript, Fastify and Zod. Start with the [OpenAPI contract](docs/backend/openapi.json) to build a client without accessing the database. Browser clients should include cookies on authenticated requests. Non-browser clients without an `Origin` header must include `X-Site-Request: 1` on writes.

| Command | Purpose / 用途 |
| --- | --- |
| `pnpm verify` | Check formatting and types, compile and run tests · 格式、类型、构建和测试 |
| `pnpm openapi` | Regenerate the API contract · 重新生成接口契约 |
| `pnpm build` | Compile the API · 编译后端 |
| `pnpm start` | Start the configured persistent service · 启动已配置的持久服务 |
| `pnpm ops help` | List migration, export and recovery commands · 查看迁移、导出和恢复命令 |

For a persistent site, use the [configuration example](apps/api/.env.example) and supply real values outside version control. Register each provider’s callback as `{API_ORIGIN}/api/v1/auth/{provider}/callback`. A new site requires two administrators using different sign-in providers. Production requires HTTPS, PostgreSQL, GitHub OAuth, an independent OIDC provider and durable storage for the revocation log. File type validation is not a malware scanner; review uploads before approval.

## 中文说明

### 使用场景

- **一篇文章，多处展示。** 将文章关联到活动或赛季，首页及对应列表自动收录。草稿可以预览和比较，遇到并发修改会提示冲突，恢复历史版本不会直接覆盖线上内容。
- **档案不等于公开资料。** 没有登录账号的校友也能入档。公开简介需要按稿件版本授权，撤销后从公开列表和搜索中移除。
- **资料更新不换链接。** 文件和外链均可标注作者、许可、版本及期限。资料默认为队内可见，下载时重新核对当前版本与访问权限。
- **换届不丢作品。** 通过 GitHub OAuth 或 OpenID Connect 登录，一个账号可绑定多个身份。设置角色和任期，离队时撤权，已有作品仍保留归属。

### 本机试用与正式运行

使用 Node.js 24.12 或更高版本及 pnpm 11。在仓库根目录依次运行 `pnpm install --frozen-lockfile`、`pnpm dev`，打开 [API 入口](http://127.0.0.1:8347/)。演示使用内存数据库和虚构样例，无需额外配置。只在本机试用，不要录入真实资料，停止进程后数据清空。

要对比公开和队内资料，可在同一 HTTP 客户端向 `POST /api/v1/auth/demo` 发送 JSON `{"as":"member"}`，带上请求头 `X-Site-Request: 1`，保留返回的 Cookie，再请求 `GET /api/v1/team/resources`。普通开发与生产模式均不提供演示登录。

构建持久站点时，参考[配置样例](apps/api/.env.example)，不要提交真实配置。回调地址为 `{API_ORIGIN}/api/v1/auth/{provider}/callback`。首次启动需预置两位使用不同身份来源的管理员。正式运行需要 HTTPS、PostgreSQL、GitHub OAuth、独立 OIDC 来源和持久化的撤销清单。配置完成后依次运行 `pnpm build`、`pnpm start`。上传格式校验不代替安全扫描，发布附件前请复核内容与许可。
