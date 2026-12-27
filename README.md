# idea-landscape：写代码或立项前的产品调研、竞品分析与选型决策 Skill

> 🌐 **Language**: **简体中文 (`README.md`)** | **[English (`README_EN.md`)](./README_EN.md)**

> ### 在你花两周开发一个工具之前，先花 15 分钟看看别人已经做到了什么。
>
> 输入一个产品想法或选型问题，自动调查**成熟大软件自带功能、现成产品、浏览器插件与开源项目**，核实它们的实际限制、隐藏付费墙与维护状态，生成一份帮助你决定“直接用现成还是值得自己开发（Build vs Buy）”的大白话研究报告。
>
> **真实止损案例**：我原本准备花两周开发一个跨飞书、钉钉、企微和 Slack 的群消息汇总助手，用它调研 15 分钟后查清了现有软件自带功能以及企业管理员授权、企微凭证 7 天过期等真实门槛，当场决定暂缓开发。
> 👉 **[查看这份真实调研速读版](./examples/01-idea-im-efficiency/pm-brief.md)** ｜ **[查看完整证据报告](./examples/01-idea-im-efficiency/full-research.md)** ｜ **[浏览全部 3 套实跑样板](./examples/README.md)**

![idea-landscape 报告成品效果预览](assets/report-preview.svg)

---

## 🚀 1 分钟极速安装与上手（Quick Start）

兼容 **Claude Code、OpenAI Codex、Cursor、Antigravity、OpenCode** 等支持标准 `SKILL.md` 的 AI 工具（核心脚本仅用 Python 3.8+ 标准库，**零 `pip` 依赖**）：

```bash
# 方式 1：通过 skills CLI 一键安装
npx skills add a47968207-hash/idea-landscape

# 方式 2：克隆仓库并自动安装到本机已有的 AI 工具目录
git clone https://github.com/a47968207-hash/idea-landscape.git
cd idea-landscape
bash install.sh   # 也可指定客户端：bash install.sh --target claude|codex|cursor|antigravity|opencode|agents
```

**安装后怎么用？** 直接在你的 AI 工具里用日常大白话提问即可（无需凑专业术语）：
> `用 idea-landscape 帮我调研一下：我想做一个【你的产品点子 / 内部工具诉求】，看看市面上现有软件自带功能、成熟产品和开源项目已经做到哪一步了？有什么隐藏限制？值不值得自己开发？`

---

## 💡 产品价值：为什么不直接问普通聊天大模型？

每次运行会同源交付两份清爽易读的文档（并支持一键渲染为顶部互跳、详情折叠的 HTML 页面）：
- **《产品经理速读版》（`*-pm-brief.md` · 3 分钟拍板）**：置顶 30 秒结论卡 + 4 列方案对比短表 + 真实界面截图与直达体验链接 + 避坑提示与 **10 分钟最小验证动作**；
- **《完整研究版》（`*-full-research.md` · 留档备查）**：保留全部候选方案的具体时间线（`YYYY-MM`）、价格与付费墙边界、运行前提与一手原站出处链接。

直接把一个产品点子或选型问题丢给普通大模型聊天或常规搜索，通常会踩中 **6 个典型调研盲区**，这也是 `idea-landscape` 专门解决的核心问题：

1. **顺着提问里的过时词汇猛搜，拿两年前已退潮的做法当主流**
   - 把你的“真实业务目标”和“顺嘴带的旧技术词”拆开检索，所有方案强制标明具体年月（`YYYY-MM`）；若预设做法已被更轻量的主流方案替代，第一屏直接纠偏。
2. **只盯 GitHub 代码库劝你造轮子，漏掉手边大软件早就自带的现成功能**
   - 把飞书、钉钉、Notion、Slack、手机系统及浏览器插件里的现成功能，与独立 SaaS、开源代码放在同一场景下横向比选，能零开发解决的绝不劝你写代码。
3. **被高 Star 停更仓库和二手软文误导，看不见隐藏付费墙**
   - 直连核查仓库归档停更状态与原站定价页，提前标出“核心权限锁在昂贵企业版”“仅限管理员后台开通”等隐性门槛，并附真实产品截图与直达链接。
4. **方案评估爱“和稀泥”，劝团队同时维护三四套复杂接口**
   - 坚持“单一极简主方案优先”，分开算清“能不能直接拿来用”和“设计巧思值不值得借”，并给出一个 **10 分钟最小试跑方案** 帮你低成本验证止损。
