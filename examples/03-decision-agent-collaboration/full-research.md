# Agent 协作到底该“互相调用”还是“把底层开放成共享 Tool、互不调用”：先验探索与现状综述（完整研究版）

> 🔬 **阅读说明**：本文为包含完整候选对比、使用条件与一手工程证据的**完整研究版**（全程用通俗直白的语言说明路线与细节）。若只想花 3 分钟看懂核心抉择结论而不看具体项目清单，可先阅读配套的 [《产品经理速读版》](./pm-brief.md)。
> 🖥️ **运行环境与模型**：`Antigravity (macOS)` · 主笔模型 `Gemini Carbon` + 独立盲搜与复核 `gpt-6.2-astra · ultra` 实时联网（端到端总耗时约 `35.3 分钟`：其中 GPT 两步复核 `12.5 分钟`［Step1 `168.8s` 检索 17 次 + Step2 `583.4s` 检索 67 次］，主模型初稿与审后回源合流共 `22.8 分钟`）

---

## 一、探索现状综述

先直接回答你的核心问题：**Agent 之间技术上完全可以互相调用；但在目前给出的条件下，更稳妥的默认决定是——先把两边都用得到的查询和操作做成普通工具（项目内公共函数、受控业务接口或 MCP 工具），让各个 Agent 按各自权限直接调工具，优先不让两个 Agent 互相调用。** 只有当某一步单靠调死工具拿不到结果、确实需要请另一个助手阅读材料做专门判断，或者接下来好几轮都得换一位专员追问用户材料时，再按需加上“单向调用”或“转交对话”。

```mermaid
flowchart TD
    Q["收到一条需要多项能力配合的用户请求"] --> D1{"需要确定数据或固定动作，<br/>还是需要另一位助手读材料做判断？"}
    D1 -->|"查数据 / 改状态 / 跑固定步骤"| M1["做法 1：各自直接调共享工具或业务接口<br/>A、B 互不调用 (代表: FastMCP / GitHub MCP)"]
    D1 -->|"步骤顺序事先明确，或入口就能分清找谁"| M2["做法 2：外层程序排步骤或在入口分派<br/>各助手只干自己那一段 (代表: n8n / LangGraph 工作流)"]
    D1 -->|"连多轮步骤切换也能先不拆多 Agent"| M1B["做法 1 延伸：同一个 Agent 记住当前办到哪一步<br/>按步骤切换说明与可用工具 (代表: LangChain 分阶段接待)"]
    D1 -->|"确实需要另一位助手读大量材料做判断"| D2{"判断做完后，接下来谁跟用户说话？"}
    D2 -->|"仍由主助手 A 汇总回复用户"| M3A["做法 3A：A 把 B 当工具单向调用<br/>B 只把判断结果和出处交回 A (代表: Claude Code 子代理 / ADK AgentTool)"]
    D2 -->|"接下来几轮都由专员 B 追问并办理"| M3B["做法 3B：A 把对话转交给 B<br/>由 B 直接接待下一轮用户消息 (代表: OpenAI SDK handoff)"]
    M3A -. "若 B 属于外部团队且需独立接收任务、追问补材料" .-> M4["做法 4：跨系统远程提交任务单<br/>对内仍调各自底层工具 (代表: A2A 协议)"]
    Q -. "若是大量可独立检查的工作项或起草挑刺" .-> M5["做法 5：共享任务单各自认领，或程序限轮次互提修改意见<br/>(代表: Anthropic 编译器实验 / 微软限轮审阅示例)"]
```

把一圈大厂文档、开源代码和实测研究放在一起看，围绕“到底该共享底层 Tool 互不调用，还是让 Agent 互相调用”，目前外界已经摸出了几条非常清楚的事实边界：

1. **只查结果或改状态时，直接调工具比“隔一个 Agent 传话”更准、更省**：拿售后退款举例，如果接待助手 A 只是想知道“这笔订单退到哪一步了”，让 A 直接调查订单工具，一次就能拿到准确字段。如果硬在订单接口外面包一个“订单 Agent B”，让 A 用自然语言去问 B、等 B 查完再口头总结给 A，不仅多付一份模型调用费，还容易漏掉关键前提——Devin 研发团队 Cognition 在工程复盘中专门提醒，被调用的子助手看不到主助手前几轮调工具时掌握的隐含条件，只靠几句摘要传话很容易理解走样。Kim 等人（MIT 与 Google 等团队，`arXiv:2512.08296`）在 6 项评测、260 种配置上的对比实验也显示，在需要严格按先后顺序规划的任务（PlanCraft）上，各种多 Agent 配置的表现比单 Agent 下降了约 `39%` 到 `70%`。
2. **甚至连“多轮接待换规则”和“长耗时等结果”，现在也不必急着上多 Agent 互调**：很多人以为“对话中途换了业务规则就非得换个 Agent”，或者“跨部门保密、长耗时等待就非得上跨 Agent 协议”。其实在 LangChain 官方客服代码里，**同一个 Agent** 只要记下“当前办到哪一步（如先核保修、再办退款）”，就能在下一轮自动切换对应的操作说明和可选工具，没满足前置条件的高风险工具干脆不露出来；如果跨部门不想暴露数据库，对方给一个只返回“退款状态”的受控业务 API 就够了；哪怕工具执行很慢需要排队查进度，MCP 官方在 `2026-07-28` 规范扩展中也已加入 `Tasks` 机制（先返回任务编号，稍后查询状态或取消）。
3. **什么时候“让 A 调用 B”才真正展现优势？看“原始材料会不会塞满窗口”与“任务能不能分头做”**：在 Anthropic 公开的线上深度调研系统（Claude Research）数据中，普通单 Agent 调工具消耗的模型字数（Token）约为普通聊天的 `4 倍`，而主从多 Agent 系统约为普通聊天的 `15 倍`。多花这么多用量的核心回报，在于当一次任务需要分头搜索大量网页或代码文件时，可以让子助手 B 自己去读大段原始资料，**只把判断所需的结论和出处交回主助手 A**，避免把 A 的上下文塞满无关噪音（同一篇 Kim 等人的实验里，在可拆分的金融分析任务 Finance Agent 上，集中协调的多 Agent 相比单 Agent 最高提升了 `80.8%`）。反过来，如果既需要独立助手自己拿主意，对方又是一个部署在别的团队、需要多轮追问补充材料的独立智能体服务，才轮到 **A2A 协议** 上场——而且两种做法往往是配合着用的：**A 请 B 判断（Agent 调 Agent），B 内部自己用 MCP 调底层工具**。

---

## 二、主要做法与代表成果

