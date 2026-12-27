# `idea-landscape` 大白话用法示例与双模综合实跑集

> 📌 **运行版本与后续迭代重要说明**：
> 本目录下收录的 3 组完整报告是在项目早期 **`v1.1.0` 版本**（`2026-11` · 主笔模型 `Gemini Carbon` + 独立复核 `gpt-6.2-astra · ultra` 实时联网）下实跑留档的。
> **目前项目已持续迭代至 `v1.6.0`**：相比这批 `v1.1.0` 早期样板，现行版本已新增：**① 置顶 30 秒核心结论卡与速读版 4 列短词速览表、② 代表产品真实操作演示截图/GIF 提取（含溯源元数据）与直达体验外链、③ 强制具体 `YYYY-MM` 时间线与过时旧做法开门见山纠偏、④ `anysearch` 并发社媒检索与 `clean_fetch.py` 72 小时快照自动预热及 `gh api` 仓库核验、⑤ Codex 真单模 `max` 净室防裂变与前置配额保护，以及 ⑥ 审前初稿快照留存与回复中强制披露 Codex 正负向影响/潜在方向偏差**。现在安装最新版本跑出的报告在扫读体验与排雷深度上均比本历史样板更进一步。
>
> **阅读提示**：本目录保留了每组示例的《产品经理速读版》《完整研究版》、双页互跳 HTML 与原始复核报告 `codex-audit.md/.json`；无论哪个版本，**全程均用普通人一眼能看懂的大白话撰写**（仅区分详略，绝不堆砌生造术语）。

---

## 一、运行环境、模型分工与实测耗时参考

| 模式 | 实际运行环境与模型 | 实测耗时范围 | 适用场景 |
| :--- | :--- | :--- | :--- |
| **标准单模版** | `macOS Antigravity` · 主笔模型 **`Gemini Carbon`** | **约 `13～16 分钟`** | 随口冒出的日常小点子、想快速看个大概脉络时使用 |
| **双模精校综合版（本示例集全部采用）** | `macOS Antigravity` · **`Gemini Carbon`** + **`gpt-6.2-astra · ultra`**（经 `@openai/codex-sdk` 开启 `live` 实时联网两步盲搜与复核）+ 二次回源合流 | **全流程约 `35～38 分钟`**（其中 GPT `ultra` 两步本身约 `12.5～14.7 分钟`） | 准备实际选型采购、决定做不做新工具、或敲定关键业务/技术架构时使用 |

---

## 二、常见大白话提问方式（直接照着随口说即可）

1. **【新点子摸底（Idea）】**
   > *“我有个想法：平时工作群太多，开个会回来几百条未读消息，想做个能自动把群里重要消息、@我的事和待办拎出来汇总提醒的小工具，帮我看看现在大家做到哪一步了？”*
2. **【行业 / 赛道做法研究】**
   > *“我想研究一下‘把播客、长视频或会议录音变成图文笔记和知识卡片’这个方向，目前市面上主流产品都在怎么做、做到什么程度、普遍卡在哪？”*
3. **【架构与方案取舍决策】**
   > *“Agent 协作应该怎么做？可以 Agent 之间互相调用么？还是说将底层开放成 Tool，两个 Agent 不互相调用？哪个决定更合适？”*
4. **【找现成软件平替或拼工具】**
   > *“我想找个能做 X 的工具，某某软件太贵/太重了，帮我看看有没有免费顺手的替代品，或者拿两个现成小工具拼起来解决的办法？”*

---

## 三、三组 GPT 审核综合终版索引、实测耗时与增量亮点

### 示例 1：【Idea 新点子摸底 · IM 提效】多平台办公群聊未读重点、@提问与待办汇总
- **运行环境与模型**：`Antigravity (macOS)` · `Gemini Carbon` + `gpt-6.2-astra · ultra` 实时联网盲搜与复核综合版
- **实测耗时明细**：**总计约 `37.3 分钟`**
  - `Gemini Carbon` 初稿检索与成文：约 `15.8 分钟`
  - `gpt-6.2-astra · ultra` 两步盲搜与复核：`14.0 分钟`（Step 1 无初稿盲搜 `280.7s` / 联网检索 `67` 次 + Step 2 对照复核 `560.7s` / 联网检索 `57` 次，合计检索 `124` 次）
  - 一手回源核实、双报告合流与 HTML 渲染：`7.5 分钟`
- **产物入口**：
  - 默认首读：[产品经理速读版 (`pm-brief.md`)](./01-idea-im-efficiency/pm-brief.md) ｜ [HTML 阅读页 (`pm-brief.html`)](./01-idea-im-efficiency/pm-brief.html)
  - 深入备查：[完整研究版 (`full-research.md`)](./01-idea-im-efficiency/full-research.md) ｜ [HTML 阅读页 (`full-research.html`)](./01-idea-im-efficiency/full-research.html)
  - 双模审计原件：[GPT Ultra 盲搜与复核报告 (`codex-audit.md`)](./01-idea-im-efficiency/codex-audit.md)
