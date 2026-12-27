---
name: idea-landscape
version: "1.6.0"
license: MIT
homepage: https://github.com/a47968207-hash/idea-landscape
repository: https://github.com/a47968207-hash/idea-landscape
description: >-
  当冒出新点子（idea）、想摸清某个行业/细分方向目前大家怎么做（行业研究），或在纠结方案取舍与是否自研（选型与架构决策）时使用。
  跨渠道查找现成产品、成熟大软件自带功能、插件、脚本与开源项目，支持 Claude Code、Codex、Cursor、Antigravity、OpenCode
  等任意支持 SKILL.md 的宿主环境（基准实测：单模约 13～16 分钟；双模开启 Codex/GPT 独立盲搜复核与合流全流程约 35～45 分钟），
  全程用大白话输出《产品经理速读版》与《完整研究版》双报告（支持一键转同源互跳 HTML）。
---

# Idea Landscape & Prior-Art Survey (`idea-landscape`)

> **Path Convention (`<SKILL_DIR>`)**: Throughout this file, `<SKILL_DIR>` is a documentation placeholder for the directory containing this loaded `SKILL.md` file (e.g., `${CLAUDE_SKILL_DIR}` in Claude Code or the resolved path of this file). Before executing any command below, substitute `<SKILL_DIR>` with that actual directory path; output report paths (`<slug>-*.md`) remain relative to the user's current working directory.

## 适用宿主、模型分工与大白话用法示例（含双模综合样板与实测耗时）

### 1. 跨宿主兼容说明、模型分工与基准实测耗时
- **通用宿主支持**：本 Skill 不绑定特定客户端，可在 **Claude Code、OpenAI Codex、Cursor、Antigravity、OpenCode** 等任意兼容 `SKILL.md` 的 Agent 环境中运行（调用宿主自带的网页搜索工具如 `WebSearch` / `search_web` / `web_search` 及终端命令工具；Python 脚本仅依赖标准库）。
- **标准单模版（日常快速摸底 · 无需额外配置）**：直接由使用者当前宿主的主模型独立完成拆题、跨渠道检索、文档/仓库核实、价值判断与双版本大白话成文，**基准实测耗时约 `13～16 分钟`**。
- **双模精校版（重要决策按需开启 · 需本机已安装登录 `@openai/codex-sdk`）**：在主模型初稿基础上，调用 `<SKILL_DIR>/scripts/verify_survey_sdk.mjs` 启动两个依次运行的独立单会话执行「无初稿盲搜 + 硬事实与价值判断交叉复核」（优先读取本机 `~/.codex/models_cache.json` 中版本最高的活跃 `gpt-*-astra` 如 `gpt-6.3-astra` 及已知最高纯单模推理档位 `max`，通过净室配置固定同一 CLI 路径、设置 `[agents].enabled = false` 与 `features.multi_agent_v2 = false` 关闭子代理派单，并在启动前经 `--strict-config` 校验生效，防止 `ultra` 派单模式将单模推理降为 `xhigh` 并额外派生多个顶配子会话消耗额度；脚本同时自动随卷注入 72 小时本机 `clean_fetch.py` 快照、自动预热缺失公开引用页、批量拉取 `gh api` 仓库元数据并校验本地截图溯源），再由主模型回源核实合流，**全流程总耗时约 `35～45 分钟`**（其中 `2026-11` 在无本地快照缓存时实测 `gpt-6.2-astra · max` 两步耗时 `27.3 分钟`，有本机快照命中与合并查询时更快）。
- **基准测试环境注记**：下方内置的 3 组完整示例均在 `macOS Antigravity`（主笔模型 `Gemini Carbon` + 独立复核 `gpt-6.2-astra · ultra` 实时联网）下实跑生成。

### 2. 日常怎么问？（大白话提问示范、实测耗时与 GPT 审核综合样板）
平时完全不需要凑专业术语或写英文关键词，直接像和同事聊天一样口述即可（以下 3 组内置示例均为**开启 `gpt-6.2-astra · ultra` 审核并经一手回源核实合流后的综合终版**）：

| 使用场景 | 大白话提问示范（直接照着说即可） | 运行环境与模型（综合终版） | 实测耗时明细 | 实跑双版本与审计归档 |
| :--- | :--- | :--- | :--- | :--- |
| **① 新点子摸底（IM 提效 Idea）** | *“我有个想法：平时工作群太多，开个会回来几百条未读消息，想做个能自动把群里重要消息、@我的事和待办拎出来汇总提醒的小工具，帮我看看现在大家做到哪一步了？”* | `Antigravity` · `Gemini Carbon` + `gpt-6.2-astra · ultra` 审核合流 | **总计约 `37.3 分钟`**（初稿 `15.8m` + GPT 两步 `14.0m`［检索 124 次］+ 回源合流 `7.5m`） | [01-idea-im-efficiency](./examples/01-idea-im-efficiency/) |
| **② 行业做法研究** | *“我想研究一下‘把播客、长视频或会议录音变成图文笔记和知识卡片’这个方向，目前市面上主流产品都在怎么做、做到什么程度、普遍卡在哪？”* | `Antigravity` · `Gemini Carbon` + `gpt-6.2-astra · ultra` 审核合流 | **总计约 `36.5 分钟`**（初稿 `12.9m` + GPT 两步 `14.7m`［检索 172 次］+ 回源合流 `8.9m`） | [02-industry-audio-to-notes](./examples/02-industry-audio-to-notes/) |
| **③ 架构与方案决策** | *“Agent 协作应该怎么做？可以 Agent 之间互相调用么？还是说将底层开放成 Tool，两个 Agent 不互相调用？哪个决定更合适？”* | `Antigravity` · `Gemini Carbon` + `gpt-6.2-astra · ultra` 审核合流 | **总计约 `35.3 分钟`**（GPT 两步 `12.5m`［检索 84 次］+ 主模型初稿与回源合流 `22.8m`） | [03-decision-agent-collaboration](./examples/03-decision-agent-collaboration/) |
| **④ 找现成平替或拼工具** | *“我想找个能帮我做 X 的工具，某某软件太贵/不好用了，帮我看看有没有免费顺手的替代品，或者拿两个现成小工具拼起来解决的办法？”* | 按需在 Step 0 选择单模（`~15m`）或双模（`~36m`） | 见 [examples/README.md](./examples/README.md) | 见 [examples/README.md](./examples/README.md) |

