# 凯顿客服团队协作功能规划（局域网 + 你的电脑作为服务端）

> 状态：规划中，等待最终确认后开始实现。**未改动任何实现代码。**
> 已确认：方案 A 中心化团队服务，服务端运行在**你当前的 Windows 电脑**上（局域网），不使用云服务器。

## 1. 已确认的决策

| 项目 | 确认结果 |
| --- | --- |
| 服务端设备 | 用你的 Windows 电脑当服务端（局域网） |
| 网络 | 局域网内网 HTTP（不启用 HTTPS） |
| 固定访问地址 | 推荐用电脑名或固定局域网 IP（无需你懂路由器设置，有引导） |
| 运行方式 | Windows 后台服务直接运行 Node.js（不装 Docker） |
| 登录 | 用户名或邮箱 + 密码；管理员创建成员，或凭邀请码自行注册（不做邮件验证/找回） |
| 角色 | 管理员、客服；客服默认可查看全部聊天 |
| 数据迁移 | 导入当前本机数据作为团队初始数据 |
| AI 生成 | 仍在各成员本机 DSH Host 生成，服务端只存结果与来源 |
| 实时刷新 | 阶段 1 直接上 SSE 实时推送 |
| 内部备注 | 团队可见，不做指定成员私密备注 |
| 备份 | 每日备份，保留 360 天，备份到你的电脑（建议不同文件夹/不同磁盘） |
| Agent 工具 | 团队模式下以当前登录成员身份操作并记录日志 |
| 单机模式 | 保留，团队模式按需开启 |
| 现有插件功能 | 聊天/模板/知识库/订单/设置/搜索/图片/AI 回复全部保留 |

## 2. 整体架构

```
你的 Windows 电脑（服务端 + 你本人的 DSH）
┌─────────────────────────────────────────────────────────────┐
│  Windows 后台服务: kaidun-team-server (Node.js)              │
│   ├─ HTTP API  http://0.0.0.0:8787/api/v1/*                 │
│   ├─ SQLite  D:\kaidun-team\data\team.db                    │
│   ├─ 附件    D:\kaidun-team\data\uploads\                   │
│   ├─ SSE     /api/v1/events                                 │
│   └─ 每日备份 D:\kaidun-team\backups\（保留 360 天）         │
│                                                             │
│  你的 DSH → 凯顿客服插件 Host → http://127.0.0.1:8787        │
└─────────────────────────────────────────────────────────────┘
        ▲ 局域网 HTTP（http://<你的电脑名或局域网IP>:8787）
        │
┌───────┴──────────┐   ┌──────────────────┐
│ 成员 B 电脑 DSH  │   │ 成员 C 电脑 DSH  │
│ 凯顿客服插件     │   │ 凯顿客服插件     │
│ （本机生成 AI）  │   │ （本机生成 AI）  │
└──────────────────┘   └──────────────────┘
```

分工：

- **你的电脑上的团队服务是唯一数据源**：聊天、消息、订单、模板、知识库、成员、权限、附件、活动日志。
- **AI 回复仍由每位成员本机 DSH 插件 Host 生成**（复用现有 `llm`/`attachments` 和视觉模型）；服务端只存生成结果、模型来源、作者成员。
- **浏览器只访问本机插件路由**：插件 Host 携带登录令牌访问服务端（局域网 HTTP 内网信任），令牌存 `ctx.credentials`，不写配置文件明文、不进浏览器。
- 团队模式下所有写操作都通过服务端 API，以当前登录成员身份校验权限并记录活动日志。

## 3. 部署与运行（你的 Windows 电脑）

### 3.1 后台服务

- 新增 `server/` 目录：Node.js 22+，依赖尽量少（优先只用 Node 内置模块：`node:http`、`node:crypto`、`node:fs`；SQLite 优先用 Node 22.5+ 的 `node:sqlite`，若当前 Node 版本不支持则引入 `better-sqlite3` 或按实际版本适配）。**实现前先检测你电脑的 Node 版本**。
- 启动脚本：`server/run-server.cmd` / `server/server.js`，监听 `0.0.0.0:8787`。
- Windows 后台常驻方式（无需 Docker）：
  - 提供 `server/scripts/install-service.ps1`：用 **NSSM** 或 Windows 任务计划程序创建开机自启服务（隐藏窗口、失败自动重启、日志重定向）。
  - 提供 `uninstall-service.ps1` 与日志查看方式。