5. **单模型容易漏搜，而双模型评审又容易悄悄把方向往“重工程开发”带偏**
   - 支持可选的净室双模交叉复核（第二模型先不看初稿独立盲搜补漏，再结合自动预热的原站快照与 GitHub API 元数据核查事实），同时留存审前初稿快照并在回复中坦诚说明复核前后的改动与潜在工程偏好。
6. **长报告满篇生造黑话与几百字“文字墙”，业务和产品根本读不下去**
   - 强制标准行业术语配直白工作用语、短段落粗体结论领句与 4 列短词表，扫一眼就能拿去讨论拍板。

---

## 📂 真实实战案例：我们用它省掉了哪些弯路？

下面这 5 个项目都是我们在实际工作与工具开发中用 `idea-landscape` 跑过的真实决策（前 3 套完整报告已收录在 [`examples/`](./examples/README.md)，*注：`examples/` 为早期 `v1.1.0` 留档，当前 `v1.6.0` 已新增置顶 30 秒结论卡、真实界面截图提取、自动预热 72 小时原站快照抗防爬与初稿偏差对照*）：

| 当初的想法或选型纠结 | 调研后帮我们看清了什么？（实际收益） | 报告直达 |
| :--- | :--- | :--- |
| **1. 开完会工作群几百条未读，想写个跨平台自动提取 `@我` 和待办的小工具** | **拦住了一次注定卡死的开发冲动**：查清主流办公软件已自带 AI 摘要，且从开源源码与 Issue 中揪出“必须公司管理员后台放行权限”“企微授权 7 天过期”等硬门槛，省下两周白干工期。 | **[速读版](./examples/01-idea-im-efficiency/pm-brief.md)** · [完整版](./examples/01-idea-im-efficiency/full-research.md) |
| **2. 想摸清“把播客、长视频或会议录音转成图文笔记”市面上做到了哪一步** | **拓宽单一技术视野并识破假本地隐私宣传**：挖出“有原版课件直接按页绑录音（RemNote）”、“操作录屏按点击自动拆步骤配图（Trupeer / Scribe）”等路线，并核实出某热门工具“本机收音但上传云端转写”的真实边界。 | **[速读版](./examples/02-industry-audio-to-notes/pm-brief.md)** · [完整版](./examples/02-industry-audio-to-notes/full-research.md) |
| **3. 两个业务 Agent 协作，该互相调用，还是把底层开放成共享 Tool？** | **给出清晰架构标尺**：结合多配置实验与线上 Token 翻倍损耗证据，明确默认优先采用“底层共享只读 Tool、各 Agent 按权限直调而互不调用”，减少传话失真与排障黑盒。 | **[速读版](./examples/03-decision-agent-collaboration/pm-brief.md)** · [完整版](./examples/03-decision-agent-collaboration/full-research.md) |
| **4. 想给本地 Agent 做网页读取，原准备接传统搜索接口 + 爬整页 HTML** | **纠偏过时路线，降低约 8 倍上下文消耗**：查明旧接口关停现状，转向“优先请求原站 Markdown → 本地剥离导航菜单 → 落盘快照离线续读”，直接孵化出内置脚本 `clean_fetch.py`。 | 已沉淀为 `scripts/clean_fetch.py` |
| **5. 嫌长篇 Markdown 调研报告难读，纠结要不要让 AI 每次现写前端网页** | **用轻量确定性模板替代重型折腾**：避开大模型手搓一次性网页易漏限制条件的问题，用零依赖脚本 1:1 渲染双页互跳 HTML。 | 已沉淀为 `scripts/render_html_report.py` |

*(耗时参考：标准单模版约 `13～16 分钟` 出齐双报告；开启双模盲搜复核全流程约 `30～40 分钟`。)*

---

## 🙏 致谢与适用边界：它和 `last30days-skill` 有什么不同？

