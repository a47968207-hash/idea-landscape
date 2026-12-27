# idea-landscape · Product Research, Competitor Analysis & Build-vs-Buy Decision Skill

> 🌐 **Language**: **[简体中文 (`README.md`)](./README.md)** | **English (`README_EN.md`)**

> ### Spend 15 minutes checking what already exists before spending two weeks building it yourself.
>
> Describe a product idea or workflow problem in plain language. `idea-landscape` investigates **built-in features of everyday software, existing SaaS products, browser extensions, and open-source projects**—verifying hidden paywalls, permission blockers, and maintenance health—to deliver a clear **Build-vs-Buy research report**.
>
> **Real Stop-Loss Example**: Before spending two weeks building a cross-platform IM message digest tool across Slack, Lark/Feishu, DingTalk, and WeCom, a 15-minute run uncovered existing built-in summaries alongside hard IT-admin approval gates and 7-day token expirations—saving two weeks of wasted engineering.
> 👉 **[Read the Real PM Brief](./examples/01-idea-im-efficiency/pm-brief.md)** ｜ **[Read Full Evidence Report](./examples/01-idea-im-efficiency/full-research.md)** ｜ **[Browse All 3 Real Showcases](./examples/README.md)**

![idea-landscape report output preview](assets/report-preview.svg)

---

## 🚀 1-Minute Quick Start

Compatible with **Claude Code, OpenAI Codex, Cursor, Antigravity, and OpenCode** (standard `SKILL.md` layout; core Python scripts use only the **Python 3.8+ standard library with zero `pip` dependencies**):

```bash
# Option 1: Install via skills CLI
npx skills add a47968207-hash/idea-landscape

# Option 2: Clone & auto-install into detected AI coding clients
git clone https://github.com/a47968207-hash/idea-landscape.git
cd idea-landscape
bash install.sh   # or specify: bash install.sh --target claude|codex|cursor|antigravity|opencode|agents
```

**How to trigger**: Just ask in plain language inside your AI coding tool:
> `Use idea-landscape to research this idea: I want to build [your idea / workflow tool]. Check what built-in software features, existing products, or open-source projects already do this, what their real limits/paywalls are, and whether it's worth building.`

---

## 💡 Product Value: Why Not Just Ask a Standard Chat LLM?

Every run delivers **two paired, jargon-free documents** from the same verified evidence base (plus an optional 1:1 interactive HTML pair with topbar switching and collapsible drawers):
- **PM Brief (`*-pm-brief.md` · 3-minute decision read)**: Top 30-second verdict card + 4-column comparison table + verified product UI screenshots/GIFs & live links + pitfalls + a **10-minute minimal litmus test** before writing code.
- **Full Research (`*-full-research.md` · reference)**: Explicit `YYYY-MM` timelines, full candidate matrix, pricing/paywall tiers, prerequisites, and primary source URLs.

Standard LLM chat and generic Deep Research regularly fall into **6 product-research traps** that `idea-landscape` is built to prevent:
1. **Chasing Outdated Buzzwords**: Separates your underlying goal from outdated buzzwords in your prompt and tags every candidate with explicit `YYYY-MM` dates.
2. **GitHub-Only Tunnel Vision**: Evaluates built-in features of mainstream apps (Notion, Slack, Lark, browser extensions, OS features) alongside SaaS and open-source repos.
3. **Archived High-Star Repos & Hidden Enterprise Paywalls**: Checks repo archive/commit health and primary pricing docs so enterprise-only gates are exposed upfront.
4. **Over-Engineered Multi-API Frankensteins**: Prioritizes one simple primary path plus a **10-minute stop-loss test** instead of advising teams to maintain 3–4 parallel integrations.
5. **Unchecked Reviewer Drift**: Supports optional clean-room dual-model blind scouting and fact auditing while locking your pre-audit draft baseline and explicitly disclosing reviewer bias.
6. **Walls of Jargon**: Enforces scannable tables, bold conclusion lead-ins, and plain business language.

---

## 📂 Real-World Stop-Loss Showcases ([`examples/`](./examples/README.md))