### 2.1 做法一：两个 Agent 各自直接调同一套底层工具（或由单个 Agent 按步骤换工具），彼此不互相调用
- **具体是怎么做的（适合解决什么问题）**：把查订单、读文档、建工单这类输入和结果都很明确的操作做成统一工具（同一项目里直接共用函数，跨服务调已有受控 API，需要给多个客户端复用时按 **MCP 协议** 发布成工具服务）。正在接待用户的那个 Agent 需要什么数据，就按自己的权限直接调工具，完全不需要去喊另一个 Agent 帮忙。如果担心“一个 Agent 要懂好几套业务规则、挂几十个工具会搞混”，现在也有三种不拆多 Agent 的成熟办法：① **按需搜工具**（平时只留一个搜索入口，聊到相关问题再现拉那三五个工具定义）；② **按需读业务说明书**（比如同一个 SQL 助手遇到销售问题现读销售表说明，遇到库存问题现读库存规则）；③ **记下当前步骤换工具**（同一个 Agent 先收集单号，核验通过后下一轮才开放退款工具）。
- **代表项目与实际差别**：想零代码体验“多个不同 Agent 共用同一套工具服务”，可以直接连 **[GitHub 官方 MCP Server](https://github.com/github/github-mcp-server)**（官方已提供现成远程托管端点与本地版，Claude Code、Cursor、Copilot 等都能各自按权限连上去查仓库和议题，互不干扰）；想把自己已有的 Python 函数快速发布成共享 MCP 工具，最常用 **[FastMCP](https://github.com/PrefectHQ/fastmcp)** 和 **[MCP 官方 Python SDK](https://github.com/modelcontextprotocol/python-sdk)**；想看“单 Agent 跨轮切换步骤与工具”或“按需加载业务说明”的现成代码，可直接参考 **[LangChain 官方分阶段接待与技能教程](https://docs.langchain.com/oss/python/langchain/multi-agent/handoffs)**；若企业里已有大批现成接口需要统一管权限和转发，则有 **[IBM ContextForge](https://github.com/IBM/mcp-context-forge)**（支持把 REST 及通过反射发现的 gRPC 方法转为 MCP 工具）和 **[Agentgateway](https://github.com/agentgateway/agentgateway)**（支持 OpenAPI 集成及 MCP/A2A 统一代理与鉴权）。

### 2.2 做法二：由外层程序排好固定顺序或在入口分派任务，各个 Agent 各干各的、不直接互调
- **具体是怎么做的（适合解决什么问题）**：当业务流程事先就能定死先后步骤（比如“先取数 → 再核算 → 最后写说明”），或者请求刚进来时就能判断该找哪位专员（比如同时跟 GitHub 文档和内部通知有关，入口直接分头问完再合并答复），就由**外层的普通代码或可视化工作流画布**来当调度员。互不依赖的步骤并行跑，有依赖的步骤按顺序传结构化结果，每个 Agent 只处理自己分到的那一小段判断并各自调底层工具，禁止 Agent 之间私下自由互调。另外，如果某一段后端操作本身全是固定逻辑，还可以直接把这段工作流打包成一个工具挂给接待 Agent 用，省掉再套一层大模型的开销。
- **代表项目与实际差别**：喜欢可视化连线调试的团队常用 **[n8n](https://github.com/n8n-io/n8n)**（提供 `Call n8n Workflow Tool` 执行固定子流程并取回结果）、**[Dify](https://github.com/langgenius/dify)**（支持可视化编排、发布 MCP 服务及把工作流作为工具调用）或云厂商自带的 **[阿里云百炼 Flow Agent](https://help.aliyun.com/zh/model-studio/flow-agent-introduction)**；喜欢纯代码精确控制的团队则常用 **[LangGraph 工作流与路由模式](https://docs.langchain.com/oss/python/langgraph/workflows-agents)**。

### 2.3 做法三：同一个系统内“A 请 B 做判断并交回结果”或“A 把对话交给 B 继续办”（进程内 Agent 互调）
- **具体是怎么做的（适合解决什么问题）**：当某一步确实没法写成固定工具，需要另一位助手自己决定怎么查好几轮材料、或者从复杂例外条款里做判断时，才在系统内开启 Agent 互调。按“谁继续跟用户说话”，主流框架一致拆成两种做法：
  1. **A 把 B 当工具调用（单向委派，仍由 A 回复用户）**：A 告诉 B 要核查什么问题、手头有哪些材料、需要返回什么格式；B 在自己独立的上下文里阅读大量原始文件或网页，完成后只把判断结论、理由和关键出处交回 A，始终由 A 统一向用户作答。
  2. **A 把对话交给 B（转交接待，接下来由 B 直接跟用户聊）**：当 B 需要连续好几轮向用户追问补充材料并决定下一步动作时，A 把对话控制权和必要已知信息交给 B，用户的下一条消息直接进到 B 手里。只有出现明确的返回理由（比如办退款中途用户改问别的业务），才单独配置从 B 转回分流助手的操作，并设好重复转交上限。
- **代表项目与实际差别**：直接上手用的开发工具里，**[Claude Code](https://code.claude.com/docs/en/sub-agents)** 和 **[OpenAI Codex CLI](https://github.com/openai/codex)** 都内置了独立上下文的子代理（Claude Code 可限制子代理可用工具；Codex CLI 在多数推理档位下支持按指令委派，在 Ultra 档位下可主动委派并行调查）。自己写业务代码时：**[OpenAI Agents SDK](https://github.com/openai/openai-agents-python)** 同时提供 `Agent.as_tool()`（A 保留答复权）和 `handoff()`（官方航空客服示例展示了用 `result.last_agent` 让专业助手连续接下一轮消息）；**[Google ADK](https://adk.dev/workflows/)** 提供 `AgentTool`（官方专门演示了把庞大的 `McpToolset` 放进子 Agent 避免塞满主 Agent 窗口）与工作流编排；**[LangGraph](https://github.com/langchain-ai/langgraph)** 支持用原生工具调用实现子 Agent 与节点转交（其早期独立主管库 `langgraph-supervisor-py` 已于 2026 年 9 月 20 日归档，官方建议多数场景直接通过工具调用实现主管模式）；**[CrewAI](https://github.com/crewAIInc/crewAI)** 同时提供角色组队（`Crews`）与事件流控制（`Flows`）；老牌框架 **[AutoGen](https://github.com/microsoft/autogen)** 已在仓库首页声明停止维护。

### 2.4 做法四：跨服务或跨机构向远程 Agent 提交任务单，支持追问补材料与查进度（远程 A2A 互调）
- **具体是怎么做的（适合解决什么问题）**：当助手 B 由另一个团队或外部合作方独立运行，且 B 不只是被动查一条数据，而是要自己接收任务目标、在信息不足时要求调用方补充材料、跑完再返回最终处理结果时，双方通过标准化的远程 Agent 协议通信。B 对外公开一张写明能力与认证方式的名片（Agent Card），A 按协议提交任务并接收“已完成”或“需补充输入（`input_required`）”等状态更新，B 内部的提示词、记忆与底层数据库工具对外完全不暴露。
- **代表项目与实际差别**：目前这一层的主流开放标准是 Linux 基金会旗下的 **[A2A (Agent2Agent) 协议](https://github.com/a2aproject/A2A)**（已发布 `v1.0.1` 规范与 Python/JS/Java 等官方 SDK，其官方汇率助手示例完整演示了缺币种信息时返回补问状态、补齐后再调汇率工具返回结果；IBM 早前推出的同类协议 `ACP` 已于 2025 年 8 月归档并入 A2A）。

### 2.5 做法五：不直接互相调用，改用“共享任务清单各自认领”或“由程序限轮次起草与挑刺”
- **具体是怎么做的（适合解决什么问题）**：除了“调工具”和“A 调 B”，工程界还有两种不让 Agent 随意互相调用的协作办法：① **共享任务板认领**：当有成百上千个能独立完成、且结果能用自动化测试客观检查的工作项时，把待办清单和状态写在同一个共享仓库或数据库里，多个 Agent 各自查看没被领走的任务、加锁认领、提交结果后释放，日常根本不用逐个询问队友；② **受控轮流挑刺**：当 B 发现的遗漏确实会改变 A 的写法时（比如 A 拟初稿、B 核对例外条款挑错、A 修改后答复），由外层程序轮流点名发言并锁死最大轮数（如最多来回 5 次），避免自由死循环。
- **代表项目与实际差别**：共享任务板先例见 **[Anthropic 并行开发 C 编译器工程实验](https://www.anthropic.com/research/building-c-compiler)**（16 个 Agent 通过共享 Git 仓库里的任务文件认领工作并合并代码，作者报告产出的编译器可为 x86、ARM 和 RISC-V 编译 Linux 6.9，同时也记录了合并冲突与测试维护工作）以及 **[Claude Code 实验性 Agent Teams](https://code.claude.com/docs/en/agent-teams)**（支持共享任务清单认领与成员直接发消息，官方标为实验功能且默认关闭）；受控轮流审阅见 **[Microsoft Agent Framework 群聊示例](https://learn.microsoft.com/en-us/agent-framework/workflows/orchestrations/group-chat)**（程序安排撰写与审阅两个 Agent 共享记录轮流发言，上限设为 5 轮）。

---

## 三、与你的需求有什么关系

### 3.1 直接试用与组合采用路径（精选重点候选 · 单品单行）

| 重点候选（单品单行） | 形态、门槛与费用（说人话） | 可观测成果进展 & 证据来源 | 采用定位 | 能帮你解决什么 & 关键限制 |
| :--- | :--- | :--- | :--- | :--- |
| **[FastMCP](https://github.com/PrefectHQ/fastmcp)** | Python 开源开发包（要求 `Python >= 3.11`，需提供业务函数与凭据） / `Apache-2.0` 免费开源（确定性查询工具本身不花模型费） | 已发布 `v4.2.2`，含服务端与客户端示例 · `[仓库与依赖配置核对]` | `🔧 配置或组合后可用` | **适合已有 Python 业务函数、想做成标准共享工具给多个客户端共用的团队**；限制是若你们两个 Agent 本来就在同一个项目里能直接调同一个 Python 函数，第一步连 MCP 封装都可以先省掉。 |
| **[n8n](https://github.com/n8n-io/n8n)** | 网页可视化连线工作流软件（需配模型与业务账号） / 自托管社区版内部使用免费；云版 Starter 按年折算 `20 欧元/月`（含每月 2,500 次工作流执行） | 已发布 `n8n@2.48.5`，内置 `Call n8n Workflow Tool` 与 `AI Agent Tool` 节点 · `[官方文档与许可核对]` | `🔧 配置或组合后可用` | **适合已在用或偏好可视化画布的团队同台对比“调固定子流程”与“把另一个 Agent 当工具调”**；注意其 AI 子节点通过表达式读取多条输入时默认只取第一条（批量处理多笔订单时需逐条核对），且许可协议限制直接拿它对外提供同质化托管服务。 |
| **[OpenAI Agents SDK](https://github.com/openai/openai-agents-python)** | Python 代码开发包（要求 `Python >= 3.10` 及可用大模型接口） / `MIT` 免费开源（按实际模型调用计费） | 已发布 `v0.25.0`，附带可运行的航空客服分流与多轮转交源码 · `[官方文档与示例源码核对]` | `🔧 配置或组合后可用` | **适合 Python 团队用同一组业务函数直接对比“单 Agent 调工具”“`as_tool()` 委派”与“`handoff()` 转交对话”**；注意接入第三方兼容接口模型时，工具调用与结构化输出表现可能与官方模型有差异。 |
| **[Claude Code](https://github.com/anthropics/claude-code)** | 电脑终端与编辑器内置智能体（需已有付费订阅、Console 账户或受支持云服务权限） / 按订阅或官方 API 用量计费 | 已上线产品（`v2.1.328`），支持独立上下文子代理及默认关闭的实验性 `Agent Teams` · `[官方文档与仓库核对]` | `🎯 可直接试用` | **适合手头已有账号、想零开发立刻体验“平时直接调 MCP 工具，复杂调查派独立子 Agent 只带摘要回来”的人**；限制是接入你自己的业务订单库仍需另配工具，且开启多代理会消耗更多 Token。 |
| **[A2A 官方 Python SDK (`a2a-sdk`)](https://github.com/a2aproject/a2a-python)** | 跨服务远程 Agent 通信开发包（SDK 要求 `Python >= 3.10`，官方汇率示例要求 `Python >= 3.12`） / `Apache-2.0` 免费开源 | 协议 `v1.0.1`、Python SDK `v1.3.1`，附带支持补问状态的官方示例 · `[规范与示例源码核对]` | `🔧 配置或组合后可用` | **仅在对方已有独立运行的远程 Agent 服务、且双方需交互任务状态或中途补材料时选用**；注意官方示例默认把任务存在内存里，真正上线需双方自行补齐身份认证、断网重试与服务重启后的任务恢复。 |

#### 对当前需求的价值判断
- **判断结论与复核状态**：**优先复用现有能力，让各个 Agent 按各自权限直接调用共享的业务函数、受控 API 或 MCP 工具（互不调用）；是否需要让 A 调用 B，不要一刀切拍脑袋，而是按下面三个具体业务问题逐条决定，并用同一批真实请求小步试跑验证。** · `[复核状态：已经 GPT 独立复核（部分核查）]`
- **现成与组合方案已解决到哪一步**：
  - **不需要一上来新搭框架或买云服务**：如果 A 和 B 都在同一个代码项目里查同一笔订单，直接共用现有函数即可；如果跨内部服务，对方只开放一个“查询退款状态”的受控业务 API（保留自家数据库和内部规则不外露），两边直接调 API 就能解决，既不必强上 A2A，也不必为了拆而拆。
  - **连分步骤接待也能先用一个 Agent 跑通**：如果只是接待步骤、业务说明或当前允许点的工具随对话阶段变化，按 LangChain 官方分阶段客服示例的做法，用**同一个 Agent** 记录当前办理步骤并按步切换说明和工具即可完成；若团队已经在用 n8n 或 Python SDK，直接在现有环境里就能同时搭出“直接调工具”和“请 B 判断”做对比，无需为此迁移平台。
- **自己再多做一步（增加 Agent B 让 A 去调用或转交）的真实增益与代价**：
  - **按这三个选择问题决定要不要加 B**：
    1. **这一步是要已知结果，还是要有人读材料做判断？** 要确定结果就调普通工具；只有 A 自己处理不好（例如需要阅读繁杂的例外条款和申请材料、找出缺失条件，或翻查大量资料过滤噪音）时，才委派给 B。
    2. **B 完成判断后，谁答复用户？** 仍由 A 统一答复用户，就只让 A 单向把 B 当工具调用、B 返回判断结论与理由；只有接下来连续几轮都要由 B 追问材料并继续办业务时，才把对话转交给 B（且只在出现明确返回场景——如办退款中途用户改问物流——时，才单独开放 B 转回 A 的方向）。
    3. **跨团队对方已经提供什么接口？** 已有受控业务 API 或带权限的 MCP 工具就直接调；只有对方提供的是独立办理整项任务的远程 Agent 且需交换任务状态时，再考虑 A2A。
  - **增加互调多背的维护代价**：一旦引入 A 调 B，你们就必须额外维护“每次交给 B 哪些材料才不会漏前提”“B 返回什么结构化理由给 A”“B 调用失败或超时怎么兜底”，以及涉及修改业务数据时防止两边重复执行两次。
- **最小试金石与止损线**：
  - **怎么低成本试一次**：直接从你们同一项真实业务里挑 **3 个现成案例**——① 普通状态查询；② 申请材料有歧义或涉及例外条款；③ 用户办到一半中途改问另一件事。先让单个 Agent A 只调现有工具跑完这 3 个案例；再只对 A 确实办不好的那个案例增加单向调用 B。
  - **对比指标与止损规则**：使用**相同的底层模型、相同的输入材料和相同的权限**，逐条对比两者的最终答复准确性、有没有遗漏条件或重复询问用户已经说过的信息、用户总等待时间、每次办成的模型费用，以及涉及写入操作时是否误执行了两次。**只要 A 调工具单独就能办好，立刻停在现有共享工具方案**；只有当 B 能稳定纠正 A 反复犯的具体判断错误、且增加的耗时与费用可接受时，才保留这一处单向调用（注：3 个案例足以帮你们看清具体差异与卡点，但不能拿这几个样本直接推算大盘业务成功率）。

### 3.2 思路拓宽与可借鉴设计（精选短卡片）

#### 💡 借鉴点 1：同一个 Agent 记住“当前办到哪一步”，没走到那一步前先把高风险工具藏起来
- **来自哪里**：[LangChain 官方单 Agent 分阶段客服示例 (`handoffs` 页面中的单代理状态步骤做法)](https://docs.langchain.com/oss/python/langchain/multi-agent/handoffs) 与 [按需加载业务说明的 SQL 助手](https://docs.langchain.com/oss/python/langchain/multi-agent/skills-sql-assistant)。
- **借过来怎么帮到你**：很多团队拆出两个 Agent 互相转交，只是怕一个 Agent 在还没核实订单保修状态前就乱调退款接口。借这个做法，你完全可以先只用一个 Agent，在会话状态里记一个 `当前步骤` 字段：第一步只给它“记录单号与核验状态”的工具；等核验通过进入第二步，再把“办理退款”的操作说明和工具开放给它。既做到了严格卡控流程，又省掉了两个 Agent 交接时的上下文丢失。
- **要注意的边界**：最值得拿你们业务试一下的是“用户补完材料后突然插嘴改问物流”，检查状态字段能否既保留已知订单号、又准确切到物流查询工具。

#### 💡 借鉴点 2：真要把对话转交给专员 B 时，记下“上一轮最后是谁在接待”，并严控往返转交次数
- **来自哪里**：[OpenAI Agents SDK 官方航空客服示例源码 (`examples/customer_service/main.py`)](https://github.com/openai/openai-agents-python/blob/main/examples/customer_service/main.py)。
- **借过来怎么帮到你**：如果确定要采用“分流助手 A 把对话交给专员 B”，最忌讳用户每发一句话都重新经过 A 传一遍话。航空客服源码的做法很清晰：一旦 A 把用户交给选座专员 B，程序就记下 `last_agent = B`，用户下一轮回复直接送给 B 连续处理；只有用户明确改问无关业务时，B 才触发写好条件的返回操作交回分流台。
- **要注意的边界**：你可以用“先办主业务 → 追问细节 → 突然改问另一项业务”的三轮真实对话测试，重点看转交时有没把已知订单号带过去（避免让用户重输一遍），并设好无新增信息时的最大转交次数上限，防止 A 和 B 互相踢皮球。

#### 💡 借鉴点 3：让被调用的 B 把“缺材料需补问”和“任务已办完”明确分成两种返回状态
- **来自哪里**：[A2A 官方 LangGraph 汇率助手示例源码 (`agent_executor.py`)](https://github.com/a2aproject/a2a-samples/blob/main/samples/python/agents/langgraph/app/agent_executor.py)。
- **借过来怎么帮到你**：当 A 把任务交给 B 时，最怕 B 在材料不全的情况下硬猜一个结果返回给 A。汇率助手的做法是：发现缺少目标币种等必填信息时，明确返回 `input_required`（需补充输入）状态并指明缺哪个字段，同时保留原任务编号；等 A 补齐信息后再接着同一笔任务往下办，信息齐备才调底层工具返回最终结果。这套结构哪怕你们不上跨网络的 A2A、只是在同一个项目里让 A 调 B，也完全值得照搬成 B 的固定返回格式。
- **要注意的边界**：如果跨服务使用这套机制，必须自己测一下“用户重复点提交”和“B 服务中途重启”，因为官方示例代码默认只把任务存在内存里，重启就会丢进度。

#### 💡 借鉴点 4：需要挑错把关时，用外层程序安排“A 写初稿 → B 只挑遗漏 → A 修改”的限轮次配合，别让两边自由互调
- **来自哪里**：[Microsoft Agent Framework 撰写与审阅群聊示例](https://learn.microsoft.com/en-us/agent-framework/workflows/orchestrations/group-chat) 与 Devin 团队 [《Don't Build Multi-Agents》](https://cognition.com/blog/dont-build-multi-agents)。
- **借过来怎么帮到你**：如果你设想的“两个 Agent 协作”是让 B 帮 A 审核高风险答复（比如核对复杂理赔或合同条款），不要给 A 和 B 互相随意调用对方的权限，也不要让两个 Agent 同时去改同一份业务数据。更稳的做法是：由外层程序固定安排 A 先拟出处理意见，B 只读核对材料并指出具体漏掉的条款或证据，再交回 A 修改并由 A 唯一执行写入或回复，同时把总发言轮次锁死在 3～5 轮以内。
- **要注意的边界**：拿历史上真出过疏漏的一两笔复杂案例对比一下 B 审阅前后的答复；如果发现 B 每次只是润色礼貌用语、根本没揪出实质性的规则遗漏，就直接砍掉这一轮审阅省钱省时间。

---

## 四、完整项目与证据详情

### 4.1 MCP 官方标准、Tasks 异步扩展与 GitHub 官方 MCP 服务
- **链接与形态**：[MCP 官方入门文档](https://modelcontextprotocol.io/docs/2026-07-28/getting-started/intro) ｜ [MCP Tasks 扩展规范 (`2026-07-28`)](https://tasks.extensions.modelcontextprotocol.io/specification/2026-07-28/tasks) ｜ [官方 Python SDK (`modelcontextprotocol/python-sdk`)](https://github.com/modelcontextprotocol/python-sdk) ｜ [参考服务库 (`modelcontextprotocol/servers`)](https://github.com/modelcontextprotocol/servers) ｜ [GitHub 官方 MCP Server (`github/github-mcp-server`)](https://github.com/github/github-mcp-server) · 把数据查询与外部系统操作做成标准共享工具的开放协议、开发包与现成托管工具服务。
- **目前做到了哪一步**：官方 Python SDK 已发 `v2.3.0`（`24.8k+` Star）；参考服务仓库已发 `v2.5.0`（`92.0k+` Star，官方定位为演示协议特性的参考/教学实现）；`github/github-mcp-server` 已发 `v2.2.0`（`34.5k+` Star，同时提供官方远程托管端点与本地运行版，支持只读模式与细粒度工具挑选） · `[官方规范与 GitHub 仓库核对]`。
- **怎么用起来 & 要花多少钱**：协议与上述 SDK 均为开源免费（`MIT` 等宽松许可）；连接 GitHub 官方远程 MCP 服务只需现成 GitHub 账号通过 OAuth 或个人令牌授权即可免费试用。
- **能干什么 & 明确干不了什么**：支持多个不同 Agent 共用同一套工具服务且按各自凭据隔离权限；并且 `2026-07-28` 版官方 `Tasks` 扩展已支持在客户端与服务端双方声明支持时，为长耗时工具调用先返回任务编号，供调用方稍后查询状态、取回结果或取消任务——也就是说 **“操作耗时长、需要查进度”本身已经有现成工具层解法**。它的明确边界在于：工具调用传的是结构化入参与结果，不负责让另一个拥有独立私有记忆的黑盒 Agent 自主决定办事策略；此外若不加筛选把几十个工具全塞给单 Agent，会明显增加前置 Token 开销，需配合工具过滤或按需搜索（参考 [Anthropic 工具搜索与代码调工具](https://www.anthropic.com/research/advanced-tool-use)）。
- **对你的实际用处小结**：想立刻验证“两个 Agent 不互相调用、各自按权限调同一套底层工具”，可以直接拿现成的 GitHub 官方 MCP 服务试查同一条议题，不用自己先写服务端。

### 4.2 FastMCP (`PrefectHQ/fastmcp`)
- **链接与形态**：[github.com/PrefectHQ/fastmcp](https://github.com/PrefectHQ/fastmcp) ｜ [gofastmcp.com](https://gofastmcp.com/) · 用简单 Python 装饰器把已有函数发布为 MCP 工具服务或编写客户端的开源框架。
- **目前做到了哪一步**：`28.6k+` Star，最新发布 `v4.2.2`（2026-11-18），持续活跃更新 · `[GitHub 仓库与 v4.2.2 pyproject.toml 依赖核对]`。
- **怎么用起来 & 要花多少钱**：`Apache-2.0` 免费开源；核对 `v4.2.2` 配置文件确认要求 **`Python >= 3.11`**，并需自行提供底层业务函数、数据库/接口凭据以及支持 MCP 的调用端。发布和调用确定性的查询函数本身不产生大模型费用。
- **能干什么 & 明确干不了什么**：能以极少样板代码把内部 Python 业务接口包装成多个 Agent 可共用的标准工具，并支持服务组合与认证；但如果你们两个 Agent 本就在同一个 Python 进程里能直接调用同一个普通函数，也没必要为了凑协议多包一层网络服务。
- **对你的实际用处小结**：确定要把 Python 底层能力开放成跨客户端共享 Tool 时的轻便开发包。

### 4.3 企业级网关：IBM `ContextForge` (`IBM/mcp-context-forge`) 与 `Agentgateway` (`agentgateway/agentgateway`)
- **链接与形态**：
  - **ContextForge**：[github.com/IBM/mcp-context-forge](https://github.com/IBM/mcp-context-forge)（带网页管理后台的统一工具与 Agent 注册网关）
  - **Agentgateway**：[github.com/agentgateway/agentgateway](https://github.com/agentgateway/agentgateway)（面向 Agent 流量的开源网络代理网关）
- **目前做到了哪一步**：`ContextForge` 已发布 `v1.1.1`（2026-11-10，`4.8k+` Star）；`Agentgateway` 已发布 `v1.7.0`（2026-10-27，`6.2k+` Star），两者均有 Docker 镜像与持续提交 · `[各自 GitHub README 与发布页核对]`。
- **怎么用起来 & 要花多少钱**：均为 `Apache-2.0` 免费开源，需自行在本地或服务器部署 Docker / Kubernetes 实例并配置上游接口与鉴权规则。
- **能干什么 & 明确干不了什么**（两款能力边界不同，分开说明）：
  - **`ContextForge`**：README 明确列出支持把 REST 接口以及通过 gRPC 服务反射自动发现的方法转换为 MCP 工具，同时支持 A2A 协议路由、限流与 OpenTelemetry 调用追踪。
  - **`Agentgateway`**：README 与文档明确列出支持 OpenAPI 接口集成、MCP 与 A2A 协议代理、OAuth 身份鉴权与可观测性治理；**本次未在其文档中找到可将既有 gRPC 服务直接自动转换为 MCP 工具的确认说明（列为待实测核实项）**。
  - 共同边界：只有当团队手里已经有多个后端服务、需要给多个 Agent 集中做权限隔离与调用审计时才用得上；早期单一业务验证无需引入网关运维成本。
- **对你的实际用处小结**：已有大批内部老接口、想统一管住“哪个 Agent 能调哪几个共享工具”时的基础设施备选。

### 4.4 n8n (`n8n-io/n8n`) 与阿里云百炼可视化工作流
- **链接与形态**：[github.com/n8n-io/n8n](https://github.com/n8n-io/n8n) ｜ [`Call n8n Workflow Tool` 文档](https://docs.n8n.io/integrations/builtin/cluster-nodes/sub-nodes/n8n-nodes-langchain.toolworkflow) ｜ [`AI Agent Tool` 子代理节点文档](https://docs.n8n.io/integrations/builtin/cluster-nodes/sub-nodes/n8n-nodes-langchain.toolaiagent) ｜ [阿里云百炼 Flow Agent 文档](https://help.aliyun.com/zh/model-studio/flow-agent-introduction) · 网页可视化连线工作流与智能体编排工具。
- **目前做到了哪一步**：n8n 已发布 `2.48.5`（2026-11-18，`211.1k+` Star）；阿里云百炼 Flow Agent 为已上线的云端可视化工作流功能 · `[官方文档、Issue 记录与许可原文核对]`。
- **怎么用起来 & 要花多少钱**：n8n 支持 Docker 免费自托管社区版（采用 `Sustainable Use License`，允许内部业务使用，限制向第三方提供托管商业服务）；n8n 官方云版 Starter 按年付费折算为 `20 欧元/月`（含每月 2,500 次工作流执行额度），另需自配大模型账号。
- **能干什么 & 明确干不了什么**：在同一张画布上既可以画“按固定顺序调工具”的流程，也可以用 `Call n8n Workflow Tool` 让主 Agent 调用一段确定性子流程取回结果，还可以用 `AI Agent Tool` 把另一个 Agent 当工具调用（配置其职责、输入与预期返回格式）。**核实到的具体使用边界**：① 官方节点文档明确说明，AI 子节点通过表达式读取多条输入项时默认只取第一条——批量处理多笔订单时务必用两个不同订单号检查子助手实际收到了哪一条；② 早期 `2.21.4` 版本曾有嵌套子 Agent 工具报错记录（`Issue #30773`），目前已随 `PR #31072` 修复关闭。
- **对你的实际用处小结**：若团队已在用可视化工作流，优先直接在现有画布上对比“调固定子流程”和“调子 Agent”，不必另起炉灶。

### 4.5 Dify (`langgenius/dify`)
- **链接与形态**：[github.com/langgenius/dify](https://github.com/langgenius/dify) ｜ [Agent 节点文档](https://docs.dify.ai/en/cloud/use-dify/nodes/agent) ｜ [发布为 MCP 服务文档](https://docs.dify.ai/en/cloud/use-dify/publish/publish-mcp) · 带聊天界面、知识库与可视化工作流画布的应用开发平台。
- **目前做到了哪一步**：`161.4k+` Star，最新发布 `1.20.0`（2026-11-18），支持在工作流中加入 Agent 节点、将工作流作为工具使用，以及把应用发布为 MCP 服务 · `[云端文档与 1.20.0 后端源码部分核查]`。
- **怎么用起来 & 要花多少钱**：支持 Docker 自托管（开源许可对多租户商业化托管另有商业授权要求）；官方云版提供免费额度，付费版 Professional 为每工作区 `$59/月`，Team 为 `$159/月`。
- **能干什么 & 明确干不了什么**：两个工作流节点即使引用同一个 Agent 配置也是各自独立运行，跨节点传结果需显式声明输出变量；经核对 `1.20.0` 后端源码（`api/core/tools/workflow_as_tool/tool.py`），工作流作为工具被调用时明确设置了 `allow_human_input=False`（即工具调用期间关闭人工输入暂停）。至于不同版本前端发布界面具体禁止勾选哪些应用类型、修改入参后未重发是否必然报错，因本次部分前端目录与旧文档路径受限，建议按你们实际部署版本在界面上点一次确认。
- **对你的实际用处小结**：已有 Dify 时可直接沿用其画布和现成聊天界面验证“固定工作流 + 工具”方案。

### 4.6 Claude Code (`anthropics/claude-code`) 与 OpenAI Codex CLI (`openai/codex`)
- **链接与形态**：
  - **Claude Code**：[github.com/anthropics/claude-code](https://github.com/anthropics/claude-code) ｜ [Subagents 文档](https://code.claude.com/docs/en/sub-agents) ｜ [Agent Teams 文档](https://code.claude.com/docs/en/agent-teams)
  - **OpenAI Codex CLI**：[github.com/openai/codex](https://github.com/openai/codex) ｜ [Subagents 配置文档](https://learn.chatgpt.com/docs/agent-configuration/subagents)
- **目前做到了哪一步**：两者均为已正式上线的成熟命令行/编辑器智能体工具（Claude Code 最新 `v2.1.328`；Codex CLI 为 `Apache-2.0` 开源，最新 `rust-v0.170.0`） · `[官方文档与仓库发布页核对]`。
- **怎么用起来 & 要花多少钱**：需各自对应的付费订阅或官方 API 账户额度；支持通过配置文件接入外部 MCP 工具服务。
- **能干什么 & 明确干不了什么**（注意两款产品触发子 Agent 的条件并不相同）：
  - **Claude Code**：支持直接调用拥有独立上下文窗口的子 Agent，并可单独限制每个子 Agent 允许使用的工具（避免子代理乱改文件）；此外还提供成员可互相发消息和通过共享清单认领任务的 `Agent Teams` 功能，但**官方明确将其标为实验性功能（默认关闭），且恢复会话与结束团队存在已知限制，Token 消耗也更高**。
  - **OpenAI Codex CLI**：支持让子 Agent 并行调查并返回摘要；按官方指引，在多数推理设置下需由用户或项目/`SKILL` 指令明确要求才会启用子 Agent，在 `Ultra` 档位下可主动委派。
- **对你的实际用处小结**：不用写框架代码就能亲眼观察“直接调 MCP 工具”和“派独立子 Agent 调查再汇总”在耗时、Token 用量与结果质量上的差别。

### 4.7 OpenAI Agents SDK (`openai/openai-agents-python`)
- **链接与形态**：[github.com/openai/openai-agents-python](https://github.com/openai/openai-agents-python) ｜ [多智能体协作文档](https://openai.github.io/openai-agents-python/multi_agent/) ｜ [航空客服示例源码](https://github.com/openai/openai-agents-python/blob/main/examples/customer_service/main.py) · 轻量级 Python 智能体开发包。
- **目前做到了哪一步**：`30.7k+` Star，最新发布 `v0.25.0`（2026-11-18），提供完整可运行的客服分流与转交示例 · `[官方文档与源码核对]`。
- **怎么用起来 & 要花多少钱**：`MIT` 免费开源，要求 **`Python >= 3.10`** 并配置可用大模型接口。官方同时支持接入其他兼容接口的模型，但文档注明非原生模型在工具调用细节、结构化输出和用量统计上可能存在差异。
- **能干什么 & 明确干不了什么**：在同一套极简代码里清晰区分了三种动作——普通 Python 函数或 MCP 直接做 `tools`（不互调）、`Agent.as_tool()`（A 请 B 办事但 A 保留最终答复权）、`handoff()`（把当前轮剩余会话交给 B，且可配合 `result.last_agent` 让 B 连续接待后续轮次，支持过滤传给 B 的历史消息）。它本身不捆绑重型数据库持久化工作流引擎。
- **对你的实际用处小结**：Python 业务团队做“单 Agent 调工具 vs. `as_tool` vs. `handoff`”同题对比最干净利落的代码底座。

### 4.8 Google Agent Development Kit (`google/adk-python`)
- **链接与形态**：[github.com/google/adk-python](https://github.com/google/adk-python) ｜ [工作流文档](https://adk.dev/workflows/) ｜ [子代理管理 MCP 工具示例](https://adk.dev/tools-custom/mcp-tools/agent-managed/) · Google 开源的代码优先智能体开发包。
- **目前做到了哪一步**：`22.2k+` Star，最新发布 `v2.14.1`（2026-11-12），持续维护 · `[官方文档、示例代码与仓库核对]`。
- **怎么用起来 & 要花多少钱**：`Apache-2.0` 免费开源，按实际调用的模型接口付费。
- **能干什么 & 明确干不了什么**：提供了非常有代表性的 **“A 调 B + B 调 MCP 工具”组合示例**——普段用 `McpToolset` 配合 `tool_filter` 让单个 Agent 只加载需要的几个工具；当某套外部 MCP 工具过多、直接挂给主 Agent 会干扰判断时，用 `AgentTool` 把专门管这套工具的子 Agent 封装成一个函数给主 Agent 调；同时内置顺序/并行/循环确定性工作流（`SequentialAgent` 等）以及连接远程 A2A 服务的客户端。
- **对你的实际用处小结**：清晰展示了“把底层做成 MCP 工具”和“局部用子 Agent 隔离复杂工具集”并不是非此即彼，而是可以上下叠合使用。

### 4.9 LangChain / LangGraph (`langchain-ai/langgraph`) 与已归档的 `langgraph-supervisor-py`
- **链接与形态**：[github.com/langchain-ai/langgraph](https://github.com/langchain-ai/langgraph) ｜ [固定工作流教程](https://docs.langchain.com/oss/python/langgraph/workflows-agents) ｜ [单 Agent 分阶段接待与转交示例](https://docs.langchain.com/oss/python/langchain/multi-agent/handoffs) ｜ [入口路由分派教程](https://docs.langchain.com/oss/python/langchain/multi-agent/router-knowledge-base) ｜ [按需读业务说明 SQL 教程](https://docs.langchain.com/oss/python/langchain/multi-agent/skills-sql-assistant) ｜ [已归档 `langgraph-supervisor-py`](https://github.com/langchain-ai/langgraph-supervisor-py) · 覆盖从单 Agent 分步控工具到复杂图编排的开源代码框架。
- **目前做到了哪一步**：`langgraph` 主仓已发布 `1.2.22`（2026-11-14，`45.1k+` Star）；独立附属库 **`langgraph-supervisor-py` 最后提交于 2026-07-15，仓库横幅标注于 2026 年 9 月 20 日正式归档（`archived=true`）**（注：其路由分派教程中的 7 个查询工具使用的是演示模拟数据，但控制流代码可直接运行参考） · `[官方文档、教程代码与归档仓库核对]`。
- **怎么用起来 & 要花多少钱**：`MIT` 免费开源，自备 Python 环境与模型额度即可运行。
- **能干什么 & 明确干不了什么**：它最大的实用价值在于把 **“不用 Agent 互调也能解决复杂业务”** 的三种代码写法全给齐了：① 用程序排定顺序/并行/条件分支；② 用入口路由同时询问 GitHub/Notion/Slack 专员再合并答复（专员之间互不调用）；③ 用同一个 Agent 跨轮记录 `current_step` 动态切换提示词与可用工具。真需要主从互调时，官方在归档旧主管库的说明里明确建议直接把子 Agent 写成普通工具调用，以便精确控制传入的上下文。
- **对你的实际用处小结**：当你想把“不互调的分阶段控制”或“带状态保存与人工审批的后台流程”写扎实时的核心参考库。

### 4.10 `CrewAI` (`crewAIInc/crewAI`)、已停更的微软 `AutoGen` (`microsoft/autogen`) 与 `Microsoft Agent Framework`
- **链接与形态**：[github.com/crewAIInc/crewAI](https://github.com/crewAIInc/crewAI) ｜ [github.com/microsoft/autogen](https://github.com/microsoft/autogen) ｜ [Microsoft Learn 群聊编排示例](https://learn.microsoft.com/en-us/agent-framework/workflows/orchestrations/group-chat) ｜ [Elastic 安全团队 PyPI 事件报告](https://www.elastic.co/security-labs/threat-command/we-caught-the-agent-framework-pypi-compromise-six-minutes-after-it-published) · 角色协作与轮流审阅类开源框架。
- **目前做到了哪一步**：`CrewAI` 已发布 `1.15.43`（2026-11-19，`61.0k+` Star，同时提供自由协作 `Crews` 与确定性流程 `Flows`）；`microsoft/autogen`（`61.9k+` Star）在 README 顶部明确声明 **微软已停止维护该项目、不再提供功能与安全修复，不建议用于生产环境**，并指向继任者 `Microsoft Agent Framework` · `[GitHub 仓库、Microsoft Learn 与安全报告核对]`。
- **怎么用起来 & 要花多少钱（含重要风险记录）**：CrewAI 核心库为 `MIT` 开源免费。针对 `Microsoft Agent Framework`，如实记录三项独立核查到的事实：① Microsoft Learn 上的顺序执行与限轮次群聊（撰写者与审阅者轮流发言、上限 5 轮）示例代码及 `microsoft/Agent-Framework-Samples`、`microsoft/agent-framework-go` 仓库在 2026-11-19 均可正常读取；② Elastic 安全团队记录了 PyPI 上的 `agent-framework` `1.26.1` 与 `1.26.2` 两个版本在 2026 年 11 月 17 日发生恶意篡改投毒并随后从 PyPI 移除；③ 2026-11-19 当天访问主仓库 `github.com/microsoft/agent-framework` 返回 `404`（主仓库此刻无法访问的具体原因未见微软公开说明，不作臆测）。
- **对你的实际用处小结**：借微软群聊示例里“由程序锁死轮次做起草—挑刺修改”的思路即可；近期工程选型请避开已停更的 AutoGen，并对 `agent-framework` Python 包严格核对安全版本。

### 4.11 跨服务远程互调标准：`A2A (Agent2Agent)` (`a2aproject/A2A`) 与已并入的 `ACP` (`i-am-bee/acp`)
- **链接与形态**：[github.com/a2aproject/A2A](https://github.com/a2aproject/A2A) ｜ [A2A 与 MCP 官方对比页](https://a2a-protocol.org/latest/topics/a2a-and-mcp/) ｜ [官方 Python SDK (`a2a-python`)](https://github.com/a2aproject/a2a-python) ｜ [官方汇率助手示例](https://github.com/a2aproject/a2a-samples/blob/main/samples/python/agents/langgraph/README.md) ｜ [已归档 `i-am-bee/acp`](https://github.com/i-am-bee/acp) · 跨独立服务或跨机构的远程 Agent 协作标准。
- **目前做到了哪一步**：规范已发布 `v1.0.1`（主仓 `26.5k+` Star），Python SDK（包名 `a2a-sdk`）已发布 `v1.3.1`（要求 `Python >= 3.10`），JavaScript SDK `v1.3.0`、Java SDK `v1.5.1.Final` 均已发布；`i-am-bee/acp` 已归档并写明并入 Linux 基金会下的 A2A · `[官方规范、发布页与示例源码核对]`。
- **怎么用起来 & 要花多少钱**：`Apache-2.0` 免费开源；运行官方 LangGraph 汇率助手示例需 `Python >= 3.12`、可用大模型及汇率接口 Key。
- **能干什么 & 明确干不了什么**：定义了远程 Agent 的能力名片、任务提交、缺少信息时返回 `input_required` 追问补充以及可选的推送通知。官方对比页同样指出，同一个远程服务完全可以把确定性查询做成 MCP 工具，只把需要多轮判断的复杂办理暴露为 A2A 服务。需要注意官方示例把任务状态保存在内存中，生产落地需双方自行实现持久化存储、鉴权与失败恢复。
- **对你的实际用处小结**：当合作方提供的不是普通 API，而是一个需要交互任务状态与补充材料的独立远程 Agent 时再采用。

### 4.12 工程团队文章与对比实验证据汇总
- **链接与形态**：
  1. Cognition：[《Don't Build Multi-Agents》](https://cognition.com/blog/dont-build-multi-agents)（工程实践观点文章）
  2. Anthropic 系列报告：[《Building Effective Agents》](https://www.anthropic.com/research/building-effective-agents) ｜ [《How we built our multi-agent research system》](https://www.anthropic.com/research/multi-agent-research-system) ｜ [《Building a C compiler with a team of parallel Claudes》](https://www.anthropic.com/research/building-c-compiler) ｜ [《Patterns and problems in emerging multi-agent systems》](https://www.anthropic.com/research/multiagent-systems)
  3. 学术对比与失败分析论文：Kim 等 [《Towards a Science of Scaling Agent Systems》(`arXiv:2512.08296v3`)](https://arxiv.org/abs/2512.08296) ｜ Cemri 等 [《Why Do Multi-Agent LLM Systems Fail?》(`arXiv:2503.13657`)](https://arxiv.org/abs/2503.13657)
- **准确证据边界（不夸大为普适铁律）**：
  - **Token 用量观察**：在 Anthropic 披露的线上调研系统数据中，单 Agent 约使用普通聊天 `4 倍` 的 Token，多 Agent 系统约使用普通聊天 `15 倍` 的 Token（实际费用取决于所选模型单价；多项独立搜索并行执行可缩短总耗时，并非多一层就必然更慢）。
  - **不同任务类型的涨跌实验**：Kim 等人在 6 项评测、260 种配置下测得——相对单 Agent，可分头并行的金融分析任务（Finance Agent）在集中协调方案下最高提升 `80.8%`；而必须按严格先后顺序规划的任务（PlanCraft）在各多 Agent 配置下下降约 `39%` 至 `70%`。同篇论文表 5 记录的“错误放大倍数（Error Amplification Factor）”指标为：无协调独立工作 `17.2`、分散协调 `7.8`、有中心协调 `4.4`（注：这是特定实验下的误差传播指标，不等于线上用户收到错误答复的概率）。
  - **失败模式与冲突实验条件**：Cemri 等人统计了 7 种早期多 Agent 框架运行记录中的步骤重复、漏验结果与传话偏离问题；Anthropic 在 2026 年 8 月报告中观察到多个 Agent 互相妨碍的实验，包含了刻意给不同成员设置冲突目标的测试场景，因此不能简单外推为所有多 Agent 都会互相拆台，但它提醒我们在涉及写共享状态时必须明确权限锁与最终裁决人。
- **对你的实际用处小结**：证明“共享底层 Tool 互不调用”与“Agent 互相调用”各有明确实验胜负手——顺序紧耦合选前者，大海捞针式并行阅读选后者。

### 4.13 本次检索范围、双模复核状态与未核查边界说明
- **这次查了哪些地方**：
  1. **主模型跨渠道检索与回源核验（`Gemini Carbon`）**：通过 `search_web`、`gh_scout.py`（12 组子查询 + 20+ 核心仓库元数据核查）、`gh repo view` 与 `last30days`（Hacker News 与 GitHub 近一年讨论线索），核对了 MCP、A2A、主流智能体开发包、可视化工作流与工程论文。
  2. **独立盲搜与交叉复核（`gpt-6.2-astra · ultra` via `@openai/codex-sdk`）**：执行两步实时联网核验（Step 1 无初稿盲搜 `168.8s` / 联网检索 `17` 次；Step 2 对照初稿交叉核验 `583.4s` / 联网检索 `67` 次，合计检索 `84` 次），补齐了“单 Agent 按步骤切换说明与工具”“入口路由分派”“MCP Tasks 异步扩展”“共享任务清单认领（C 编译器实验与 Agent Teams）”等先例，并核正了 `langgraph-supervisor-py` 归档日期（`2026-09-20`）、`ContextForge` 与 `Agentgateway` 的协议转换差异及实验指标精确定义。所有采纳进定稿的新增先例均已由主模型二次回源校验 HTTP `200` 与原始文档。
- **未完成核查或受限项（如实保留边界，故复核状态标为 `部分核查`）**：
  1. `github.com/microsoft/agent-framework` 主仓库及 PyPI 上被移除的 `1.26.1` / `1.26.2` 版本页在核查当日返回 `404`，主仓库暂不可访问的原因未获微软官方说明；
  2. Dify `1.20.0` 已从后端源码核实工具调用关闭人工输入（`allow_human_input=False`），但部分前端目录与旧文档地址受访问限制，前端发布界面的具体勾选限制需以实际安装版本为准；
  3. `Agentgateway` 已核实 OpenAPI 与 MCP/A2A 支持，但是否能像 `ContextForge` 一样直接把既有 gRPC 服务自动转为 MCP 工具，本次未找到确认文档；
  4. 本轮核查了公开文档、源码、发布记录与论文，**未在你的真实业务环境里实际部署服务、调用付费大模型或接入你的内部订单接口**——真实账户权限、客户端对新扩展的支持度、业务完成质量、端到端等待时间与账单金额，均需按 3.1 节的“3 个真实业务案例同题对比”实测确认。
