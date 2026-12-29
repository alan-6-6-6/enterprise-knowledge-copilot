# AGENTS.md — enterprise-knowledge-copilot

本项目按《AI 开发策略：Superpowers + GitHub Issues》**轻量档**执行。
**本文件规定的确认点、信息出处规则与安全底线，优先于各技能默认的停顿点和保存位置。**

## 开工必读

- `docs/dev-strategy.md`：完整《AI 开发策略：Superpowers + GitHub Issues》原文，**每次开工必读**，是流程的唯一出处；本文件是它的项目级落地摘要，冲突时以 `docs/dev-strategy.md` 为准。
- `docs/brief.md`：只是需求讨论的输入，不作为需求依据；需求以 `docs/superpowers/specs/` 为准。

## 信息出处（每类信息只留一处）

| 信息 | 唯一出处 | 其他地方怎么用 |
| --- | --- | --- |
| 完整开发策略 | `docs/dev-strategy.md` | 开工必读，本文件与 Issue/PR 只引用 |
| 需求与验收标准（AC） | `docs/superpowers/specs/` | 只引用编号或放链接 |
| 界面样式 | `docs/design/` | Issue 和 PR 只放链接 |
| 任务内容与进度 | GitHub 任务 Issue | 不另存任务清单或总计划 |
| 单张任务的实现计划 | 对应 PR 的描述 | 开工时写，不长期维护 |
| 总 Issue | 摘要、需求文件链接、任务链接 | 不复制需求正文 |

内容冲突时，需求以 `specs/` 为准，样式以 `docs/design/` 为准；两者互相矛盾时停下来问用户。

## 界面关卡

- **关卡一（第 1.5 步）**：界面定样，用户确认界面之前不生成需求文档。
- **关卡二（第 4 步合并前）**：每类新页面的第一版，必须给用户截图或可点击演示并确认后才能合并；沿用已确认样式的页面可先自动合并，截图攒 3～5 张一起给用户看，最终验收前必须看完；样式有变化先经用户确认，再更新 `docs/design/`；无法截图时直接说明，改为提供预览链接或安装包，不得跳过。
- **浏览器插件检查项**：弹窗尺寸、设置页、嵌入测试网页后不错位、不影响原网页；所有平台均检查加载中、空数据、出错三种状态。
- 轻量档为**单次审查**（一个全新 Agent 同时核对需求与代码质量）。

## 自治与上报规则

出现以下情况必须停下来等用户确认：

- **不可逆或高风险**：删除数据、破坏性变更、发邮件或消息、付款、改线上配置或部署到生产、接触真实用户数据或密钥；
- **需求问题**：有歧义、互相矛盾，或需要增减范围；
- **界面问题**：新页面类型的首版待确认，或需要改变已确认的样式；
- **卡住**：同一问题修了三次仍不通过；
- **动闸门**：第 1 张任务建成后，要修改 CI 或分支保护，或要删除、跳过、放宽已有测试。用户的令牌没有 Administration 和 Workflows 权限属于有意设置，不要尝试申请提权或索要更高权限。
- **需求与设计文档差异**：任何改动 `docs/superpowers/specs/` 或 `docs/design/` 的 PR 一律不自动合并，先停下把差异给用户看。

上报时用日常语言说明：发生了什么、有哪些选择、推荐哪个、不处理会怎样。等待期间继续做不受影响的任务。
CI 失败时查根因，不得绕过检查；开发环境不提供生产密钥和生产数据权限。

## CI 测试与运行环境

- `test-build` 必须一次性装好 Node、Playwright 与无界面 Chromium，并启动本地 HTTP 服务；之后各任务新增测试只补测试用例与测试文件，不再修改 workflow。
- 正文提取、可见性、密码框与隐藏内容相关测试在**真实浏览器（Playwright 无界面 Chromium）**里跑；`jsdom` 只用于纯规则测试（句子切分、关键词匹配、数字与时间识别、高亮判定等）。
- 分支保护必填检查名称保持 `test-build` 与 `secret-scan`，不改名称、不放宽。

## 安全底线（硬约束）

1. **日志不出现敏感原值**：密码和 token 一律不记录；手机号、身份证、邮箱、完整地址使用掩码或带密钥的 HMAC；错误堆栈和调试日志同样适用。
2. **密钥不进代码库**：密钥、token、数据库密码走环境变量或密钥管理；普通项目用 `.env` 并加入 `.gitignore`；不要把密钥放进会发给用户的前端代码。
3. **安全检查进 CI**：密钥扫描与测试一起运行，不通过就禁止合并。
4. **不外传真实数据**：禁止把真实用户数据放进 prompt、Issue、PR、截图或测试用例。

## 技能对照表（第 0.5 步开工自检）

技能文件根目录：仓库内相对路径 `.codebuddy/skills/<name>/SKILL.md`（项目级技能，随仓库提交，新会话可读；来源与版本见 `.codebuddy/skills/SOURCES.md`）。
本工具无法自动调用 slash command 时，按表直接读取对应 `SKILL.md` 执行，并提示用户手动输入相应命令。

| 步骤 | 先读哪个技能文件 | 备注 |
| --- | --- | --- |
| 0. 准备 | `.codebuddy/skills/setup-matt-pocock-skills/SKILL.md`、`.codebuddy/skills/triage/SKILL.md` | `/setup-matt-pocock-skills` 需用户手动输入一次；命令不可用时直接读其 `SKILL.md` 执行 |
| 1. 需求讨论 | `.codebuddy/skills/brainstorming/SKILL.md` | 每次只问一个最关键的问题 |
| 1.5 界面定样 | 本文件「界面关卡」 | 无对应技能文件 |
| 2. 需求文档与总 Issue | `.codebuddy/skills/brainstorming/SKILL.md` + 本文件「信息出处」 | 沿用已确认设计，不重复提问 |
| 3. 拆分任务 | `.codebuddy/skills/to-tickets/SKILL.md`、`.codebuddy/skills/triage/SKILL.md` | 发布时加 `ready-for-agent` 标签 |
| 4. 自动实现 | `.codebuddy/skills/subagent-driven-development/SKILL.md` → `.codebuddy/skills/writing-plans/SKILL.md`、`.codebuddy/skills/using-git-worktrees/SKILL.md`、`.codebuddy/skills/test-driven-development/SKILL.md`、`.codebuddy/skills/requesting-code-review/SKILL.md`、`.codebuddy/skills/receiving-code-review/SKILL.md`、`.codebuddy/skills/verification-before-completion/SKILL.md`、`.codebuddy/skills/finishing-a-development-branch/SKILL.md` | 按单张 Issue 依次执行 |
| 5. 最终验收 | `.codebuddy/skills/verification-before-completion/SKILL.md` + 本文件「界面关卡」 | 新 Agent 逐条核对 AC |

只能由用户手动调用的命令：`/setup-matt-pocock-skills`（到时提示用户输入）。

## Agent skills

### Issue tracker

Issues 存放在本仓库的 GitHub Issues（使用 GitHub API 或 `gh` CLI）。See `docs/agents/issue-tracker.md`.

### Triage labels

使用五类默认 triage 标签：`needs-triage`、`needs-info`、`ready-for-agent`、`ready-for-human`、`wontfix`。See `docs/agents/triage-labels.md`.

### Domain docs

单上下文布局（根目录 `GLOSSARY.md` + `docs/adr/`）。See `docs/agents/domain.md`.
