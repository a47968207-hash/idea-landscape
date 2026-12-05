# idea-landscape · Prior-Art Discovery, Industry Research & Build-vs-Buy Decision Skill

> 🌐 **Language**: **[简体中文 (`README.md`)](./README.md)** | **English (`README_EN.md`)**

> **Before writing code, spinning up a project, or paying for SaaS: figure out in plain language what already exists for your real goal, whether the approach you had in mind is already outdated, what you can use off-the-shelf today, and what smart ideas are worth borrowing.**

`idea-landscape` is a cross-platform **Agent Skill** (standard `SKILL.md` layout, compatible with **Claude Code, OpenAI Codex, Cursor, Antigravity, and OpenCode**), deeply rebuilt and expanded from the inspiration of [`mvanhorn/last30days-skill`](https://github.com/mvanhorn/last30days-skill) (MIT). Its core Python helpers rely strictly on the **Python 3.8+ standard library (`zero pip dependencies`)**, optionally pairing with [`anysearch`](https://github.com/anysearch-ai/anysearch-skill) for parallel search and community thread retrieval.

Every run produces **two paired, jargon-free reports** from the same verified evidence base (plus an optional deterministic 1:1 interactive HTML pair with topbar switching, sticky zebra tables, callout cards, and collapsible evidence drawers):

| Deliverable | Role |
| :--- | :--- |
| **1. PM Brief (`*-pm-brief.md` · Read First)** | **3-minute decision read**: top 30-second `[!IMPORTANT]` verdict card + 4-column scannable comparison table + verified UI demo screenshots/GIFs & direct live links + `[!WARNING]` pitfalls + `[!TIP]` 10-minute litmus test |
| **2. Full Research (`*-full-research.md` · Reference)** | **Complete evidence base**: explicit `YYYY-MM` dates on every feature/release, compact 5-column candidate matrix, pricing/paywall boundaries, runtime prerequisites, primary source URLs, and search coverage notes |

---

## ⚠️ Model Requirements & Default Tested Setup

The quality ceiling of `idea-landscape` depends heavily on whether your **Primary Model (Main Model)** can accurately unbundle implicit user intent from literal buzzwords:

- **Author's Default Daily Setup**:
  - **Primary Model**: **`Gemini Carbon`** in `Antigravity` (intent unbundling, multi-channel recall, primary-doc verification, single-path value judgment, anti-derailment synthesis, and plain-language report writing);
  - **Optional Stage-2 Blind Scout & Auditor**: **`GPT-6.2-Astra`** (`max` true single-agent reasoning effort) via `@openai/codex-sdk` in an isolated clean-room `CODEX_HOME`, paired with [`anysearch`](https://github.com/anysearch-ai/anysearch-skill).
  - *Note: Other models have not been end-to-end benchmarked by the author.*
- **Recommended Primary Models**:
  - ✅ **Google / Antigravity**: **`Gemini Carbon`** (primary tested configuration);
  - ✅ **Claude Ecosystem (Claude Code / Cursor)**: **`Claude Opus`** and **`Claude Fable`** only (lightweight/mid-tier models are not recommended for the primary orchestrator role);
  - 🚫 **OpenAI Models Are Strongly Discouraged as the Primary Model**: In practice, OpenAI models tend to over-index on engineering/code-building over ready-made product features, drift across literal keyword matches, propose maintaining multiple parallel APIs instead of one simple path, and produce terse, jargon-heavy prose. Use OpenAI models (e.g., `GPT-6.2-Astra · max`) strictly as the **optional Stage-2 fact/paywall reviewer**, never as the primary author.

---

## 1. Six Pain Points Solved

1. **Outdated-Framing Trap**: Unbundles your *true underlying goal* from *outdated buzzwords* in your prompt (e.g., calling out when a 2024 workflow pattern has been superseded in 2026 instead of compiling obsolete repos).
2. **GitHub-Only Tunnel Vision**: Searches built-in features of everyday software (Notion, Slack, Feishu/Lark, DingTalk, browser extensions, SaaS) alongside GitHub repositories and workflows.
3. **Stale High-Star Repos & Hidden Paywalls**: Audits `archived` status, commit recency, explicit `YYYY-MM` timelines, enterprise-tier paywalls, and real product UI screenshots/GIFs (never AI-generated mockups).
4. **Multi-Pipeline Over-Engineering**: Enforces a **Single-Simple-Path Priority** plus a **10-Minute Minimal Litmus Test** instead of advising teams to maintain 3–4 parallel integrations.
5. **Silent Reviewer Drift in Dual-Model Runs**: Locks a pre-audit baseline (`meta.preAuditDraftBaseline`) before merging Codex feedback through 4 anti-derailment firewalls, and **mandates an explicit chat disclosure** detailing whether Codex changed the primary model's conclusions—covering both positive fixes and potential engineering/conservative bias.
6. **Unreadable Walls of Jargon**: Enforces a 5-piece scannable layout (`top 30s verdict card` + `≤4-col short tables` + `≤3–4 line paragraphs with bold conclusion lead-ins` + `semantic callouts` + `collapsible Section 4 drawers`).

---

## 2. Core Design & 4-Layer Technical Architecture

```mermaid
flowchart LR
    A["🗣️ User Prompt"] --> B["🧠 Orchestrator (SKILL.md)<br/>Goal Unbundling · Arena Lock · 4 Firewalls"]
    B <--> C["🛠️ Zero-Dep Python Stdlib Layer<br/>clean_fetch · gh_scout · fetch_demo_assets<br/>(+ optional anysearch)"]
    B <--> D["🛡️ Clean-Room Reviewer (Optional)<br/>verify_survey_sdk.mjs (@openai/codex-sdk)<br/>Blind Scout + Audit + Baseline Diff"]
    B --> E["📑 Paired Reports & Deterministic HTML<br/>pm-brief.md + full-research.md → render_html_report.py"]
```

| Layer | Files | Stack & Dependencies | Responsibility |
| :--- | :--- | :--- | :--- |
| **1. Orchestration & Guardrails** | `SKILL.md`, `references/*.md` | Cross-host Markdown contract | Unbundles outdated framing, locks usage arena, enforces 4 synthesis firewalls & scannable plain-language templates |
| **2. Discovery & Clean Reading** | `clean_fetch.py`, `gh_scout.py`, `fetch_demo_assets.py` | Python 3.8+ stdlib only (optional `gh` / `anysearch`) | SSRF-hardened web reader stripping 50K-char nav menus with offline `--read-id` continuation; repo health audit; verified UI screenshot/GIF extraction |
| **3. Clean-Room Dual-Model Audit** *(Optional)* | `verify_survey_sdk.mjs` | Node.js + `@openai/codex-sdk` | Isolated `CODEX_HOME` (`[agents].enabled = false` to prevent subagent quota burn), Step-1 blind scout + Step-2 snapshot-backed audit, pre-audit baseline capture |
| **4. Deterministic Paired Renderer** | `render_html_report.py`, `doctor.py` | Python 3.8+ stdlib (optional `pandoc`) | Zero-LLM-rewriting 1:1 HTML pair with topbar switcher, sticky zebra tables, callout cards & collapsible drawers; environment health check |

---

## 3. Quick Installation & Optional `anysearch` Integration

```bash
# Option 1: Clone & auto-install to detected AI coding harnesses
git clone https://github.com/a47968207-hash/idea-landscape.git
cd idea-landscape
bash install.sh   # or: bash install.sh --target claude|codex|cursor|antigravity|opencode|agents

# Option 2: Install via skills CLI
npx skills add a47968207-hash/idea-landscape

# Check environment readiness anytime (zero external pip packages required)
python3 scripts/doctor.py
```

- **Recommended Companion (`anysearch-ai/anysearch-skill`)**: Install into your sibling `skills/` directory (`npx skills add anysearch-ai/anysearch-skill`) for automatic zero-config integration—unlocking 1–2s parallel `batch_search` and direct retrieval across Reddit threads, X, Zhihu, and WeChat articles (supports anonymous access or `ANYSEARCH_API_KEY` in `anysearch/.env`; falls back cleanly to built-in host web search when absent).
- **Bundled End-to-End Showcases ([`examples/`](./examples/README.md))**: Includes 3 complete paired Markdown + HTML + Codex audit archives (*note: captured on earlier `v1.1.0`; `v1.5.5` adds top 30s verdict cards, 4-col brief tables, authentic UI demo extraction, `clean_fetch.py`, clean-room `max` quota protection, and mandatory pre/post Codex bias disclosure*).

---

## 4. Operational & Security Boundaries

- **Local Execution & Zero Telemetry**: Core Python scripts use only the Python 3.8+ standard library and send no telemetry.
- **Network Access**: `clean_fetch.py` and `fetch_demo_assets.py` perform read-only HTTP `GET` requests to public `http(s)` URLs cited during research, blocking loopback, RFC1918/link-local/private IPs, internal hostnames, and hop-by-hop redirects to private addresses; external `r.jina.ai` fallback is disabled by default unless `--allow-jina` is explicitly passed for public pages.
- **Optional Connectors**: `gh_scout.py` uses local `gh` CLI credentials when logged in; optional Stage-2 verification (`verify_survey_sdk.mjs`) runs only after explicit user confirmation in Step 0 and uses the user's own `@openai/codex-sdk` / `codex login` session.
- **Local Writes**: Writes paired report Markdown/HTML files, `./assets/` demo visuals in the current working directory, and user-private (`0700`) temporary snapshots for offline continuation.

---

## 5. Acknowledgments & Why We Rebuilt Beyond `last30days`

Sincere thanks to `@mvanhorn` and **[`mvanhorn/last30days-skill`](https://github.com/mvanhorn/last30days-skill)** (MIT), which inspired our query decomposition and local evidence-archiving philosophy (`idea-landscape` still optionally invokes `last30days` for Hacker News/GitHub discussion pulse when installed).

In controlled zero-context blind benchmarks on prior-art and build-vs-buy tasks, however, standalone `last30days` showed five structural gaps for product/architecture decisions: **(1)** recency-biased GitHub `issues/PR` search missed established 1–2 year-old tools and native built-in features of major apps; **(2)** Algolia `optionalWords` expansion pulled literal noise (e.g. `"good idea"` news threads for `"idea validation"`); **(3)** no screening for `Archived` repos, superseded paradigms, or enterprise paywalls; **(4)** fragile zero-key scraping on gated social platforms (`403`); and **(5)** a flat news-digest format without scannable comparison tables, verified UI demos, single-path build-vs-buy verdicts, or anti-derailment dual-model review. `idea-landscape` was built specifically to close those gaps.

## License

MIT License. See [LICENSE](./LICENSE).