---

## North-Star Goal & Paired Deliverable Contract

Whenever the user shares an inspiration or requirement, conduct one thorough, evidence-backed exploration and **always produce TWO paired Markdown reports** serving two distinct reading purposes:

| 维度 | 1. 产品经理速读版（`*-pm-brief.md` · 默认先读） | 2. 完整研究版（`*-full-research.md` · 深入备查） |
| :--- | :--- | :--- |
| **核心目的** | 快速看懂这个方向的探索现状、做还是直接用的价值判断与启发 | 查阅具体方案、价值判断依据、费用与使用条件 |
| **内容重点** | 主要做法、已有进展、关键局限、对我们的价值判断与借鉴启发 | 项目详情、功能边界、费用、使用前提、价值判断、一手证据与检索范围 |
| **项目展示** | 不列臃肿项目大表，允许用 **1～2 张 3～4 列短词速览表（每格 ≤20 字）** 横向比较关键差异，且第 2 节代表产品**必配可点击真实外链 + 精选官方操作演示截图/动图** | `3.1` 用紧凑 5 列对比表（单格 ≤45 字 + 状态胶囊），第四章完整保留全部候选档案（HTML 自动折叠为详情抽屉） |
| **表达与版式** | **置顶 `[!IMPORTANT]` 30 秒结论卡 + 每段 ≤3～4 行配粗体结论领句 + 2～4 个彩色提示框**（纯大白话，`.md` 禁手写裸 `<details>`） | **同样全程大白话 + 置顶 30 秒结论卡 + 短段粗体领句 + 醒目避坑/试金石提示框**（严禁生造黑话与两三百字不分段长句墙） |
| **阅读关系** | **默认先向用户展示/打开**，附轻量证据跳转入口 | 有兴趣查具体工具或复核证据时继续深入 |

> **Plain-Language & Standard-Terminology Iron Rule (专业术语准确规范 + 表达通俗直白铁律)**：
> **简述版与详细版的区别只在于「信息详略（列不列全部项目、价格与配置条件）」，两份报告都必须兼顾标准专业术语与一眼能看懂的直白现代汉语**：
> - ✅ **概念定名使用行业公认标准术语（严禁拖括号翻译，严禁生造黑话）**：涉及技术机制、架构与指标时直接采用行业公认的标准中文或英文专业术语（如 `全文索引`、`混合检索`、`重排序`、`权限访问控制`、`说话人分离`、`Hybrid Search`、`Rerank`、`BM25`、`RBAC`、`MCP`、`CLI`、`Token`、`PoC`、`ROI`），**直接裸用，严禁在术语后拖括号做中英互译或词典式名词解释**。
> - ❌ **严禁生造复合概念词与泛化职场黑话**：禁止写 `跨源扇出检索`、`基于种子对象的关系图谱外扩`、`硬性条件过筛建表`、`冲突与盲区映射`、`四态证据账本`、`浅克隆行级核对`、`商业神经搜索工作台`、`异构模型无锚定盲搜` 等自造词，严禁使用连续破折号与泛化职场黑话。
> - ✅ **句式用通俗直白的“动作 + 结果”讲清运行逻辑与业务收益**：例如写成 `输入一句日常想法，同时去多个网站找相似项目`、`先找一个接近的产品，再顺着它找同类替代品`、`把已核实事实和推断分开标清楚`、`按语义检索网页的工具`。详细版需要写运行条件时，也必须把技术前提转化为使用者的实际成本（例如写 *“这是一个 CLI 工具，不能打开网页直接用，需要电脑安装 Node.js 环境并自备大模型 API 额度”*）。

> **Anti-Drift Guardrail**: Do NOT introduce enterprise PRD templates, internal business-case/KPI interrogations, or acceptance-criteria (`AC`) governance workflows. Extract the core task lightly and start scouting immediately.

---

## Step-by-Step Workflow

### Step 0: Pre-Run Codex Confirmation Gate (开跑前确认是否启用 GPT/Codex 审阅)

