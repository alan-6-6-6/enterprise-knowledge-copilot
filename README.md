# Enterprise Knowledge Copilot（Chrome 侧边栏摘要扩展）

一个纯本地规则的 Chrome MV3 侧边栏扩展：点击「读取当前页面」读取当前标签页的标题、网址与正文可见文字，用固定规则生成 **页面主题 / 关键要点 / 数字与时间 / 下一步** 四部分摘要，并支持一键复制。

**明确不做**：不接 AI 模型、不调用网络 API、不做后端、不上架商店；不做设置页、历史记录、账号与云同步、不修改原网页 DOM、不读取密码框或表单输入值、不读取隐藏内容、不提权。

## 技术栈

- Chrome Manifest V3：`sidePanel`、`action`、`service-worker`、`scripting`、`optional_host_permissions`
- 原生 JavaScript（无前端框架、无运行时依赖），CSS 按 C 版界面定样
- Node.js >= 20（仅开发与测试）：`node --test`、Playwright 无界面 Chromium、jsdom（仅纯规则测试）
- 构建产物：`dist/extension.zip`

## 功能清单

- **按需授权**：安装时不申请全站权限；首次点击「读取当前页面」时在当前按钮的 `click` 事件里直接申请一次 `<all_urls>` 网站内容权限，允许后不再弹窗；拒绝后再次点击可重新申请。
- **可见正文提取**：优先取 `main` / `[role=main]`，否则合并全部 `article`；正文过短或无语义正文区时回退全页；排除 `nav`、`aside`、`footer`、对应 ARIA role、精确噪声类名/ID 白名单、隐藏元素、未展开的 `<details>`、密码框与表单控件；不改动原页面 DOM。
- **四部分固定规则摘要**：页面主题、关键要点、数字与时间、下一步；页面主题排除页脚内标题与含「ICP备」「公网安备」的标题，无合格标题时回退 `<title>` 去站点后缀；关键要点中的约束/禁令句置顶并以红框 +「重点」徽标突出；各栏目超出条数时显示「另有 N 条…」提示。
- **来源与旧摘要保护**：来源卡片显示读取时间、标题与网址；切换标签页或当前页跳转后旧摘要变灰并显示「旧摘要」提示条、禁用复制；切回原页且网址未变时自动恢复；加载中隐藏旧摘要。
- **复制**：仅成功生成且来源未过期时「复制摘要」可用；复制文本与屏幕四部分顺序、条目及「另有 N 条」提示一致；成功/失败分别提示。
- **异常处理**：读取超时 5 秒、脚本出错、无正文、不可读页面（`chrome://` 等）、授权被拒均有对应状态与提示；失败可点「重试」；并发读取只接受最后一次请求结果；控制台日志只含事件名、状态、耗时、字符数与错误类型，不记录标题、网址、正文、表单值或剪贴板内容。

## 目录结构

| 路径 | 作用 |
| --- | --- |
| `src/manifest.json` | MV3 清单：声明权限、侧边栏入口与 service worker |
| `src/service-worker.js` | 安装/启动时设置「点击图标打开侧边栏」 |
| `src/sidepanel.html` | 侧边栏结构：工具栏、来源卡片、四部分、状态块与底栏 |
| `src/sidepanel.css` | C 版界面样式（360px 主宽，兼容 320px），含加载/空/失败/旧摘要态 |
| `src/sidepanel.js` | 侧边栏交互：状态机、权限申请触发、读取、渲染、旧摘要检测、复制与脱敏日志；独立打开 HTML 时显示演示骨架 |
| `src/page-reader.js` | `ensureHostPermission()` 与 `readCurrentTab()`：权限申请、当前标签页查询、脚本注入、注入错误检查与读取时间格式化 |
| `src/content-extractor.js` | 自包含正文提取函数 `extractArticle(doc)`，作为 `chrome.scripting.executeScript` 的 `func` 注入，供 `page-reader.js` 选用 |
| `src/summary-rules.js` | 纯规则：句子切分、标题/元信息判定、下一步、页面主题、关键要点、数字与时间、复制文本拼装；可独立在 Node 中测试 |
| `src/demo-summary.js` | 侧边栏 HTML 独立预览时的假数据（不用于真实读取） |
| `scripts/build.js` | 校验 manifest 与入口文件，复制 `src/` 到 `dist/` 并打包 `dist/extension.zip` |
| `test-pages/01-*.html`～`11-*.html` | 本地验收测试页 01～11：噪声过滤、多 article、回退阈值、词边界、数字时间、要点为空、高亮、禁令置顶、空正文、规则修订正反例、页脚标题与备案号回退 |
| `tests/` | 68 项自动化测试；真实浏览器测试覆盖正文提取（AC-7 覆盖 01～11）、可见性、密码框、隐藏内容、渲染与状态机，`*.rules.test.js` 用 jsdom/Node 测纯规则 |
| `docs/superpowers/specs/` | 需求与验收标准（AC）唯一出处 |
| `docs/design/` | 界面定样（C 版）唯一出处 |
| `docs/evidence/` | #12 授权前后截图证据 |
| `.github/workflows/` | `test-build`（测试与构建）、`secret-scan`（密钥扫描） |

