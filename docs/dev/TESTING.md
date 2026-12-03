# Campus Agent — 验收与复现

> Owner：Dev · 当前目标：浏览器个人申请任务 + 一次性日历导出

## 不依赖 AI 的本地检查

在仓库根目录执行：

~~~sh
node --check public/app.js
node --check public/taskboard-core.js
node --check public/taskboard.js
node --check api/chat.js
node --test tests/taskboard-core.test.cjs
git diff --check
~~~

预期：JS 语法、Astro 类型检查及静态构建成功，RFC5545 / 日期 / 任务验证单测全过，无 Git whitespace 错误。全站测试消费 `dist/`，而非开发源码中的空 public 目录。完整本地验证使用 `npm run check`。

## 实际浏览器回归

~~~sh
npm ci
npm run test:browser
~~~

普通站点验收使用桌面 Chrome/Chromium 1440×900、横屏平板 WebKit 1376×1032 DPR2 触控、竖屏手机 WebKit 440×956 DPR3 触控。离线 service worker、实际剪贴板权限与日历导出保留独立的 Chromium 集成测试。浏览器依赖由 package-lock.json 锁定；GitHub-hosted Ubuntu 使用预装的 Chromium/WebKit。既有 smoke 已移除个人 Mac 路径。测试用本地 HTTP server，模拟合法官方数据，不在 GitHub 触发真实模型调用、日历写入或学校登录。

验收流程：
1. 默认通知列表中标题跳转浙江大学官方 URL；打开 Progress 后，尚未核对的日期只进入“线索”，不成为任务。
2. 核对并创建任务（测试用截止日 +2 天）：Progress 长条出现，今日看板显示“还剩2天”；完成状态手动改变。
3. 下载 `.ics` 后校验 UTF-8、换行、UTC/全天事件，Google 按钮只打开 TEMPLATE URL。
4. 刷新页面状态保持；在 390px 手机 viewport 无横向溢出，页面不抛 JS 异常。
5. 无 BYOK/后台数据库时任务界面仍可用。

近期一次本机测试记录：2026-11-19；单元测试 7/7；本地 Chrome smoke 测试任务创建、下载、完成状态、持久化与移动端均通过。**这不等于生产环境浏览器、iOS Calendar 导入、未来订阅端点已经验证。**

## 部署后真验收

- 检查 Vercel 项目是正确的 Hobby team、Vercel Auth 仍开启、目标 commit 与部署一致。
- 用 Vercel CLI 授权访问或账号本人直接打开站点。匿名访问预期重定向登录页。
- 读取 `https://raw.githubusercontent.com/mykcs/campus-agent-data/main/data/notices.json`，确认 `checked_at`、来源覆盖与健康状态。
- 检查 Vercel deployment list：因采集器数据更新而新增的 deployment 应为 0。
- 新版视图：导航、日期确认、Progress、今日看板、正常官网跳转、iPhone PWA 视口；不在未测试时声称真实远程 iPhone 已通过。
- 不调用真实 Kimi/Google OAuth/Apple 订阅就不能宣称相应连接成功；这些是独立验收项。

## 主要回归风险

| 失败情况 | 防护 / 证据 |
| --- | --- |
| 把报名开始日误作截止日 | `date_candidates` 不自动建任务；用户核对复选框 |
| SGT/PT 交界导致少一天 | `sgtToday` + 日期序号测试 |
| 今天任务已经完成仍显示逾期 | `done` 优先于日期警告 |
| 长中文 ICS 被截断或无法导入 | 按 RFC5545 折行（UTF-8 字节≤75），时间 UTC |
| 网站重构后 iPhone 横向溢出 | 390px Playwright width 检查 |
| 数据抓取失败却显示一切正常 | 来源状态、`checked_at`、错误展示 |
| 私人状态进入 GitHub | 任务只存在 localStorage；不要把浏览器导出文件提交 |

## Evidence-based workflow supervisor — release and regression gate

The feature is tracked in [Issue #31](https://github.com/mykcs/campus-agent/issues/31) with the frozen WS-A01–WS-A12 acceptance matrix. Read the latest issue checkpoint and current integrated PR before modifying task state, backup, reminder, AI proposal, or protected-site appearance. The initial implementation is the [integrated candidate #39](https://github.com/mykcs/campus-agent/pull/39). A candidate and its tests do not mean this feature is deployed. Confirm actual main source and production separately; use the issue as the sole live progress ledger.

- **Completion and restoration:** payment is not registration. Keep one task-state owner. Test payment without submit, submit without verified official confirmation, unknown applicability, invalid dependencies, explicit human review, reopen after change, v1/v2 backup and actual refresh/restore. A legacy same-ID restore must not strip workflow evidence; changed completed records require renewed review. For damaged data, preserve/export original state before explicit recovery, retain raw bytes on write failure and never silently mark complete. Exercise the actual browser import controls as well as pure validators. Do not assume these newer files/functions exist on main until the feature is integrated.
- **AI proposal:** verify source/locator and unresolved conditions or gaps (including multiple public documents, contradictions and inaccessible sources). Model output remains unverified; it cannot self-certify, replace existing confirmed evidence, or set a deadline without human review. Use synthetic/private-safe fixtures, not real school-login submissions, payment records or credentials. Keep manual use possible without AI.
- **Appearance and first load:** exercise cold light and dark starts at all three configured viewports, system preference and explicit switch/refresh, computed body typography and effective background contrast, keyboard focus and actual next-action visibility after saving. An observed 440px WebKit regression in the appearance experiment made computed body line-height `normal` instead of `26.4px` and dropped other body styles. Removing the header native select was the discriminating probe; using a keyboard-operable appearance button passed the prior failing checks. Do not ban native selects generally or claim the underlying WebKit engine cause was proved. Preserve the original cold-load checks instead of testing only after a theme toggle.
- **Publication:** require exact-head hosted Core and Browser results and inspect the actual protected deployment identity. Anonymous HTML/Reader/JSON/text/CSS/API requests must not expose content; authorized routes must reach the application (GET on a POST-only API may correctly return 405). Reuse an existing authorized session; never create a bypass or relax SSO for testing. A login-protection label is not authentication. Local reminder cadence is not off-page delivery; keep actual push consent/private-state/expiry/revocation/device receipt separately gated.

Regression evidence is linked in [the feature checkpoint](https://github.com/mykcs/campus-agent/issues/31#issuecomment-7357576886) and [candidate CI](https://github.com/mykcs/campus-agent/actions/runs/46961955000). On that exact candidate, the 56 unit/check cases and the browser suite, including the added overview-focus assertion, passed; verify the job logs and current revision before reusing any result. The earlier 22-pass/2-scoped-skip local browser matrix is emulation, not physical-device or user acceptance. This is an engineering lesson and verification route, not a change to feature or deployment state.