本项目深受开源热门项目 **[`mvanhorn/last30days-skill`](https://github.com/mvanhorn/last30days-skill)**（MIT 协议）启发，感谢原作者 `@mvanhorn` 将“多角度拆词搜索 + 原始检索证据落盘”结合的优秀设计。

两者的核心分工差异在于：
- **想看“最近 30 天网友对某个热点新闻或新发产品怎么评价”** → `last30days` 是很好的社区舆情听诊器；
- **想在动手开发或采购前搞清“这个问题全世界目前有哪些成熟解法（包括不炒热度的老牌稳定工具和大软件内置功能）、有没有停更或企业版付费墙暗坑、到底该买现成还是自己写”** → 这正是我们针对产品选型重构 `idea-landscape` 的原因。

---

## ⚙️ 模型配置建议与可选搜索加速（进阶必读）

`idea-landscape` 的调研上限高度依赖宿主中**「主模型（Main Model）」听懂业务言外之意与做减法的判断力**：

- **推荐主模型配置**：
  - ✅ **Antigravity / Google 生态**：推荐 **`Gemini Carbon`**（作者日常主力实测配置）；
  - ✅ **Claude 生态（Claude Code / Cursor 等）**：推荐 **`Claude Opus`** 或 **`Claude Fable`**（不建议降档用轻量快模型跑主流程）；
  - ⚠️ **关于 OpenAI 系列模型的定位建议**：实测中 OpenAI 模型直接担任“主笔总导演”时，容易偏向写代码造轮子而漏看现成大软件功能，文风也偏浓缩术语；因此更推荐在开启双模复核时，将 OpenAI 高推理模型（如通过 `@openai/codex-sdk` 自动调用本机最新 `GPT-6.3-Astra` / `GPT-6.2-Astra`）放在**第二阶段担任“独立挑刺审阅官”**，专门核查硬事实与付费墙，最后仍由高意图主模型把关成文。
- **强烈推荐的免费检索搭档（[`anysearch-ai/anysearch-skill`](https://github.com/anysearch-ai/anysearch-skill)）**：
  - 不装也能靠宿主自带搜索直接运行；装入同级 `skills/` 目录后会自动零配置联动，解锁多词并发秒回原链，以及直搜**微信公众号、知乎、Reddit 评论串与 X 动态**（支持免 Key 匿名调用）：
    ```bash
    npx skills add anysearch-ai/anysearch-skill
    python3 scripts/doctor.py   # 一键体检本机环境与可选增强项就绪状态
    ```

---

## 🏗️ 技术架构与目录结构（给开发者）

整体采用**「主模型管意图与价值判断，零依赖 Python 标准库脚本负责去噪抓取与渲染，可选异构模型在隔离净室做独立复核」**的四层设计：

```mermaid
flowchart LR
    A["🗣️ 口述想法"] --> B["🧠 编排大脑 (SKILL.md)<br/>拆真诉求 / 锁场景 / 防带偏合流"]
    B <--> C["🛠️ 纯标准库采集去噪层 (Python)<br/>gh_scout · clean_fetch · fetch_demo_assets<br/>(+ 可选 anysearch 并发加速)"]
    B <--> D["🛡️ 净室独立复核层 (可选 · Node SDK)<br/>verify_survey_sdk.mjs (Codex 单模)<br/>无初稿盲搜 + 自动快照/GitHub核验 + 留存初稿快照"]
    B --> E["📑 同源双报告 & 零改写渲染层<br/>速读版.md + 完整版.md → render_html_report.py"]
```

| 架构分层 | 核心文件 | 技术栈与依赖 | 解决的工程问题 |
| :--- | :--- | :--- | :--- |
| **1. 编排与防偏层** | `SKILL.md`、`references/*.md` | 标准 Markdown | 剥离过时旧词、锁定业务场景、防审阅带偏合流、约束大白话版式 |
| **2. 采集与去噪层** | `clean_fetch.py`、`gh_scout.py`、`fetch_demo_assets.py` | Python 3.8+ 纯标准库（可选 `gh` / `anysearch`） | 剥离网页海量导航菜单并提取 SSR 内嵌 JSON、72 小时快照离线续读、核查仓库归档停更状态、提取带溯源元数据的真实截图/GIF |
| **3. 净室双模复核层** *(可选)* | `verify_survey_sdk.mjs` | Node.js + `@openai/codex-sdk` | 隔离 `CODEX_HOME` 阻断子代理裂变并前置校验配额，自动预热防爬快照与 `gh api` 仓库核验，留存审前初稿快照 |
| **4. 确定性渲染层** | `render_html_report.py`、`doctor.py` | Python 纯标准库（可选 `pandoc`） | 零大模型改写，1:1 生成双页互跳、吸顶斑马纹表与折叠证据抽屉的 HTML；环境一键体检 |

```text
idea-landscape/
├── SKILL.md                        # 核心 Skill 工作流指令（跨宿主通用）
├── README.md / README_EN.md        # 中英文产品说明与上手指南
├── install.sh                      # 跨客户端一键安装脚本
├── assets/report-preview.svg       # 速读版报告成品视觉预览图
├── scripts/                        # 零 pip 依赖标准库脚本集 + 可选 Codex 净室复核脚本
├── references/                     # 《产品经理速读版》与《完整研究版》标准模板
└── examples/                       # 3 套真实端到端双报告 + HTML 样板库
```

## License

MIT License. See [LICENSE](./LICENSE).
