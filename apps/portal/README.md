# 机器人队伍门户 · Robotics portal

[返回通用平台 · Platform](../../README.md) · [独立 API · API guide](../api/README.md) · [前端入口 · Frontend](../web/src/landing.tsx) · [门户服务 · Server](server.mjs) · [English](#english)

这是一个可选的行业示例。队伍可以发布赛季记录、对比机器人版本、开放活动报名和管理工程资料。门户有自己的账号、SQLite 数据库和管理界面，可单独使用，也可与通用内容工作台联动。

An optional application for robotics teams. Publish season records, compare robot revisions, accept event signups and manage engineering resources. The portal runs with its own accounts, SQLite database and editor. It can also share sign-in with the platform.

## 独立运行

使用 Node.js 24.12+ 和 pnpm 11，在仓库根目录执行以下命令。`pnpm portal:setup` 输出的首个管理员链接只能本人使用，启动后在浏览器打开。

```sh
pnpm install --frozen-lockfile
pnpm portal:setup
pnpm portal
```

[访客首页](http://127.0.0.1:15174/) · [网站管理](http://127.0.0.1:15174/manage) · [资料管理](http://127.0.0.1:15174/manage?kind=resource)

**首次开通。** 初始化链接在没有账号时生效，有效期七天。此时重新运行初始化会使旧链接过期。已有账号后，请直接登录，或让管理员在「账号与邀请」中发出新邀请。不要公开邀请链接、地址栏截图或终端记录。

| 入口 | 验证流程 |
| --- | --- |
| 网站管理 `/manage` | 管理员选择角色并创建一次性网站邀请。收件人可直接打开链接或粘贴邀请码，设置用户名和密码后自动登录。常规邀请有效期为 24 小时。 |
| 联动工作区 `/work/accounts` | 配置第三方身份来源后，可发出工作区邀请。对方用本人的第三方账号授权，再由管理员复核。邀请码区分大小写，有效期 72 小时。 |

联动时两个入口都可识别两类邀请。系统只将邀请码交给对应的服务校验。已经提交的申请请等待复核，已完成注册的账号请使用「登录」。

## 日常管理

- 在「首页口号与主图」更换队号、站名、标志与背景。未使用封面时，可以点击机械环或聚焦后按 Enter 加速，也可以暂停动画。系统减动偏好会切换为静帧。
- 先添加赛季，再为各个机器人版本添加同名机构以便对比。示意图与实际工程记录会分别标明。皮筋工具支持拖动或方向键调整轮距、按 Esc 取消拖动，并导出以毫米为单位的 DXF 轮廓。
- 关联活动、视频和资料，活动页会自动汇总。访客可以分享日历日期和资料筛选链接。隐藏导航只影响入口，需要停止公开时请撤下内容。
- 在 `/manage?kind=resource` 添加、改名、排序资料分区。管理员可置顶、移动单份或整区资料。删除分区前先移出全部资料，包括已撤下的项目。编辑可以给新资料和未分区的资料归类。
- 留言公开需提交者同意和人工审核。来信和公开答复保留 90 天。周边栏目提供展示与咨询。只发布获准公开的记录，内部文件通过工作区分享。
- 网络中断时选择「核对结果」读取最新记录，核对不会重复提交修改或邀请。

## 与内容工作台联动

门户默认把 SQLite 文件和上传资料存放在 `.data/portal`。本地 HTTP 只监听回环地址。公开联动需要 HTTPS、两个独立的数据存储和同一个公开源站。

1. 初始化门户后，在根目录运行 `pnpm build:landing` 和 `pnpm build:workspace`。两个客户端分别生成到 `apps/web/dist/landing` 和 `apps/web/dist/work`。
2. 为门户进程配置 `PORTAL_ORIGINS`、`PORTAL_CERTS`、`PORTAL_WORKSPACE=true`、`WORKSPACE_PORT=18347` 和指向工作区构建目录的 `WORKSPACE_WEB`。`PORTAL_ORIGINS` 是用逗号分隔的 HTTPS 源地址列表。证书目录使用 `ftc-ip.key` 和 `ftc-ip.crt` 作为默认证书对。可用 `PORTAL_DOMAIN` 及 `ftc-domain.key`、`ftc-domain.crt` 加载另一组域名证书。
3. 按[后端配置](../api/.env.example)给 API 设置 `NODE_ENV=production`、PostgreSQL、持久化撤销日志、`HOST=127.0.0.1`、`PORT=18347` 和 `PORTAL_DATABASE`。最后一项指向已初始化的门户 `site.sqlite` 绝对路径。`API_ORIGIN` 和 `WEB_ORIGIN` 使用同一公开 HTTPS 源地址。可按需启用 GitHub 并登记对应回调。
4. 分别运行 `pnpm start` 和 `node apps/portal/server.mjs`。门户托管 `/work/` 并转发 `/api/v1/`。门户内容与工作区稿件各自保存。门户通过 `/api/v1/public-index` 读取已公开的工作区条目，内部文件仍由 API 鉴权。

门户管理员管理本地角色。收件员只处理来信，成员可读内部资料。编辑可更新门户内容、在工作区送审。发布员审核工作区稿件，档案员管理私有档案。管理员可在 `/work/accounts` 暂停发布。门户和 API 的数据库、附件及日志应在公开目录之外，分别备份。

使用 `pnpm test:portal` 验证门户，使用 `pnpm test:workspace` 验证联动、邀请与撤权。

## English

### Standalone setup

Use Node.js 24.12+ and pnpm 11. From the repository root, run `pnpm install --frozen-lockfile`, `pnpm portal:setup` and `pnpm portal`. Open the private bootstrap link after startup. It works only before the first account exists and expires in seven days. Repeating setup on an empty installation invalidates earlier links. Once an account exists, sign in at [website management](http://127.0.0.1:15174/manage) or request a new invitation. Keep invitation links and terminal output private.

- **Portal invitations** at `/manage` are single-use and normally last 24 hours. Open the link or paste the invitation, then choose a username and password. Registration signs you in.
- **Workspace invitations** at `/work/accounts` require a configured identity provider. Sign in with your own third-party account and wait for an administrator to review the request. Codes are case-sensitive and valid for 72 hours. In integrated mode both entry points recognize both formats. Each issuing service validates its own codes.

### Publishing and resources

Edit the homepage name, team number, logo and cover. Without a custom cover, click the animated ring or focus it and press Enter to accelerate. Pause is available, and reduced motion shows still artwork.

Create seasons and robot versions, then give equivalent mechanisms matching names to compare them. Illustrations are labeled separately from team records. Move the belt tool’s pulley by dragging or using arrow keys, press Escape to cancel a drag and export DXF outlines in millimeters.

Link videos and files to an event to populate its page. Calendar days and filtered resource lists have shareable URLs. Hiding a menu item changes navigation. Withdraw content to remove public access. At `/manage?kind=resource`, administrators can add, rename, sort and move sections, pin resources and reassign individual items. Move all records, including withdrawn ones, before deleting a section. Editors can categorize new or unfiled entries.

Public messages require author consent and review. Inbox entries and public answers have a 90-day retention window. Merchandise supports inquiries. Share internal files in the authenticated workspace. If a response is lost, choose **核对结果** to reload records without submitting again.

### Shared workspace

The default SQLite database and uploads live under `.data/portal`. Local HTTP binds to loopback. Shared sign-in requires HTTPS, separate stores and one public origin.

1. Initialize the portal. Run `pnpm build:landing` and `pnpm build:workspace`. The outputs are `apps/web/dist/landing` and `apps/web/dist/work`.
2. Set `PORTAL_ORIGINS` to a comma-separated list of HTTPS origins, `PORTAL_CERTS` to the certificate directory, `PORTAL_WORKSPACE=true`, `WORKSPACE_PORT=18347` and `WORKSPACE_WEB` to the absolute workspace build path. Supply the default `ftc-ip.key` and `ftc-ip.crt` pair. An optional `PORTAL_DOMAIN` can select `ftc-domain.key` and `ftc-domain.crt`.
3. Configure the [API](../api/.env.example) with production mode, PostgreSQL, a durable revocation log, `HOST=127.0.0.1`, `PORT=18347` and `PORTAL_DATABASE` pointing to the initialized `site.sqlite`. Set `API_ORIGIN` and `WEB_ORIGIN` to the same public HTTPS origin. GitHub sign-in is optional in this mode. Register its callback when enabling it.
4. Run `pnpm start` and `node apps/portal/server.mjs` separately. The portal serves `/work/` and forwards `/api/v1/`. Each editor keeps its own records. The portal reads published entries via `/api/v1/public-index`. The API checks access to internal files.

Manage portal roles in `/manage`. Inbox staff handle messages only. Members can read internal files. Editors can publish in the portal and submit workspace drafts. Publishers review workspace content, archivists maintain private records and administrators can pause publishing at `/work/accounts`. Keep both databases, uploads and logs private and back them up separately.

Run `pnpm test:portal` for the portal and `pnpm test:workspace` for integration, invitations and revocation.
