# idea-landscape

Before building or buying software, find out what existing tools can do, what they cost and where you would still need custom work. Ask one question in an AI assistant to get a short recommendation and a research report with sources.

[中文说明](README.md) · [Four studies in Chinese](examples/README.md) · [Tests](https://github.com/a47968207-hash/idea-landscape/actions/workflows/tests.yml)

## Can iPhone recordings become Obsidian notes automatically?

We started from a [previous study of recording devices](https://github.com/a47968207-hash/voice-memory/blob/main/docs/wearable-recorder-vs-phone-memory-pm-brief.md). For new notes, start with Obsidian Voice Capture. Existing Apple Voice Memos require a separate import step. The report compares on-device capture, Shortcuts, subscriptions and desktop processing.

[Brief](examples/04-iphone-obsidian/pm-brief.md) · [Full report](examples/04-iphone-obsidian/full-research.md) · [What changed after independent review](examples/04-iphone-obsidian/review.md)

![The brief, rendered from the published case](assets/report-preview.png)

## Install and try a question

Use Git, Python 3 and an assistant that supports Agent Skills and web search. For Codex, run the commands below.

```bash
git clone https://github.com/a47968207-hash/idea-landscape.git
cd idea-landscape
bash install.sh --target codex
```

Other targets include `claude`, `cursor`, `antigravity` and `opencode`. Open a new session and ask a question like this one.

> Use idea-landscape to find ways to turn iPhone recordings into Obsidian notes. I already have a report in my project docs. Check what still applies and what has changed.

Follow up with a constraint like this one.

> I have 200 Voice Memos in Mandarin and need local transcription on a Mac. How can I test three files and keep my annotations?

The [voice-memory project](https://github.com/a47968207-hash/voice-memory) includes a demo with synthetic speech. Both projects share a maintainer. The study also covers built-in features and alternatives.

## Reuse prior research

```bash
python3 scripts/find_reports.py --root examples iPhone Obsidian
```

Pass one or more `--root` arguments to search local Markdown files or directories. Results contain file names, section titles, line numbers and keyword counts. This command runs offline. Review the material before sharing it with any external service.

## Runtime, optional review and updates

A previous study of team messages took about 15.8 minutes to draft, 14 minutes for independent research and review, and 7.5 minutes for source checks and revisions. Total time was about 37.3 minutes. Timing varies by scope, sources and model.

The default research uses your assistant, which first states its understanding of your core purpose and boundaries for your confirmation before searching. Optional independent review uses an authenticated Codex account and additional quota: Codex first outputs its understanding of the confirmed core purpose and review framework for the primary model to check before running independent search and draft verification. Install Node.js, run `npm install -g @openai/codex @openai/codex-sdk`, then run `codex login`. Choose the review mode for each new study. Web searches send queries to external services. Independent review also uses your question, constraints, draft and selected material.

Running `install.sh` again preserves custom files. Before replacing a changed file, it backs up the previous copy under `${XDG_STATE_HOME:-~/.local/state}/idea-landscape/backups/`. Third-party installers may handle updates differently.

## Development

Run `python3 scripts/doctor.py` to check dependencies and `python3 -m unittest discover -s tests -v` to run tests. The [workflow](SKILL.md) describes source checks and report writing. The [scripts](scripts/) support repository search, page reading, offline report rendering and optional review.

Inspired by [last30days-skill](https://github.com/mvanhorn/last30days-skill). [MIT license](LICENSE)