| Original Idea / Dilemma | What `idea-landscape` Uncovered (Outcome) | Report Links |
| :--- | :--- | :--- |
| **1. Build a cross-IM unread `@mention` & todo aggregator** | **Prevented a dead-end build**: Exposed IT-admin app approval gates and 7-day token expiry while mapping built-in AI summaries. | **[PM Brief](./examples/01-idea-im-efficiency/pm-brief.md)** · [Full](./examples/01-idea-im-efficiency/full-research.md) |
| **2. Landscape of podcast/video/meeting-to-notes tools** | **Mapped non-obvious product routes & privacy reality**: Surfaced slide-anchored audio (`RemNote`), click-driven SOP capture (`Trupeer`/`Scribe`), and cloud-transcription trade-offs. | **[PM Brief](./examples/02-industry-audio-to-notes/pm-brief.md)** · [Full](./examples/02-industry-audio-to-notes/full-research.md) |
| **3. Multi-Agent architecture: peer-to-peer calls vs shared read-only tools** | **Clear architecture verdict**: Backed by multi-config benchmarks, defaulted to shared read-only tools over agent-to-agent telephone games. | **[PM Brief](./examples/03-decision-agent-collaboration/pm-brief.md)** · [Full](./examples/03-decision-agent-collaboration/full-research.md) |

*(Acknowledgments: Inspired by [`mvanhorn/last30days-skill`](https://github.com/mvanhorn/last30days-skill) (MIT). While `last30days` excels at tracking 30-day social buzz around trending topics, `idea-landscape` is purpose-built for product discovery, stable mature tool recall, paywall/archive due diligence, and Build-vs-Buy decisions.)*

---

## ⚙️ Recommended Models & Optional `anysearch` Accelerator

- **Primary Model (Orchestrator)**: Works best with strong intent-reasoning models, recommended **`Gemini Carbon`** (author's daily setup in Antigravity) or **`Claude Opus` / `Claude Fable`** (in Claude Code / Cursor). OpenAI models tend to over-index on custom code over ready-made product features when used as the primary author, and are best reserved for the **optional Stage-2 fact/paywall auditor** (`GPT-6.3-Astra` / `GPT-6.2-Astra` via `@openai/codex-sdk`).
- **Optional Companion ([`anysearch-ai/anysearch-skill`](https://github.com/anysearch-ai/anysearch-skill))**: Drop into your sibling `skills/` directory (`npx skills add anysearch-ai/anysearch-skill`) for zero-config parallel `batch_search` and direct Reddit/X/Zhihu/WeChat thread retrieval (`python3 scripts/doctor.py` checks readiness).

---

## 🏗️ 4-Layer Technical Architecture & Security Boundaries

```mermaid
flowchart LR
    A["🗣️ User Prompt"] --> B["🧠 Orchestrator (SKILL.md)<br/>Goal Unbundling · Arena Lock · 4 Firewalls"]
    B <--> C["🛠️ Zero-Dep Python Stdlib Layer<br/>clean_fetch · gh_scout · fetch_demo_assets<br/>(+ optional anysearch)"]
    B <--> D["🛡️ Clean-Room Reviewer (Optional)<br/>verify_survey_sdk.mjs (@openai/codex-sdk)<br/>Blind Scout + Audit + Baseline Diff"]
    B --> E["📑 Paired Reports & Deterministic HTML<br/>pm-brief.md + full-research.md → render_html_report.py"]
```

- **Zero Telemetry, SSR-Aware & Anti-403 Prewarmed Reader**: Core scripts (`clean_fetch.py`, `gh_scout.py`, `fetch_demo_assets.py`, `render_html_report.py`, `doctor.py`) use only Python 3.8+ stdlib, strip 50K-char nav menus and extract SSR JSON payloads (`__NEXT_DATA__` / JSON-LD), block private/loopback IPs, store 72h offline continuation snapshots locally with `0700` permissions, and auto-enrich Stage-2 audits with prewarmed public snapshots, batched `gh api` GraphQL metadata, and verified screenshot provenance.

## License

MIT License. See [LICENSE](./LICENSE).