- 日志写入 `D:\kaidun-team\logs\`，按天滚动。
- 开机自启；确保电脑**不休眠、不自动关机**（系统电源设置说明），否则成员无法访问；你电脑关机/断网期间，成员只能看本地缓存（只读），写操作提示离线。
- 首次安装：运行脚本 → 初始化管理员（引导令牌或命令行创建）→ 设置固定地址 → 导入数据 → 生成邀请码/创建成员。
- 防火墙：仅放行专用网络的 TCP 8787 端口（脚本自动添加规则）；只监听局域网地址、不对公网做端口映射。

### 3.2 固定访问地址（不需要你手动改路由器）

成员需要输入一个稳定的地址。提供三种方式，按可行性自动引导：

1. **用你电脑的局域网 IP**：`ipconfig` 查看（如 `192.168.1.20`），写成 `http://192.168.1.20:8787`。问题：路由器重启后 IP 可能变。
2. **推荐：在路由器里给这台电脑保留固定 IP**（DHCP 地址保留）——只需在路由器管理页点几下；到时给出图文步骤跟着做即可。
3. **用电脑名**：写成 `http://<电脑名>:8787`，很多局域网/Windows 网络可通过名称解析；若解析不通则用 IP。
4. 也提供 **Windows 里手动设置静态 IP** 的备选步骤（需知道网关/DNS，不优先推荐）。

实现上插件只需填写一个服务地址，三种方式都兼容。

### 3.3 备份（每日，保留 360 天）