- **GPT 审核带来的真实综合增量**：补齐了飞书专属工作伙伴（跨群晨报与重点群盯 `@我` 送草稿）、企业微信 + 腾讯云 WorkBuddy 联合套件、钉钉悟空（`39 元/月` 个人档）、Slack `Activity` 与官方 MCP、Claude `message-sweep` 跨应用合并追问及 `Slacker`（区分已读与已解决）；同时从源码和 Issue 抓出了飞书 `lark-cli` 未读状态误报 Issue `#2918` 与企微命令行 7 天授权过期等关键隐性成本。

---

### 示例 2：【行业做法研究】把播客、长视频或会议录音变成图文笔记和知识卡片
- **运行环境与模型**：`Antigravity (macOS)` · `Gemini Carbon` + `gpt-6.2-astra · ultra` 实时联网盲搜与复核综合版
- **实测耗时明细**：**总计约 `36.5 分钟`**
  - `Gemini Carbon` 初稿检索与成文：约 `12.9 分钟`
  - `gpt-6.2-astra · ultra` 两步盲搜与复核：`14.7 分钟`（Step 1 无初稿盲搜 `363.1s` / 联网检索 `124` 次 + Step 2 对照复核 `519.8s` / 联网检索 `48` 次，合计检索 `172` 次）
  - 一手回源核实、双报告合流与 HTML 渲染：`8.9 分钟`
- **产物入口**：
  - 默认首读：[产品经理速读版 (`pm-brief.md`)](./02-industry-audio-to-notes/pm-brief.md) ｜ [HTML 阅读页 (`pm-brief.html`)](./02-industry-audio-to-notes/pm-brief.html)
  - 深入备查：[完整研究版 (`full-research.md`)](./02-industry-audio-to-notes/full-research.md) ｜ [HTML 阅读页 (`full-research.html`)](./02-industry-audio-to-notes/full-research.html)
  - 双模审计原件：[GPT Ultra 盲搜与复核报告 (`codex-audit.md`)](./02-industry-audio-to-notes/codex-audit.md)
- **GPT 审核带来的真实综合增量**：补入了“有原版课件时直接按页绑录音无需硬截视频（RemNote）”、“软件操作录屏自动按点击拆步骤配截图（Trupeer / Scribe）”、腾讯会议/Notion 点击纪要回听原话、小宇宙 PLUS 整集总结、得到大脑直出多图分享卡、Gemini Notebook 单页信息图，以及 2026 年医学院真实课程 AI 闪卡实验数据；同时修正了 Granola“本机收音但云端 AWS 转写摘要”的隐私边界与 BibiGPT 免费额度的单视频时长限制。

---

### 示例 3：【架构与方案决策】Agent 协作应该怎么做？互相调用还是底层开放成共享 Tool 互不调用？
- **运行环境与模型**：`Antigravity (macOS)` · `Gemini Carbon` + `gpt-6.2-astra · ultra` 实时联网盲搜与复核综合版
- **实测耗时明细**：**总计约 `35.3 分钟`**
  - `gpt-6.2-astra · ultra` 两步盲搜与复核：`12.5 分钟`（Step 1 无初稿盲搜 `168.8s` / 联网检索 `17` 次 + Step 2 对照复核 `583.4s` / 联网检索 `67` 次，合计检索 `84` 次）
  - `Gemini Carbon` 初稿检索成文与审后回源合流：共 `22.8 分钟`
- **产物入口**：
  - 默认首读：[产品经理速读版 (`pm-brief.md`)](./03-decision-agent-collaboration/pm-brief.md) ｜ [HTML 阅读页 (`pm-brief.html`)](./03-decision-agent-collaboration/pm-brief.html)
  - 深入备查：[完整研究版 (`full-research.md`)](./03-decision-agent-collaboration/full-research.md) ｜ [HTML 阅读页 (`full-research.html`)](./03-decision-agent-collaboration/full-research.html)
  - 双模审计原件：[GPT Ultra 盲搜与复核报告 (`codex-audit.md`)](./03-decision-agent-collaboration/codex-audit.md)
- **GPT 审核带来的真实综合增量**：用大白话直接拍板“默认优先把底层查询与操作开放成共享工具、各 Agent 按权限直接调工具而互不调用”，并补入了“单 Agent 记当前办理步骤按步切换说明与可用工具（无需拆两个助手互调）”、MCP `Tasks` 异步任务扩展、GitHub 官方 MCP 服务，以及公开多配置实验与线上 Token 倍数证据，把何时才单向调子助手、何时转交接待权、何时上跨系统协议收紧为 3 个一问便知的业务问题与 3 个真实案例对比试金石。