Before launching multi-channel searches—**unless the user has already explicitly stated in their prompt whether to use GPT/Codex verification for this run**—pause immediately and ask the user to confirm which mode to run (prefer the host's interactive question tool such as `ask_question` / `AskUserQuestion` when available, listing the `(Recommended)` option first, or output a concise two-option plain-text prompt):

- **`(Recommended) 开启 GPT/Codex 审阅（双模精校版，默认自动匹配最高可用推理档位）`**：独立补查漏检做法，并重点复核「现成方案够不够用、自己再做一步对我们有什么真实价值」（需本机已安装并登录 `@openai/codex-sdk`，会增加独立检索与深度复核时间）。
- **`本次不开启（标准单模版，更快）`**：仅由当前宿主主模型完成跨形态检索、一手文档核验与价值判断，直接产出《产品经理速读版》与《完整研究版》。

> **Hard Gate**: NEVER invoke `verify_survey_sdk.mjs` silently without the user's explicit confirmation for the current run. Wait for the user's choice before proceeding to Step 1.

### Step 1: Core-Goal Unbundling, Paradigm Freshness Awareness & Scene Boundary Lock (敏锐抓住真实核心诉求，不被过时概念词框死)

1. **Unbundle True Core Goal from User-Named Method Hypothesis (剥离「核心诉求」与「预设做法词」，严防顺着过时概念找老古董)**：
   - First check the current calendar date (`YYYY-MM`, e.g. via system clock or `date +%Y-%m`) as your hard freshness baseline.
   - Extract **① 用户真正想解决的核心诉求（底层业务目的 Task + Input + Desired Outcome + Key Constraints）** separately from **② 用户提问里顺带点名的具体做法/协作模式/技术词（Method Hypothesis）**。
   - **Critical Anti-Obsolescence Mindset**: Users often ask using a buzzword or workflow pattern from 1–2 years ago (e.g., asking in `2026-11` how to do a `2024` multi-agent chatroom pattern or a `2025-08` feature that has already been superseded). **NEVER blindly restrict your search to the literal outdated method the user named!** Treat the named method as a *hypothesis to verify against today's reality*, while anchoring your primary search on **what solves the user's true core goal best right now (`YYYY-MM`)**.
   - Distinguish **用户明确要求的核心能力** from **为拓宽思路补充的外延能力** (never judge a tool "insufficient" merely because it lacks extras the user didn't request).
2. **Lock the Core Usage Arena Without Guessing User Intent (严防跨场域跑题冲淡主线，同时严禁擅自替用户猜场景)**：
   - **放开「载体形态」**（独立 SaaS / 开源仓库 / 大软件内置功能 / 插件 / 接口协议 / 脚本工作流）；**按「目标使用者 + 所处理的资料性质 + 核心任务约束」判断场域相关性**（不要一刀切拉黑品牌，而是过滤任务与资料错位的用法）。
   - **区分“语境已明确”与“孤立模糊短句”**：
     - 若用户原话或前文对话已明确场景（如前文已在讨论企业办公，问“IM + AI 搜索”），直接写明 `依据前文/原话：聚焦企业协同办公与带权限管控的知识检索`，主动排除个人相册搜生活照、亲友聊旅游攻略等娱乐方向；
     - 若用户仅给出一句孤立模糊短句（既可能指企业协同办公、也可能指个人社交聊天，且主要候选完全不同），可在 Step 0 确认时顺带问一句*“主要看企业协同办公场景、个人日常聊天场景，还是两者都看？”*；无法交互时标明“暂定范围”，先检索两者共有的核心任务机制并保留分叉说明，绝不把模型猜测写成用户硬约束。
   - 若用户在对话中已拍板明确的工程红线（如“两个 Agent 不互调，保持单一极简方案”），一并记入 `场景边界与用户已定红线`。
3. Search across three form-factor boundaries **within the locked core arena**:
   - **同形态产品/项目**（开源仓库、独立 SaaS、CLI）；
   - **异形态同类解法**（成熟软件内置功能/更新日志、插件市场扩展、Bot、自动化脚本或工作流、实验或技术文章）；
   - **同场域或强同构问题中可迁移的子步骤做法**（把任务拆解为上下游动作分别检索）。

### Step 2: Pragmatic Multi-Channel Recall & 4-Way Snowballing

**Match Primary Channels to the User's Domain (先按问题属性选主阵地，切忌一律先冲 GitHub)**:
- **日常消费、办公协作、家校/社群、电商运营或垂直业务需求**：优先走下方的 **Channel A（现成软件自带功能、应用商店/小程序、行业工具官网与帮助中心）**，再按需用代码库找自动化脚本或插件；
- **软件工具、AI 应用、插件扩展、自动化工作流或技术原型需求**：同时启用 **Channel A + Channel B（`gh_scout.py`）+ Channel C（社区讨论）**。

#### Channel A: Built-In Features, Real Workplaces, Clean Page Reading & 4-Way Snowball
1. **Built-In Features, App Ecosystems & Plugin Marketplaces**: Use the host's web search tool (`search_web` / `WebSearch` / `web_search`) to check the platforms target users actually live in (official feature pages, help centers, changelogs, mini-programs/app stores, plugin marketplaces, and integration directories).
2. **Optional `anysearch` Parallel SERP Accelerator (`v3.1.1+`)**: If an `anysearch` skill is installed locally (check `<SKILL_DIR>/../anysearch/scripts/anysearch_cli.js`, `~/.gemini/config/plugins/web-search-context/skills/anysearch`, `~/.agents/skills/anysearch`, `~/.claude/skills/anysearch`, `~/.codebuddy/skills/anysearch`, or `~/.gemini/config/skills/anysearch`; run via `env -u ANYSEARCH_API_BASE_URL node .../anysearch_cli.js` or `python3 .../anysearch_cli.py`), combine it with host web search:
   - Run `batch_search --query "<q1>" --query "<q2>" --query "<q3>" --max_results 6` (up to 5 queries in parallel) to get clean, non-redirected primary URLs in ~1–2s; use `--tag code.doc --params "library=<pkg>"` or `--tag code.snippet` when checking SDK docs/usages. *(If `anysearch` is not installed, rely directly on the host's built-in web search with zero errors.)*
3. **Unified Clean Page Reading, Keyword Excerpts & Offline Continuation (`clean_fetch.py`, Built-In Zero-Dependency)**: Whenever you need to open specific public official docs, pricing pages, or blog posts to verify parameters, limits, or prices—instead of dumping whole noisy pages into context or losing content to 50K-char sidebar menus—run:
   ```bash
   python3 "<SKILL_DIR>/scripts/clean_fetch.py" "<url1>" ["<url2>" ...] \
     --query "价格|$5|计费|限制|pricing|credit|free|limit" --max-chars 4500
   ```
   - **How it works**: Automatically tries publisher-native Markdown (`Accept: text/markdown` + `.md` doc sibling URLs) → local stdlib HTML main-content pruning (preserving JSON & code, blocking private/internal targets and `401/403/429` leaks). External `r.jina.ai` rendering is off by default; add `--allow-jina` only for confirmed public, token-free dynamic pages whose direct fetch returned an empty shell.
   - **Seamless offline continuation**: When a matched table or exception clause continues past the returned slice, run `python3 "<SKILL_DIR>/scripts/clean_fetch.py" --read-id <id> --start-index <N> --max-chars 4500` (or `--outline` to view section offsets), reading the exact 72-hour local snapshot in ~0ms without re-fetching over the network.
   - **Strict read-state honesty**: Respect the returned status badge (`✅ 已读到干净正文` / `✅ 已读取结构化 JSON` / `📑 已读到站点目录索引` / `⚠️ 仅抓到目录菜单，未取得正文` / `⚠️ 未解析的临时跳转链接` / `🔒 访问受阻` / `❌ 链接失效`). Never fabricate conclusions from a `nav_menu_only` or `unresolved_redirect` result; fall back to targeted host search or report the unverified boundary honestly.
4. **4-Way Snowball & Dual-Track Freshness Check (双轨检视：既验点名做法生死，更找当下最优新解)**:
   - Around strong seeds `X`, expand into: **① 同路线替代** (`X alternatives`)、**② 不同路线解法**、**③ `X` 的不足与绕过方式**、**④ 上下游组件拼装**。
   - **Dual-Track Anti-Obsolescence Search**: Whenever the user's prompt names a specific mechanism/collaboration style `M`:
     1. **Track 1 (Check if `M` is already outdated)**: Search `<M> limitations / deprecated / superseded / why we moved away <current_year>` and check recent commit/changelog activity—never mistake high historical stars accumulated 2 years ago for current best practice!
     2. **Track 2 (Search by pure Core Goal in `<current_year>`)**: Drop `M`'s terminology and search directly for how leading products and practitioners solve the **underlying core goal** in `<current_year>` (so if the industry has moved to a cleaner paradigm, you catch it immediately).

#### Channel B: GitHub Multi-Channel Recall (`gh_scout.py`, when open-source/scripts/plugins are relevant)
If `gh` CLI is installed and authenticated (`gh auth status`), run:
```bash
python3 "<SKILL_DIR>/scripts/gh_scout.py" search \
  "<task_angle_1>" "<mechanism_angle_2>" "<adjacent_angle_3>" --per-query 10 --audit-top 12
```
*(If `gh` CLI is not installed or not logged in on the user's machine, fall back to web search on `site:github.com` and note the channel status transparently in Section 4.)*
- **Check Both Audited & Unaudited Pools**: Scan `其余已召回候选` descriptions so low-star repos with distinct approaches are never missed; run `python3 "<SKILL_DIR>/scripts/gh_scout.py" audit <repo>` on promising ones.
- **README Full-Text, Upstream Giants & Moved/404 Repos**: Include carrier terms (e.g., `"SKILL.md"` or plugin keywords when relevant) in web search, and follow `"built on X / wraps Y"` links one layer deeper. If an influential repo URL returns `404`, check package registries (`npm`/`PyPI`) or official site/org search once before calling it non-existent (distinguish *dead repo link* from *fabricated project*).
- **Never Confuse Search Failure with Absence**: Record failed or rate-limited queries explicitly.
- **Optional Dev-Tool Registries (`r14dd/patent`)**: For developer CLIs, SDKs, or IDE plugins when `command -v patent` succeeds locally, run `patent "<concise_english_keywords>" --fast --json` (check Python packages via web search since its PyPI source is bot-walled).

#### Channel C: Extended Community Discussion (`anysearch social_media` / `last30days`, Optional)
- **WeChat Official Accounts / Zhihu / Reddit Full Threads / X (`anysearch v3.1.1+`, when installed)**: Run `search` or `batch_search` with `--tag social_media.social_media` (e.g., `--params "type=x_top,keyword=<词>"`, `type=x_latest`, `type=reddit_post`, `type=zhihu`, or `type=wechatmp`; omit `region` unless `type=weibo_hot`) to pull live X posts with engagement metrics, Chinese industry articles, and full Reddit practitioner threads + comments in one step.
- **HN / GitHub Issues (`last30days`, when installed)**: If `<SKILL_DIR>/../last30days/scripts/last30days.py` exists locally, you may run:
```bash
LAST30DAYS_LIBRARY_CONTEXT=off python3 "<SKILL_DIR>/../last30days/scripts/last30days.py" \
  "<specific_2_to_3_word_english_term>" \
  --days 365 --quick --search hackernews,github --emit compact --no-browser-cookies
```
*(If neither optional skill is installed, search Hacker News / Reddit / 知乎 / GitHub Discussions directly via the host's web search tool.)*

> **Stopping Rule**：当已经能解释主要做法之间的差异与互补关系、重要做法（特别是用户日常已装软件里的现成能力）有代表性先例，且继续扩搜主要得到重复项目时，立即停止搜索进入成文。

### Step 3: Two-Axis Evaluation (`使用价值` × `参考价值`) & Evidence Discipline

1. **Metadata, Content & Authentic Demo Visuals Verification**:
   - Run `gh_scout.py audit <repo1> <repo2> ...` for observable repo metadata (`archived`, days since push, license, release).
   - Never infer maturity from stars or commit recency. Read actual `README` (`gh repo view <slug>`), and use `clean_fetch.py "<url>" --query "..."` (plus `--read-id <id> --start-index <N>` continuation when checking adjacent exception clauses) on official docs, pricing pages, or release notes to verify features and runnability without bloating context.
   - **Harvest Direct Touchpoints & Real Product Demo Screenshots (`fetch_demo_assets.py`)**: For the 2–4 representative products/projects that best illustrate what has already been achieved (`2. 已经做到哪一步？`), run:
     ```bash
     python3 "<SKILL_DIR>/scripts/fetch_demo_assets.py" inspect "<product_or_feature_url>" "<owner/repo>"
     python3 "<SKILL_DIR>/scripts/fetch_demo_assets.py" download "<verified_screenshot_or_gif_url>" \
       --out "./assets/<product-slug>-demo" --referer "<product_page_url>"
     ```
     - Pick **authentic UI screenshots or workflow GIFs** showing real user interaction/output (stored locally in `./assets/` next to the reports so Markdown and HTML never suffer hotlink breakage), alongside **direct clickable URLs** to the live Playground, official feature demo page, or product homepage.
     - **Zero-Fabrication Iron Rule**: NEVER generate fake product UI images with AI image tools, and NEVER pad reports with brand logos, star-history charts, or shields.io badges. If a representative tool is a headless CLI/API or has no public UI screenshots, include its direct clickable Playground / demo video / docs URL without forcing an image.
   - **Authenticated / Login-Gated Source Excerpt Handoff (`<slug>-local-verified-notes.md`)**: When you verify key claims from login-walled pages, authenticated browser sessions, or internal MCP tools that unmanned cloud crawlers cannot access directly, save the verbatim key excerpts, source URL/title, and verification date (`YYYY-MM-DD`) into `<slug>-local-verified-notes.md` so you can pass `--evidence <slug>-local-verified-notes.md` to `verify_survey_sdk.mjs` in Step 4 instead of leaving Codex blocked behind login walls.
2. **Two-Axis Assessment**:
   - **使用价值**：核查对用户**核心需求**的覆盖度、依赖可得性、配置复杂度与费用边界 → `🎯 可直接试用` / `🔧 配置或组合后可用` / `🛠️ 需要改造` / `💡 主要用于参考`。
   - **参考价值**：设计、交互、拆解方式或实验结论有何启发（绝不因停止维护删掉高参考价值先例）。
3. **Conditional Value Judgment & Single-Path Simplicity Priority (对当前需求的价值判断，坚守单一极简方案优先)**:
   - Compare concrete choices for the user's core task: **维持现有做法** vs. **直接用或轻量组合现成工具** vs. **自己再多做一步增量（开发/改造/补衔接脚本）**.
   - **Single-Simple-Path Default (拒绝多套接口并存和稀泥)**：外部平台同时提供 3～4 种接口（如原文检索、生成式回答、有状态对话等）不代表业务团队应该在内部同时并存维护多套前后端实现路径；只要 **1 套最简主方案**能跑通核心诉求，优先推荐单一极简方案，绝不搞复杂拼盘。
   - Finding a good-enough existing tool or lightweight combo that saves building effort IS a high-value outcome: NEVER treat "missing an unrequested nice-to-have" or "not found in this search" as an automatic market gap or reason to build from scratch, and NEVER ask the user to supply internal KPIs or user interviews upfront.
   - Always specify: **(a)** what existing/combined options already solve, **(b)** which specific core outcome building one extra step improves + what configuration/maintenance burden it adds, and **(c)** what **single minimal trial (最小试金石)** + 1–2 user conditions decide whether to stop at off-the-shelf.
4. **Strict Time-Stamping, Anti-Obsolescence Verdict & Evidence Boundaries (强制标明具体年月，绝不把过时内容当趋势)**:
   - **Mandatory Explicit Dates (`YYYY-MM`) on Every Example & Feature**: Every product feature, release, benchmark, architectural precedent, and demo screenshot in BOTH reports MUST carry an explicit `YYYY-MM` date (e.g., `2026-02 上线，2026-11 核验现行可用`、`仓库最近更新于 2026-11`；若官方未标首次发布月，如实注明 `2026-11 核对现行官方文档有效，未公开首次上线月`). Vague timeless words ("近期推出"、"最新功能") are strictly forbidden.
   - **Never Present Outdated Features/Paradigms as Current Trends**: In fast-moving fields, a feature from `2025-08` may already be obsolete or replaced by `2026-11`. Filter out superseded examples from active recommendations and from `2. 已经做到哪一步？` showcases!
   - **Speak Up Bluntly When the User's Named Approach Is Outdated**: If evidence shows the collaboration pattern or technical route the user asked about is an outdated wave that practitioners have moved away from, **state that conclusion upfront in Section 1 and in Value Judgment** (*“你提到的 X 做法主要是 YYYY 年的方向，到今天 YYYY-MM 因某某原因大家已不再这么做；针对你的核心诉求，目前更好的主流方案是 Y”*), rather than dutifully compiling a list of obsolete tools.
   - 按可观测成果白描进展；严格区分 **`已证实不支持`** 与 **`本次未找到支持证据`**；区分 `[本机实测]` 与 `[官方文档/源码核对]`；区分多源共性痛点与单用户个例；作者未说明停更原因时不臆测死因。

### Step 4: Produce Paired Reports (`完整研究版` + `产品经理速读版`) & Optional HTML Pair

0. **Pre-Write & Pre-Audit Origin Check (成文与送审前回查最初提问原话，严防中途跑偏)**:
   - 在落笔初稿或送交 Codex 复核前，先回读用户本轮任务**最初的第一句提问原话与中途明确拍板的红线**，自检三点：① 检索过程中有没有被某个热门支线工具带偏、偏离了用户最初最痛的核心诉求？② 早先与用户确认的极简边界或排除项有没有悄悄走样？③ 未拿到一手出处的猜测有没有误写成既定事实？
1. **Write the `完整研究版` (`<slug>-full-research.md` — 详细、说人话且清爽易扫读)**:
   Read `[report-template.md](./references/report-template.md)` and write the 4-layer master report (`置顶 [!IMPORTANT] 30秒核心结论 → 探索现状综述 → 主要做法与代表成果 → 与你的需求有什么关系 [含 3.1 紧凑对比表 + 对当前需求的价值判断 + 3.2 借鉴卡片] → 完整项目与证据详情`).
   - **Plain Language & High-Scannability Check on Full Report**: Every route title, Mermaid node, mechanism explanation, borrowing card, and candidate note MUST be written in plain everyday Chinese without coined jargon; **cap every paragraph at `≤3–4` lines (`~110` chars) with conclusion-first bold lead-ins** (never cramming 3–5 products into a 250-char semicolon paragraph); **cap `3.1` table cells at `≤45` chars** using status pills (`` `🎯 可直接试用` ``) and moving long caveats to Section 4; use `2–4` native `[!IMPORTANT]` / `[!WARNING]` / `[!TIP]` callouts across the doc; and **NEVER write raw `<details>` HTML tags inside `.md`** (keep standard `### 4.x` headings for Obsidian compatibility; `render_html_report.py` wraps drawers automatically).
   - The primary model MUST always write the initial `#### 对当前需求的价值判断` in this draft so both reports remain complete even if GPT/Codex is disabled or interrupted.
   - **If the user chose NOT to enable GPT/Codex in Step 0**: stamp the Value Judgment provenance as `[复核状态：主模型评估（本次未开启 GPT 复核）]`.
   - **If (and ONLY if) the user confirmed enabling GPT/Codex in Step 0 (or explicitly requested it)**: run `verify_survey_sdk.mjs` as a **Fact Auditor & Same-Scene Blind-Spot Scout** (**splitting user-stated hard redlines (`--constraints`) from the primary model's tentative arena hypothesis (`--scene-hypothesis`)** so Step 1 blind scout is never trapped in a narrow framing if the primary model drew the circle too tight, plus `--evidence` pointing to `gh_scout.py`'s JSON output and/or `<slug>-local-verified-notes.md` if generated; `verify_survey_sdk.mjs` runs Step 1 inside a **zero-session-history clean-room `CODEX_HOME` (`sessions=isolated`)**, checks `5h / weekly` account quota readiness before each step, **automatically harvests 72h local `clean_fetch.py` snapshots, auto-prewarms missing cited public URLs, auto-queries `gh api` metadata & cited file excerpts for cited GitHub repos, and verifies local `./assets/*` screenshot provenance**, while enforcing `[agents].enabled = false`, `shell_tool = false`, dynamic `features list` filtering, and `--strict-config` auto-healing across Codex CLI upgrades, delivering true `gpt-*-astra · max` single-model reasoning depth without 6–8x subagent swarm quota drain):
     ```bash
     node "<SKILL_DIR>/scripts/verify_survey_sdk.mjs" \
       --idea "<用户的原始灵感与需求原话>" \
       --constraints "【用户原话硬约束】<用户原话明确拍板的场景与极简/架构红线；无明示硬约束则写无>" \
       --scene-hypothesis "<Step 1 主模型暂定的核心业务场域与排除圈（允许盲搜在发现更优主流解法时突破纠偏）>" \
       --survey <slug>-full-research.md \
       [--evidence <slug>-gh-scout.json] \
       [--evidence <slug>-local-verified-notes.md] \
       --output <slug>-codex-audit.md \
       --mode two-step \
       --web-search live
     ```
     *(By default, `verify_survey_sdk.mjs` automatically selects the highest-version active `gpt-*-astra` model + `max` [true highest single-agent reasoning depth; do NOT pass `--reasoning-effort ultra` or `--enable-subagents` unless the user explicitly asks for multi-agent swarm fan-out], executing Step 1 scene-locked unanchored blind scout + Step 2 cross-audit & `value_review` in one script run, guarded per step by a **3-tier streamed watchdog**: `90s` startup handshake + `20m` sliding inactivity window reset on every streamed search/item event + `90m` max safety cap. NEVER manually `kill` the background task merely because >15 minutes have elapsed.)*
     - **Anti-Derailment Synthesis Firewall (主模型审后合流四道防火墙，严禁讨好审阅官照单全收)**：拿到 `<slug>-codex-audit.md/.json` 后，主模型必须逐条过以下四道筛子，最大化发挥 Codex 抠事实的优势、彻底截断其带偏倾向：
       1. **硬事实与时效排雷必改（用足正向长板）**：凡 Codex 凭权威一手文档/源码实锤抓出的**事实与时效硬伤**（如参数/上下文继承行为写反、核心功能如权限继承实际锁在企业付费版、已归档停更仓库、把过时/已被淘汰的老功能当成当前趋势示例、缺失明确 `YYYY-MM` 时间标注、被用户原话里的旧做法词框死而漏掉当前更优新方向、混入无官方依据的网传报价），主模型二次回源核实后**无条件认账修正**。
       2. **同心圆主线剪枝（严防带偏 ③：字面穷举冲淡重点）**：严格执行唯一去向裁决 `placement_decision`。程序已自动过滤 `偏离核心场域->丢弃不合入` 条目，主模型严禁从原始盲搜 JSON 里把已丢弃的场域错位案例（如企业办公 IM 搜索下的个人相册搜照片、聊旅游攻略）捡回正文！跨场域但某项具体任务动作（如点击摘要跳回权限允许的原文）确有迁移价值的，整篇最多保留 **1 张** 3.2 借鉴小卡片，严禁进入第 1、2 章主线与 3.1 重点推荐。
       3. **极简架构守门否决权（严防带偏 ①：区分用户红线与初稿自选，拒绝多套方案和稀泥）**：对**用户已明确拍板的工程红线**予以保留（仅修硬坑）；对**初稿自行选定的方案**，若 Codex 指出了另一个**同样只需维护一套、但实施更省事的单一替代方案**，回源核实后积极采纳；但凡是因外部平台有 3～4 种接口就建议团队按提问子场景**同时并存维护多套实现路径**的意见，只要 1 套极简主方案能走通核心诉求，主模型**果断行使否决权维持单一方案减法结论**（其他外部接法最多在第四部分留一句备查）。
       4. **区分访问受阻与链接失效（严防带偏 ②：破除“路灯效应”同时不留无据猜测）**：对标为 `审阅端访问受阻(403/防爬/登录墙)` 的条目，若主模型能指出明确的官方文档章节、版本号、仓库文件或带日期的本机观察，保留对应范围内的结论；若返回 `404`，先补查一次现行官方新入口或发布包；若主模型与 Codex **双方均未拿到官方一手材料**（如网传口头报价），一律标为待核实，绝不写确定数字。
     - **Transparent Provenance & Degraded Fallback (复核标识与自动降级规则)**：读取 `<slug>-codex-audit.json` 中的 `meta.degraded`、`meta.failedStage`、`cross_audit.audit_coverage.coverage_status` 与 `cross_audit.value_review.verification_status`（只有实际完成核对的核心声明才能计入完成状态），两份报告共用同一复核标识：
       1. **审阅中断降级**（`meta.degraded === true`，输出 `⚠️ [CODEX_SERVICE_UNAVAILABLE]` 或 `⚠️ [CODEX_PARSE_OR_RENDER_ERROR]`）：**立即停止重试且绝不阻塞报告交付**；若 `meta.step1Completed === true`，已保留的第 1 步盲搜结果仅作未复核待查线索（严格按上方防火墙剪枝回源核实），将价值判断标为 `[复核状态：主模型评估（GPT 复核中途中断降级）]`，并在回复用户时说明失败阶段与原因。
       2. **价值判断未能核查或关键来源受阻**（`value_review.verification_status` 为 `"未能核查"` / `"审阅端访问受阻(403/防爬/登录墙)"` / `"链接失效或已迁移(404/需查新入口)"`，或 `coverage_status === "未能核查"`）：绝不可标为“已复核”，如实标为 `[复核状态：主模型评估（GPT 已返回意见，价值判断核心来源受阻或未能核查）]` 并保留说明。
       3. **仅完成部分核查**（`value_review.verification_status === "部分核查"`，或 `value_review.verification_status === "已核查"` 但整体 `coverage_status === "部分核查"`）：按上方四道防火墙取舍修订后，标为 `[复核状态：已经 GPT 独立复核（部分核查）]` 并保留未核查边界。
       4. **已完成核查**（`coverage_status === "已完成核查"` 且 `value_review.verification_status === "已核查"`）：按四道防火墙回源核实并修订后，标为 `[复核状态：已经 GPT 独立复核（已完成核查）]`；同场域但不改变主线结论的补充项仅归入第四部分。
     - **Track Pre- vs. Post-Codex Diff & Potential Bias Before Overwriting (改稿前先记清「初稿原本怎么定 vs. Codex 改了哪、好坏影响与偏差风险」)**：在动手修改 `<slug>-full-research.md` 前，对照 `<slug>-codex-audit.md` 第 8 节自动留存的「审前主模型初稿快照」（或 `<slug>-codex-audit.json` 的 `meta.preAuditDraftBaseline`），逐项梳理清楚：**① 初稿原本的方向、路线与主推结论是什么，合流后哪里变了**；**② 好的影响（帮报告排了什么硬雷、补了什么同场景关键漏检）**；**③ 坏的影响或潜在方向偏差（采纳意见后是否把调研往偏工程代码/重方案拽了、是否因新工具公开文档少而过度偏向保守大厂、是否冲淡或转移了用户最关心的核心痛点）**；**④ Codex 提了但被主模型按防火墙拦回去未采纳的带偏建议**。将这一对照简记入 `<slug>-full-research.md` 的 `4.N` 节留档，并在下方 `Step 4.3` 的聊天回复中向用户完整摊开说明。
2. **Write the `产品经理速读版` (`<slug>-pm-brief.md`)**:
   Read `[pm-brief-template.md](./references/pm-brief-template.md)` and **re-organize the narrative from scratch in plain, jargon-free PM language** (do NOT merely truncate paragraphs from the full report!), **drawing strictly from the routes, value judgment, and `3.2` cards that already passed `<slug>-full-research.md`'s anti-derailment filter** (never re-introducing discarded off-scene examples or padding extra borrowing items):
   - Stamp `> 🕒 **调研基准时间**：\`YYYY-MM\`` in the top block, immediately place a 3-bullet `> [!IMPORTANT] 30 秒核心结论` card right below it, and answer four clear questions in **short `≤3–4` line paragraphs with conclusion-first bold lead-ins**: **① 目前大家主要怎么做？（若用户点名的预设方案/旧协作方式已经落伍，开头必须挑明“这套做法已是 YYYY 年的早期方向，目前大家已转向……”，配一张简单 Mermaid 做法关系图，并在比较 ≥3 种路线时放一张 `3～4` 列、最多 ≤5 行、每格 `≤20` 字的「一眼速览短词表」替代冗长分号句）→ ② 已经做到哪一步？（每个代表产品/功能标明具体 `YYYY-MM` 年月、附可点击直达真实外链，并嵌入 2～4 张由 `fetch_demo_assets.py` 核实下载至 `./assets/` 的真实操作截图或 GIF 动图配 `YYYY-MM` 白话图注，无界面工具只放直达外链、严禁伪造图片）→ ③ 仍然有什么不足？（可用 1 个 `> [!WARNING]` 框拎出最易踩的暗坑）→ ④ 对我的需求有什么启发？（先在 `做还是直接用：对我们的价值判断` 中用直白短段给结论并配 `> [!TIP]` 最小试金石框，附 `#对当前需求的价值判断` 跳转链接并简注复核状态；再写 `哪些思路值得借过来用`）**
   - Strip out repo paths, minor version numbers, CLI flags, raw `<details>` HTML tags, and coined technical jargon, **while strictly keeping explicit `YYYY-MM` dates** (`严禁用“近期/最新”代替具体年月`), `2–4` total callout boxes, key decision caveats, and lightweight links pointing into `<slug>-full-research.md`.
3. **Present Reports, Disclose Codex Impact & Bias in Reply, and Offer Faithful Paired HTML Rendering**:
   - Present the **《产品经理速读版》** directly in chat (or as the primary entry link) alongside the clickable link to **《完整研究版》** (and `<slug>-codex-audit.md` when dual-model ran), and ask if the user wants HTML reading editions generated.
   - **Mandatory Chat-Reply Disclosure: Did Codex Affect the Primary Model's Results & Direction? (回复中必含「Codex 评审影响与偏差说明」，好坏都必须说透)**：
     - **若本次开启并完成了 GPT/Codex 审阅**：在给用户的聊天回复中**必须单列一小节 `### 🔍 Codex 评审是否影响了主模型（如 Carbon）跑出的结果？`**（按当前实际主模型填写名称，如 `Carbon 初稿`），用直白大白话如实交代以下四点，**严禁把审后改动悄悄藏进终稿、严禁只报喜不报忧**：
       1. **第一句先给明确总结论（三选一，不打太极）**：直说本次是 **`【未产生实质影响】`**（双方在调研方向、路线划分与主推方案上一致，仅做字面微调或零改动）、**`【仅局部事实修补，未改调研方向】`**（主线方向与主推方案维持初稿不变，仅修正具体事实/时间/付费条件或补充备选），还是 **`【实质影响了调研方向或主推结论】`**（改变了初稿侧重的路线重心、主推候选排序或“直接用谁/做不做”的核心判断）。
       2. **具体哪里不一样（初稿原本怎么判断 → 合流后改成了什么）**：只要存在改动或分歧，必须点名对比具体差异（例如：*“Carbon 初稿原本聚焦 A 类开箱工具并主推 X；经 Codex 盲搜与复核后，新增了 B 路线并将主推改成了 Y”*，或具体改了哪项权限/价格/时效结论）。
       3. **好坏两面摊开讲：既说「正向纠偏」，更必须主动挑明「坏的影响 / 潜在方向偏差」**：
          - **好的面（正向增益）**：说明 Codex 实锤帮我们排掉了什么真坑（如隐藏的企业付费墙、已过时淘汰的老方案、参数理解偏差）或补上了什么关键现成方案；
          - **坏的面 / 潜在偏差预警（关键自省，绝不隐瞒）**：诚实检视采纳 Codex 后**有没有让调研方向跑偏、变重或变保守**，例如：① **工程化偏向**（Codex 是否把原本适合产品/业务拿来就用的轻巧方向，往偏开发者的写脚本、调接口、配协议方向拽了？）；② **求稳/路灯偏差**（是否因为某款新兴顺手工具公开技术文档少，在 Codex 质疑下被压低权重，导致结论偏向笨重的大厂老方案？）；③ **重心偏移**（补入新分支后是否分散了你提问时最核心的痛点？）。凡有一丝取舍代价或方向拉扯，必须直白点出并提醒：*“如果你实际更看重初稿原本的 XX 取向，随时告诉我切回初稿方案”*。
       4. **被主模型拦下未采纳的带偏建议（双向透明）**：用 1～2 句话交代 Codex 还提过哪些可能带偏方向的意见（如跨场景跑题产品、建议并存维护多套复杂接口、把防爬 `403` 当成无依据）已被主模型按防火墙挡回未合入，让用户既能看清报告有没有被 Codex 带偏，也能监督主模型有没有误拒你其实关心的线索。
     - **若本次开启了 GPT/Codex 但中途跳过或中断降级**（如周额度保护跳过、超时熔断）：在回复中明确标出 **`【Codex 本次未完整介入，结论保持主模型初稿】`**（写明停在哪一步及具体原因；若参考了第 1 步盲搜线索，同样点明加了哪条、是否影响方向）。
     - **若用户在 Step 0 选择了「本次不开启（标准单模版）」**：回复末尾简注一句 *“注：本次按标准单模运行，未启用 Codex 评审，报告 100% 为主模型原始调研结论”* 即可。
   - **Once confirmed (or if the user asked for HTML upfront)**, run the deterministic paired renderer (**zero LLM rewriting**, preserving exact fidelity of both editions and linking them with a topbar switcher):
     ```bash
     python3 "<SKILL_DIR>/scripts/render_html_report.py" \
       --pair <slug>-pm-brief.md <slug>-full-research.md
     ```