- 服务端内置定时备份：每天固定时间（默认 02:30）导出数据库（SQLite `VACUUM INTO` 一致性快照）+ 打包附件。
- 备份位置：`D:\kaidun-team\backups\`（可配置）；**建议放到不同磁盘/不同文件夹**。备份到"你的电脑"已确认。
- 保留 360 天，按天一个目录/压缩包，自动清理超期备份；磁盘容量不足时在日志和界面提示（360 天附件多时需留意磁盘空间）。
- 提供恢复脚本/步骤：停止服务 → 恢复数据库与附件 → 启动。
- 备份文件仅限本机账户访问。

## 4. 账号与权限

- **登录**：用户名或邮箱 + 密码；服务端不发送邮件，不做邮件验证/找回；管理员可重置密码。
- **首次初始化**：`ADMIN_BOOTSTRAP_TOKEN` 或 CLI 创建第一个管理员，之后失效。
- **成员来源**：管理员直接创建成员（设置初始密码）或生成邀请码（一次性、可设角色与有效期），成员用邀请码自行设置名称/账号/密码。
- **角色**（阶段 1 两种）：
  - **管理员**：全部权限——成员/邀请管理、团队与店铺设置、发布/删除模板与知识库、查看活动日志、处理聊天。
  - **客服**：查看全部聊天/订单/模板/知识库；处理聊天（发送/生成回复、内部备注、手动状态/优先级/类型、认领/转派/释放）；使用模板与知识库；提交模板/知识库修改建议；查看自己的活动记录。
  - 后续如需只读/稽核角色可再加。
- 团队模式下未登录只能看本地只读缓存，所有写操作禁用；Agent 工具以当前登录成员身份执行，权限不足返回明确错误。

## 5. 数据模型（SQLite）

- `teams`：id、name、settings_json、created_at。
- `members`：id、team_id、name、login（用户名/邮箱，唯一）、password_hash、role、status（active/disabled）、color、created_at、last_seen_at。
- `sessions`：token_hash、member_id、expires_at、created_at、last_used_at。
- `invites`：id、code_hash、role、created_by、expires_at、used_by、used_at。
- `conversations`：id（CS-1024…）、team_id、subject、status（open/pending/replied/closed）、priority、type、channel、buyer_name、buyer_email、order_id、assignee_id、assigned_by、assigned_at、created_by、updated_by、created_at、updated_at、last_message_at、version。
- `messages`：id、seq（会话内递增）、conversation_id、team_id、role（buyer/seller）、author_id、text、images_json、meta_json（模板/知识库/模型/来源）、created_at、updated_at。
- `conversation_reads`：conversation_id、member_id、last_read_seq。
- `orders`：现有字段 + version、updated_by、updated_at。
- `templates`、`knowledge`：现有字段 + status（draft/published）、created_by、updated_by、version、review_note。
- `attachments`：id、team_id、conversation_id、message_id、filename、media_type、size、sha256、storage_path、created_by、created_at。
- `activity_logs`：id、team_id、actor_id、action、object_type、object_id、summary、diff_json、created_at。
- `settings`：team_id、data_json、version、updated_by、updated_at。
- `events`（SSE 断线补偿）：自增 id、team_id、type、payload_json、created_at，保留最近若干条。
- `migrations`：版本记录。

并发规则：

- 消息只追加；写 AI 回复带 `baseVersion`，若他人已先写入导致会话版本变化，返回 409 + 最新会话，UI 提示"有先到的回复，请查看后重新生成/重试"。
- 字段编辑（状态/优先级/负责人/订单/模板等）带 `version`，冲突返回 409 不静默覆盖。
- 会话 ID 在事务内编号生成，防止并发重号。
- 手动状态：状态只能人工标记（单人/批量）；回复、买家消息、AI 生成不自动改状态；每次状态变化写活动日志。

## 6. 服务端 API（`/api/v1`）

- 认证：`POST /auth/bootstrap`、`/auth/login`、`/auth/logout`、`GET /auth/me`。
- 邀请/成员：`POST /invites`、`POST /invites/accept`、`GET/POST/PATCH /members`、`POST /members/:id/disable`、`POST /members/:id/reset-password`。
- 聊天：`GET /conversations?filter=&q=&status=&assignee=&sort=`、`POST /conversations`、`GET /conversations/:id`、`PATCH /conversations/:id`（带 version）、`POST /conversations/:id/messages`、`POST /conversations/:id/reply`（带 baseVersion）、`POST /conversations/:id/assign`、`POST /conversations/:id/read`、`POST /conversations/batch-status`。
- 订单：`GET /orders`、`PATCH /orders/:id`。
- 模板/知识库：`GET/POST/PATCH/DELETE`、`POST /:id/submit`、`POST /:id/approve`、`POST /:id/reject`。
- 设置：`GET/PUT /settings`。
- 附件：`POST /attachments`、`GET /attachments/:id`（鉴权）。
- 活动：`GET /activity?actor=&type=&before=&limit=`。
- 导入：`POST /import`（管理员一次性导入本地 state.json；已有数据时拒绝并要求确认）。
- 快照：`GET /snapshot`（插件 `/state` 用；按当前成员计算未读、负责人、成员表等）。
- 实时：`GET /events`（SSE，带 Last-Event-ID 补偿；事件：conversation.created/updated/deleted、message.added、reply.added、assignee.changed、status.changed、order.updated、template.*、knowledge.*、member.*、activity）。
- 健康检查：`GET /healthz`。
- 错误格式 `{ error: { code, message, details? } }`；401/403/404/409（带最新数据）/429。

## 7. 插件改造

### 7.1 配置与凭证

- 配置新增 `team.mode`（`local`/`team`，默认 `local`）、`team.serverUrl`（如 `http://192.168.1.20:8787` 或 `http://<电脑名>:8787`）。
- 登录令牌存 `ctx.credentials`（键含 serverUrl 与成员），退出即删；不写配置文件明文。
- 团队模式下用 `RemoteStore` 实现与现有 `LocalStore` 相同的方法，服务端为数据源；客户端页面/Agent 工具保持调用方式。

### 7.2 Host 侧

- `TeamClient`：局域网 HTTP 请求封装（超时、重试、401 处理、统一错误转换）。
- 团队模式：
  - `/state` 从服务端 `/snapshot` 取数据并附带未读、成员列表、当前成员信息、连接状态；写操作 → 对应服务端 API。
  - 订阅服务端 `/events` SSE：断线自动重连（退避）并用 `Last-Event-ID` 补偿；收到事件后刷新本地快照，并通过本机 SSE `/plugins/kaidun-cs/events` 推给页面，页面收到后重新拉取 `/state`。
  - AI 生成回复：从服务端取最新会话详情、共享模板/知识库、设置 → 本机 `llm` 生成（保留视觉识别）→ 带 `baseVersion` 写回服务端；409 返回冲突给 UI。
  - 离线：读本地缓存，写操作报错提示；恢复后自动重新同步。
  - Agent 工具：映射到服务端 API，以当前成员身份；新增团队工具：`kaidun_whoami`、`kaidun_list_members`、`kaidun_claim_conversation`、`kaidun_assign_conversation`、`kaidun_set_conversations_status`、`kaidun_activity_log`，写操作均记日志。
  - 本地模式行为完全不变。
- 数据导入：设置页管理员触发，把当前 `state.json` 上传 `POST /import`。

### 7.3 客户端 UI

