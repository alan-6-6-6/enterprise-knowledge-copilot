# 界面定样（C 版）

本文件只记录**样式与布局**；四部分摘要的挑选优先级、显示顺序、复制文本与状态规则以
`docs/superpowers/specs/2026-12-28-enterprise-knowledge-copilot.md` 为唯一出处。

## 画布与组件

- 宽度：360px 基准，兼容 320px；高度随侧边栏视口自适应。
- 背景 `#f4f6f8`；正文 `#1f2937`；字号 `12px`；行高 `1.55`；字体 `"Noto Sans CJK SC", "Microsoft YaHei", system-ui, sans-serif`。
- 顶部工具条：白底、`1px solid #e5e7eb` 下边框，「读取当前页面」蓝色主按钮（`#2563eb`、白字、圆角 `6px`）。
- 滚动内容区：卡片间距 `8px`，底部留白 `18px`，避免内容被底部固定复制栏遮挡。
- 底部固定栏：白底、`1px solid #e5e7eb` 上边框，左侧状态文字（`#6b7280`、`10px`），右侧「复制摘要」按钮（文案不含 ✓；禁用态灰底 `#e5e7eb`、文字 `#9ca3af`）。

## 卡片样式

- 来源卡片：白底、圆角 `8px`、左边框 `3px solid #2563eb`，含「读取来源（已读取的页面）」、读取时间、标题（`12.5px` 加粗 `#111827`）、网址（`10px` `#6b7280`）。
- 页面主题：白底横条，标签「页面主题」（`10px` `#6b7280`）+ 主题文字（`600` `#111827`）。
- 关键要点 / 数字与时间 / 下一步：白底圆角卡片，标题 `12px` 加粗 `#111827` 带色块圆点（红 `#dc2626` / 紫 `#7c3aed` / 橙 `#b45309`）；列表 `ul` 左缩进 `18px`。
- 约束高亮：含「不得 / 禁止」的完整原句用 `#fef2f2` 背景、`3px solid #dc2626` 左边框、`#991b1b` 加粗文字与红底白字「重点」徽标；适用于所有栏目。
- 「另有 N」提示：`#fffbeb` 背景、`#92400e` 文字、`10.5px`、圆角 `4px` 标签。

## 状态原型

| 状态 | 原型 | 截图 |
| --- | --- | --- |
| 正常 | `prototypes/C-normal.html` | `prototypes/C-normal-360.png`、`prototypes/C-normal-320.png` |
| 加载中 | `prototypes/C-loading.html` | `prototypes/C-loading-360.png` |
| 读取失败 | `prototypes/C-error.html` | `prototypes/C-error-360.png` |
| 旧摘要 | `prototypes/C-stale.html` | `prototypes/C-stale-360.png` |
| 空内容 | `prototypes/C-empty.html` | `prototypes/C-empty-360.png` |

## 规则出处

摘要规则、状态切换与复制行为见需求文档 §3.2～§3.3 与 AC-1～AC-54。
