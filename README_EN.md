# idea-landscape

**Before you build a product, find out how much of it already exists.** Describe the problem you want to solve. This Agent Skill compares built-in features, commercial tools and open source projects. It tells you what to try first, what requires a paid plan or admin approval and what you might still need to build.

I had set aside two weeks to build a chat assistant across four messaging apps. After a meeting, I would come back to hundreds of unread messages with one question in mind. **Who was still waiting for a reply from me?** After checking what each app could do and what access I would need, I put development on hold to try the features in my most-used app first. [Read the study](examples/01-idea-im-efficiency/pm-brief.md).

I borrowed the idea of searching across several sources from [last30days-skill](https://github.com/mvanhorn/last30days-skill). The result is a short recommendation for making a decision and a full report with costs, limitations and links to sources.

[中文说明](README.md) · [Four studies in Chinese](examples/README.md)

![A real brief comparing ways to send new and existing iPhone recordings to Obsidian](assets/report-preview.png)

Can iPhone recordings become Obsidian notes automatically? [Read the brief](examples/04-iphone-obsidian/pm-brief.md) · [Check the full report and sources](examples/04-iphone-obsidian/full-research.md)

## Install and open a report

Use Git, Bash and Python 3. This example installs the skill for Codex. The last command renders an included study without calling a model.

```bash
git clone https://github.com/a47968207-hash/idea-landscape.git && cd idea-landscape
bash install.sh --target codex
example=examples/04-iphone-obsidian
python3 scripts/render_html_report.py --pair "$example/pm-brief.md" "$example/full-research.md" --review "$example/review.md" --out-dir output
```

Open `output/pm-brief.html` in your browser to switch between the brief, the full report and the review notes. You can replace `codex` with `claude`, `cursor`, `antigravity` or `opencode`.

**Start a study of your own.** Open a new session in an assistant with web search and ask a question like this one.

> Use idea-landscape to help me keep up with a dozen work chats. When I come out of meetings I often forget to reply. Without admin access, which built-in features can show me who is waiting? Can they catch messages I already opened?

The assistant asks you to confirm the goal and constraints and choose whether to use a second model for independent review. A single model is enough to get started.

## Findings that changed a decision

| Original plan | Finding | Next step |
| --- | --- | --- |
| [Combine messages from Feishu, DingTalk, WeCom and Slack](examples/01-idea-im-efficiency/full-research.md) | Mentions, unread messages and messages read but left unanswered are different sets. Cross-platform access requires separate permissions and may cost extra per seat. | Put the two-week build on hold. Try mentions and tasks in one app, then check which replies still slip through. |
| [Send iPhone recordings to Obsidian automatically](examples/04-iphone-obsidian/review.md) | Capturing new thoughts and importing old Voice Memos require different steps. The review also found a setting to check before relying on audio playback. | Try built-in capture for new notes. Test search, playback and annotation preservation on three copies before importing an archive. |

The chat study took about 15.8 minutes for the draft, 14 minutes for independent research and review and 7.5 minutes for source checks and revisions, about 37.3 minutes in total. Timing depends on the question. Verify current pricing and permissions with your own account before buying.

## How it compares with other research tools

| Existing option | When to use it instead | Why idea-landscape exists |
| --- | --- | --- |
| **[last30days-skill](https://github.com/mvanhorn/last30days-skill)** | **Real-time social buzz & sentiment**: pulls recent Reddit, X, YouTube, HN, and Polymarket discussions ranked by engagement | Focused on **build-vs-buy product feasibility**: audits native switches in software you already own, SaaS enterprise paywalls, tenant admin approval gates, and session expiry blockers |
| **ChatGPT / Gemini / Claude Deep Research** | **Broad domain overviews & literature digests** with zero local setup | Counters builder bias by unbundling core goals from outdated buzzwords, checking GitHub repo archival/staleness via API, and prescribing a **10-minute minimal `PoC` falsification test** before coding |
| **[gpt-researcher](https://github.com/assafelovic/gpt-researcher) / [deer-flow](https://github.com/bytedance/deer-flow)** | **Self-hosted multi-agent research web services** | **Python 3.8+ stdlib core with zero `pip` dependencies**: drops straight into `.claude/skills/` or `.codex/skills/` and searches prior local Markdown reports offline |
| **[Superpowers](https://github.com/obra/superpowers)** | **Disciplined software implementation** once you have decided to write code | Acts as the **upstream pre-code brake** so you do not spend two weeks building glue code that an existing toggle solves or enterprise permissions block |

## Questions to try

| Task | Example prompt |
| --- | --- |
| Find an existing tool | I want illustrated notes from lecture recordings and slides. Compare built-in features, plugins and open source tools. Which steps would still be manual? |
| Compare building and buying | We have 20 users. Separate annual subscription fees from setup and maintenance work. List the questions we need to ask vendors when prices are unavailable. |
| Reuse a report | Check which recommendations from my recorder study still apply. Look for updates that could change my decision. |
| Design a small trial | I have 200 Mandarin recordings and need local transcription on a Mac. How can I test three files and check that a second import keeps my annotations? |

The recording case builds on a [study of wearable recorders](https://github.com/a47968207-hash/voice-memory/blob/main/docs/wearable-recorder-vs-phone-memory-pm-brief.md). [Voice Memory](https://github.com/a47968207-hash/voice-memory) includes a synthetic speech demo and a small trial. Both projects share a maintainer. The study also compares built-in features and other tools.

Once a study turns into an implementation spec, PRD or code change, [gpt-review](https://github.com/a47968207-hash/gpt-review) runs an independent model check on your constraints, local files and draft, with an optional offline zero-context reader pass for external docs. Installing both skills on the same machine lets `gpt-review` reuse `clean_fetch.py`'s 72-hour page snapshots automatically.

## Research workflow and tools

```mermaid
flowchart TD
    A["Confirm the goal, constraints and review mode"] --> B["Find relevant sections of existing reports"]
    B --> B2["Classify the task: probe current domain terms for tech tools, or check built-ins and split steps for everyday workflows"]
    B2 --> C["Search product docs, repositories and user feedback"]
    C --> D["Draft a comparison of features, costs and access"]
    D --> E["Verify sources and conditions"]
    A -.-> F["Optional independent search with Codex"]
    F --> G["Compare findings with the draft"]
    D -.-> G
    G --> E
    E --> H["Decision brief and full research report"]
```

| Tool | Role |
| --- | --- |
| Your assistant and [SKILL.md](SKILL.md) | Clarify the question, research and check sources, and write two Markdown documents |
| `find_reports.py` | Search local Markdown offline and return headings, line numbers and keyword counts |
| `gh_scout.py` and `clean_fetch.py` | Find GitHub projects and extract page text |
| `verify_survey_sdk.mjs` | Ask Codex to search independently before comparing findings with the draft |
| `render_html_report.py` | Convert existing reports into linked HTML pages |

## Cost, data and updates

- **Optional review.** The primary model checks how Codex understands the goal and review scope before independent research starts. Review uses additional Codex quota. Install Node.js, run `npm install -g @openai/codex @openai/codex-sdk` and then `codex login`.
- **Data sharing.** Web searches send queries to external services. Independent review also uses your question, constraints, draft and selected material. Remove anything you cannot share before starting.
- **Updates.** Running `install.sh` again preserves custom files. Before replacing a changed file, it backs up the previous copy under `${XDG_STATE_HOME:-~/.local/state}/idea-landscape/backups/`. Third-party installers may handle updates differently.

## Local checks and development

```bash
python3 scripts/doctor.py
python3 scripts/find_reports.py --root examples iPhone Obsidian --limit 2
python3 -m unittest discover -s tests -v
```

Repeat `--root` to search more than one Markdown file or directory. The report search runs offline.

[Workflow](SKILL.md) · [Report templates](references/) · [Scripts](scripts/) · [Tests](https://github.com/a47968207-hash/idea-landscape/actions/workflows/tests.yml) · [MIT license](LICENSE)