- **顶部**：当前成员头像/姓名/角色、团队名、连接状态（在线/重连中/离线）。
- **设置页**「团队协作」：服务地址、登录/注册（邀请码）、退出登录、当前成员信息、本地/团队模式切换、导入本机数据（管理员）、同步状态与上次同步时间。
- **新增「团队」页**（团队模式显示）：成员列表与管理（管理员：创建成员/邀请码/停用/改角色/重置密码）、活动日志（按成员与类型筛选）。
- **聊天列表**：负责人头像/名字、筛选「全部/分配给我/未分配」、未读红点、正在处理提示；保留状态筛选、搜索、批量手动状态。
- **聊天详情**：负责人显示与操作（认领、转派、释放）；消息显示发送者与时间、AI 来源；内部备注团队可见并支持 @成员（输入联想成员列表）；状态人工标记并显示最近操作人。
- **冲突处理**：409 时弹窗提示谁更新了/有先到的回复，提供「刷新查看」与「重新生成」。
- **模板/知识库**：显示发布状态；客服可提交审核，管理员发布/拒绝。
- **SSE 实时**：收到事件后自动刷新列表与当前聊天；重连后补偿拉取。
- 保留现有全部能力：聊天样式（左 AI/右输入）、图片粘贴与识别、AI 回复参考模板与知识库、长会话上下文、搜索（含 AI 回复内容）、手动/批量状态。

## 8. 分阶段实施计划

### 阶段 1：团队 MVP（预计 6–9 个工作日）

1. **服务端 `D:\harness-我\kaidun-cs\server\`**
   - 骨架、SQLite（先检测 Node 版本）、迁移、配置、日志、健康检查。
   - 认证（bootstrap/login/logout/me、会话令牌）、邀请码、成员管理、RBAC。
   - 全部数据 API（聊天/消息/订单/模板/知识库/设置/附件/活动/快照/导入/批量状态/分配/已读）。
   - SSE `/events`（含 Last-Event-ID 补偿）。
   - 每日 02:30 备份、360 天保留、恢复脚本。
   - API 自动化测试（`node:test` + fetch）。
2. **插件改造**
   - `RemoteStore`/`TeamClient`、团队/本地模式切换、登录/注册/邀请码、模式配置。
   - 缓存与离线只读、SSE 订阅与本地事件推送、冲突处理。
   - 客户端 UI：顶部成员栏、设置页团队区、团队页（成员/邀请/活动）、聊天列表与详情协作功能、模板/知识库审核。
   - Agent 工具团队身份化与新增工具；本地模式回归。
   - 数据导入。
3. **Windows 部署**
   - 后台服务安装/卸载脚本（NSSM 或任务计划程序）、防火墙规则、开机自启、日志。
   - 固定 IP/电脑名的操作说明。
4. **验收**
   - 你的电脑启动服务，成员 B 用邀请码注册；
   - A、B 同时在线，A 发送买家消息，B 立即收到（SSE）；B 回复 AI 生成并写回，A 立即可见；
   - 分配/认领/转派后对方实时看到；状态手动/批量与活动日志正确；
   - 两人同时生成回复时后写者收到冲突提示；未登录不能写；客服不能做管理员操作；
   - 重启服务数据不丢；备份生成且可恢复；本地单机模式所有旧测试通过。

### 阶段 2：协作增强（预计 2–3 个工作日）
- 在线状态/正在输入（可选）、@提及提醒、站内未读中心。
- 模板/知识库审核流程完善与历史版本、活动日志分页筛选/导出。
- 冲突接管、SSE 压力与稳定性优化、刷新体验打磨。

### 阶段 3：可选扩展（按需）
- 飞书/邮件/Webhook 通知、审计导出、多店铺/多团队、Tailscale 远程访问指引。

## 9. 需要你最后确认

1. 本规划中「服务端用你的 Windows 电脑、Node 后台服务、内网 HTTP、SSE 阶段 1 上线、备份 360 天到本机、两角色」是否全部照此执行？
2. 你的电脑当前是否安装过 Node.js？版本是多少（没有的话我会给出安装步骤，或使用打包好的 Node 运行时）？电脑是否 24 小时开机？
3. 邀请码注册/管理员直接创建成员都可以，还是只要其中一种？
4. 备份目录默认放 `D:\kaidun-team\backups`（或你指定一个位置），是否可以？如果电脑有第二块磁盘，建议放在第二块盘。
5. 确认后我就开始阶段 1 实现。