## 本地运行与加载

1. 准备 Node >= 20，安装开发依赖：

   ```bash
   npm ci
   ```

2. 运行测试与构建：

   ```bash
   npm test
   npm run build
   ```

   构建会生成 `dist/` 目录与 `dist/extension.zip`。开发时可直接加载 `src/`，发布包可解压 `dist/extension.zip` 后加载。

3. 启动本地 HTTP 服务（用 HTTP 打开测试页，避免 `file://` 与真实网页权限行为不一致）：

   ```bash
   python3 -m http.server 8000
   ```

4. 在 Chrome 中加载扩展：
   - 打开 `chrome://extensions`，开启「开发者模式」；
   - 点「加载已解压的扩展程序」，选择本仓库的 `src/`（或解压后的 `dist/`）；
   - 点击工具栏中的扩展图标，打开侧边栏。

5. 走通主流程：
   - 打开 `http://127.0.0.1:8000/test-pages/01-noise-filter.html`；
   - 在侧边栏点「读取当前页面」，首次弹窗点「允许」；
   - 侧边栏显示来源卡片与四部分摘要；
   - 点「复制摘要」，粘贴到文本编辑器核对顺序与内容。

6. 可选：直接在浏览器打开 `src/sidepanel.html` 可查看 C 版演示骨架（假数据，不读取真实页面）。

## 权限与数据去向

- 请求权限：`sidePanel`、`scripting`，以及按需申请的 `optional_host_permissions: ["<all_urls>"]`；无其他权限。
- 只在点击「读取当前页面」时注入当前标签页并读取可见正文；不发起对外网络请求，不写 `chrome.storage` / `localStorage` / IndexedDB，不上传任何内容。
- `chrome://extensions` 等无权限页面显示「当前页面不能读取」，不抛出异常。

## 测试与 CI

- `npm test` 自动发现 `tests/**/*.test.js`，当前共 **68 项测试**，含纯规则测试与 Playwright 真实浏览器测试（浏览器测试由本地 HTTP 服务提供页面）；对应需求验收标准 **AC-1 ～ AC-61**。
- `npm run build` 校验 manifest 入口并产出 `dist/extension.zip`。
- CI 必填检查：`test-build`、`secret-scan`；分支保护要求两项通过后才可合并。

## 已知问题

以下为固定规则下的已知限制，暂无计划引入 AI 或语义模型：

1. **同行元信息无法整行排除**：元信息行按行首匹配（如「发布日期：」「生效日期：」「更新时间：」「更新日期：」）；若同一行还含文号或正文说明，无法整行排除，其中数字仍可能进入「数字与时间」。
2. **帮助文档中的「无需…」能力说明**：「无需自建机房」「无需人工干预」等句子按既定否定词规则进入「下一步」，需要人工判断是否属于待办要求。
3. **长文档条目过多**：规则不做语义聚类，四部分各有条数上限，较长的制度/帮助文档可能出现较大的「另有 N 条…」数值，需回看原文。
4. **非普通 DOM 可见文字**：`iframe`、Canvas 渲染内容以及未展开的 `<details>` 不纳入读取范围。

## 信息出处与相关链接

- 需求与 AC：`docs/superpowers/specs/2026-12-28-enterprise-knowledge-copilot.md`
- 界面定样：`docs/design/README.md`
- 开发策略：`docs/dev-strategy.md`
- 任务总览：[#8](https://github.com/alan-6-6-6/enterprise-knowledge-copilot/issues/8)
- 规则修订记录：[#42](https://github.com/alan-6-6-6/enterprise-knowledge-copilot/issues/42)（已关闭）
