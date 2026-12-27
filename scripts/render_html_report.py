#!/usr/bin/env python3
"""Deterministic Markdown-to-HTML Long-Form Report Renderer for `idea-landscape`.

Supports both single-report rendering and paired rendering (`--pair <pm_brief.md> <full_research.md>`):
- Renders each Markdown file 1:1 into a clean long-form HTML reading page WITHOUT any LLM
  rewriting—preserving 100% of every caveat, condition, and source citation.
- When rendering a pair ("产品经理速读版" + "完整研究版"), injects a topbar edition switcher
  between the two HTML pages and rewrites relative `.md` cross-links (`foo.md#anchor` ->
  `foo.html#anchor`), auto-expanding target `<details>` drawers on hash arrival.
"""

from __future__ import annotations

import argparse
import datetime as dt
import html
import os
import pathlib
import re
import shutil
import subprocess
import sys
from typing import List, Optional, Tuple


HEADING_RE = re.compile(r"<h([1-4])(?:\s+[^>]*)?>(.*?)</h\1>", re.DOTALL | re.IGNORECASE)
TAG_STRIP_RE = re.compile(r"<[^>]+>")
MERMAID_PRE_RE = re.compile(
    r'<pre\s+class="mermaid"[^>]*>\s*<code[^>]*>(.*?)</code>\s*</pre>',
    re.DOTALL | re.IGNORECASE,
)
MERMAID_LANG_PRE_RE = re.compile(
    r'<pre[^>]*>\s*<code\s+class="[^"]*language-mermaid[^"]*"[^>]*>(.*?)</code>\s*</pre>',
    re.DOTALL | re.IGNORECASE,
)


def slugify(text: str, used: set) -> str:
    plain = html.unescape(TAG_STRIP_RE.sub("", text)).strip().lower()
    slug = re.sub(r"[^\w\u4e00-\u9fff-]+", "-", plain).strip("-")
    if not slug:
        slug = "section"
    candidate = slug
    idx = 2
    while candidate in used:
        candidate = f"{slug}-{idx}"
        idx += 1
    used.add(candidate)
    return candidate


def convert_markdown_via_pandoc(md_text: str) -> Optional[str]:
    pandoc_bin = shutil.which("pandoc")
    if not pandoc_bin:
        return None
    proc = subprocess.run(
        [pandoc_bin, "--from=gfm", "--to=html5", "--no-highlight", "--wrap=none"],
        input=md_text,
        capture_output=True,
        text=True,
        timeout=30,
    )
    if proc.returncode != 0:
        return None
    return proc.stdout


def convert_markdown_fallback(md_text: str) -> str:
    """Minimal pure-Python GFM converter used only when `pandoc` is absent."""
    lines = md_text.splitlines()
    out: List[str] = []
    i = 0
    n = len(lines)

    def fmt_inline(s: str) -> str:
        parts = re.split(r"(`[^`]+`)", s)
        rendered: List[str] = []
        for part in parts:
            if part.startswith("`") and part.endswith("`") and len(part) >= 2:
                rendered.append(f"<code>{html.escape(part[1:-1])}</code>")
            else:
                p = html.escape(part, quote=True)
                p = re.sub(
                    r"!\[([^\]]*)\]\(([^)\s]+)\)",
                    r'<img src="\2" alt="\1" loading="lazy" />',
                    p,
                )
                p = re.sub(
                    r"\[([^\]]+)\]\(([^)\s]+)\)",
                    r'<a href="\2">\1</a>',
                    p,
                )
                p = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", p)
                p = re.sub(r"(?<!\*)\*([^*]+)\*(?!\*)", r"<em>\1</em>", p)
                p = p.replace("&lt;br/&gt;", "<br/>").replace("&lt;br&gt;", "<br/>")
                rendered.append(p)
        return "".join(rendered)

    while i < n:
        line = lines[i]
        stripped = line.strip()

        if stripped.startswith("```"):
            lang = stripped[3:].strip().lower()
            i += 1
            buf: List[str] = []
            while i < n and not lines[i].strip().startswith("```"):
                buf.append(lines[i])
                i += 1
            i += 1
            code_escaped = html.escape("\n".join(buf))
            if lang == "mermaid":
                out.append(f'<pre class="mermaid"><code>{code_escaped}</code></pre>')
            else:
                cls = f' class="language-{html.escape(lang)}"' if lang else ""
                out.append(f"<pre><code{cls}>{code_escaped}</code></pre>")
            continue

        if re.match(r"^---+\s*$", stripped):
            out.append("<hr/>")
            i += 1
            continue

        m_h = re.match(r"^(#{1,4})\s+(.*)$", line)
        if m_h:
            lvl = len(m_h.group(1))
            out.append(f"<h{lvl}>{fmt_inline(m_h.group(2).strip())}</h{lvl}>")
            i += 1
            continue

        if "|" in line and i + 1 < n and re.match(r"^\s*\|?[\s:-]+\|[\s|:-]*$", lines[i + 1]):
            headers = [c.strip() for c in line.strip().strip("|").split("|")]
            i += 2
            rows: List[List[str]] = []
            while i < n and "|" in lines[i] and lines[i].strip():
                rows.append([c.strip() for c in lines[i].strip().strip("|").split("|")])
                i += 1
            th_html = "".join(f"<th>{fmt_inline(h)}</th>" for h in headers)
            tr_html = []
            for r in rows:
                tds = "".join(f"<td>{fmt_inline(c)}</td>" for c in r)
                tr_html.append(f"<tr>{tds}</tr>")
            out.append(f"<table><thead><tr>{th_html}</tr></thead><tbody>{''.join(tr_html)}</tbody></table>")
            continue

        if line.lstrip().startswith(">"):
            q_lines: List[str] = []
            while i < n and lines[i].lstrip().startswith(">"):
                q_lines.append(re.sub(r"^\s*>\s?", "", lines[i]))
                i += 1
            out.append(f"<blockquote><p>{'<br/>'.join(fmt_inline(x) for x in q_lines if x.strip())}</p></blockquote>")
            continue

        if re.match(r"^\s*([-*+]|\d+\.)\s+", line):
            ordered = bool(re.match(r"^\s*\d+\.\s+", line))
            tag = "ol" if ordered else "ul"
            items: List[str] = []
            while i < n and re.match(r"^\s*([-*+]|\d+\.)\s+", lines[i]):
                item_parts = [re.sub(r"^\s*([-*+]|\d+\.)\s+", "", lines[i]).strip()]
                i += 1
                while (
                    i < n
                    and lines[i].strip()
                    and re.match(r"^\s{2,}\S", lines[i])
                    and not re.match(r"^\s*([-*+]|\d+\.)\s+", lines[i])
                ):
                    item_parts.append(lines[i].strip())
                    i += 1
                items.append(f"<li>{'<br/>'.join(fmt_inline(p) for p in item_parts)}</li>")
            out.append(f"<{tag}>{''.join(items)}</{tag}>")
            continue

        if stripped.startswith(("<details", "</details>", "<summary", "</summary>")):
            out.append(line)
            i += 1
            continue

        if not stripped:
            i += 1
            continue

        p_lines = [line]
        i += 1
        while (
            i < n
            and lines[i].strip()
            and not lines[i].strip().startswith(("```", "#", ">", "---", "<details", "</details>"))
            and not re.match(r"^\s*([-*+]|\d+\.)\s+", lines[i])
        ):
            p_lines.append(lines[i])
            i += 1
        out.append(f"<p>{' '.join(fmt_inline(x.strip()) for x in p_lines)}</p>")

    return "\n".join(out)


def rewrite_companion_md_links(
    body_html: str,
    companion_md_name: Optional[str],
    companion_html_rel: Optional[str],
) -> str:
    """Rewrite relative links pointing to the companion `.md` file into `.html` links
    so inline '查看完整报告' pointers jump seamlessly between HTML editions.
    """
    if not companion_md_name or not companion_html_rel:
        return body_html

    escaped_md = re.escape(companion_md_name)
    from urllib.parse import quote

    quoted_md = re.escape(quote(companion_md_name))
    pattern = re.compile(
        rf'href="(?:\./)?(?:{escaped_md}|{quoted_md})(#[^"]*)?"',
        re.IGNORECASE,
    )
    return pattern.sub(lambda m: f'href="{companion_html_rel}{m.group(1) or ""}"', body_html)


def upgrade_mermaid_blocks(body_html: str) -> str:
    def _repl(match: re.Match) -> str:
        raw_mermaid = html.unescape(match.group(1)).strip()
        escaped = html.escape(raw_mermaid)
        return (
            '<figure class="landscape-diagram">'
            f'<div class="mermaid">{escaped}</div>'
            "</figure>"
        )

    body_html = MERMAID_PRE_RE.sub(_repl, body_html)
    body_html = MERMAID_LANG_PRE_RE.sub(_repl, body_html)
    return body_html


ALERT_META = {
    "IMPORTANT": ("callout-important", "📌", "核心结论 / 重点提示"),
    "TIP": ("callout-tip", "💡", "实操建议 / 最小试金石"),
    "WARNING": ("callout-warning", "⚠️", "关键限制 / 避坑提醒"),
    "CAUTION": ("callout-caution", "🛑", "高风险警示"),
    "NOTE": ("callout-note", "ℹ️", "背景说明"),
}


def _build_callout_aside(kind: str, rest_html: str, inline_title: str = "") -> str:
    cls, icon, default_label = ALERT_META[kind.upper()]
    rest = rest_html.strip()
    title = inline_title.strip()
    if not title:
        m_bold = re.match(
            r"^(?:<p>\s*)?<strong>([^<]{2,48})</strong>\s*(?:</p>|<br\s*/?>|\n)?\s*",
            rest,
            flags=re.IGNORECASE,
        )
        if m_bold:
            title = html.unescape(m_bold.group(1)).strip()
            had_open_p = rest.lstrip().lower().startswith("<p>")
            closed_p = "</p>" in rest[: m_bold.end()].lower()
            rest = rest[m_bold.end() :].strip()
            if had_open_p and not closed_p and rest and not rest.lstrip().lower().startswith(("<p", "<ul", "<ol")):
                rest = "<p>" + rest
    badge_text = f"{icon} {html.escape(title)}" if title else f"{icon} {default_label}"
    return (
        f'<aside class="callout-card {cls}">'
        f'<div class="callout-badge">{badge_text}</div>'
        f'<div class="callout-body">{rest}</div>'
        f"</aside>"
    )


def upgrade_gfm_alerts(body_html: str) -> str:
    """Convert both Pandoc native GFM alert `<div class="tip">` and Obsidian/fallback `<blockquote>[!TIP]` into semantic callout cards."""
    # 1) Pandoc 3.x native `+alerts` HTML (`<div class="important"><div class="title"><p>Important</p></div>...</div>`)
    body_html = re.sub(
        r'<div class="(important|tip|warning|caution|note)">\s*<div class="title">\s*<p>[^<]*</p>\s*</div>\s*(.*?)\s*</div>',
        lambda m: _build_callout_aside(m.group(1), m.group(2)),
        body_html,
        flags=re.DOTALL | re.IGNORECASE,
    )

    # 2) Obsidian custom-title alerts (`> [!IMPORTANT] Title`) & pure-stdlib fallback blockquotes
    def _bq_repl(match: re.Match) -> str:
        inner = match.group(1).strip()
        m_tag = re.match(
            r"^(?:<p>\s*)?\[!(IMPORTANT|TIP|WARNING|CAUTION|NOTE)\][-+]?[ \t]*([^\n<]*?)\s*(?:</p>|<br\s*/?>|\n|$)\s*",
            inner,
            flags=re.IGNORECASE,
        )
        if not m_tag:
            return match.group(0)
        kind = m_tag.group(1).upper()
        inline_title = html.unescape(m_tag.group(2) or "").strip()
        rest = inner[m_tag.end() :].strip()
        started_with_p = inner.lstrip().lower().startswith("<p>")
        closed_p_in_head = "</p>" in inner[: m_tag.end()].lower()
        if started_with_p and not closed_p_in_head and rest and not rest.lstrip().lower().startswith(("<p", "<ul", "<ol", "<table")):
            rest = "<p>" + rest
        return _build_callout_aside(kind, rest, inline_title=inline_title)

    return re.sub(
        r"<blockquote>\s*(.*?)\s*</blockquote>",
        _bq_repl,
        body_html,
        flags=re.DOTALL | re.IGNORECASE,
    )


def enhance_status_pills(body_html: str) -> str:
    """Style inline adoption/status tags like `🎯 可直接试用` or `🔧 简单配合` into clean rounded pills."""
    pill_map = {
        "🎯": "pill-direct",
        "🟢": "pill-direct",
        "✅": "pill-direct",
        "🔧": "pill-combo",
        "🟡": "pill-combo",
        "🛠️": "pill-custom",
        "🛠": "pill-custom",
        "💡": "pill-ref",
        "⚠️": "pill-warn",
        "🛑": "pill-stop",
    }

    def _pill_repl(m: re.Match) -> str:
        txt = m.group(1).strip()
        for pfx, cls in pill_map.items():
            if txt.startswith(pfx) and len(txt) <= 28:
                return f'<span class="status-pill {cls}">{txt}</span>'
        return m.group(0)

    return re.sub(r"<code>([^<]{2,32})</code>", _pill_repl, body_html)


def enhance_external_links_and_media(body_html: str) -> str:
    """Open external `http(s)://` links in a new tab so direct product/demo clicks keep the report open."""
    def _add_ext_attrs(m: re.Match) -> str:
        before, url, after = m.group(1), m.group(2), m.group(3)
        tag_full = m.group(0)
        if "target=" in tag_full.lower():
            return tag_full
        return f'<a{before}href="{url}" target="_blank" rel="noopener noreferrer" class="ext-link"{after}>'

    body_html = re.sub(
        r'<a(\s+[^>]*?)?href="(https?://[^"]+)"([^>]*)>',
        _add_ext_attrs,
        body_html,
        flags=re.IGNORECASE,
    )
    return body_html


def sync_relative_assets_if_needed(md_path: pathlib.Path, out_path: pathlib.Path, body_html: str) -> None:
    """When `--out-dir` differs from `md_path.parent`, copy rendered `<img src="./assets/...">` files alongside HTML."""
    src_dir = md_path.parent.resolve()
    dst_dir = out_path.parent.resolve()
    if src_dir == dst_dir:
        return
    src_assets_root = (src_dir / "assets").resolve()
    dst_assets_root = (dst_dir / "assets").resolve()
    for m in re.finditer(r'<img\b[^>]*?\bsrc="([^"]+)"', body_html, flags=re.IGNORECASE):
        raw_rel = html.unescape(m.group(1)).strip()
        if raw_rel.startswith(("http://", "https://", "data:", "/", "#")):
            continue
        clean_rel = raw_rel[2:] if raw_rel.startswith("./") else raw_rel
        src_file = (src_dir / clean_rel).resolve()
        dst_file = (dst_dir / clean_rel).resolve()
        try:
            src_file.relative_to(src_assets_root)
            dst_file.relative_to(dst_assets_root)
        except ValueError:
            continue
        if src_file.is_file():
            dst_file.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src_file, dst_file)


def wrap_tables_for_scroll(body_html: str) -> str:
    body_html = re.sub(r"<table(\s[^>]*)?>", r'<div class="table-wrap"><table\1>', body_html)
    body_html = body_html.replace("</table>", "</table></div>")
    return body_html


def inject_heading_ids_and_extract_toc(body_html: str) -> Tuple[str, List[Tuple[int, str, str]], str]:
    used_ids: set = set()
    toc: List[Tuple[int, str, str]] = []
    doc_title = "先验探索与现状综述"

    def _replace_heading(match: re.Match) -> str:
        nonlocal doc_title
        level = int(match.group(1))
        inner = match.group(2).strip()
        plain = html.unescape(TAG_STRIP_RE.sub("", inner)).strip()
        hid = slugify(plain, used_ids)
        if level == 1 and doc_title == "先验探索与现状综述":
            doc_title = plain
        if level in (2, 3):
            toc.append((level, hid, plain))
        return f'<h{level} id="{hid}">{inner}</h{level}>'

    updated = HEADING_RE.sub(_replace_heading, body_html)
    return updated, toc, doc_title


def make_evidence_subsections_collapsible(body_html: str) -> str:
    h2_pattern = re.compile(r'(<h2\s+id="[^"]*">.*?</h2>)', re.DOTALL | re.IGNORECASE)
    parts = h2_pattern.split(body_html)
    if len(parts) < 3:
        return body_html

    rebuilt: List[str] = [parts[0]]
    for idx in range(1, len(parts), 2):
        h2_tag = parts[idx]
        section_body = parts[idx + 1] if idx + 1 < len(parts) else ""
        h2_plain = html.unescape(TAG_STRIP_RE.sub("", h2_tag))
        is_detail_layer = any(
            kw in h2_plain for kw in ("完整项目", "证据详情", "候选详情", "附录", "检索范围")
        )
        if not is_detail_layer or "<h3" not in section_body:
            rebuilt.append(h2_tag)
            rebuilt.append(section_body)
            continue

        h3_pattern = re.compile(r'(<h3\s+id="([^"]*)">(.*?)</h3>)', re.DOTALL | re.IGNORECASE)
        sub_parts = h3_pattern.split(section_body)
        if len(sub_parts) < 5:
            rebuilt.append(h2_tag)
            rebuilt.append(section_body)
            continue

        controls = (
            '<div class="drawer-toolbar">'
            '<span>选择标题可查看详细资料。</span>'
            '<div class="drawer-actions">'
            '<button type="button" onclick="toggleAllDrawers(true)">全部展开</button>'
            '<button type="button" onclick="toggleAllDrawers(false)">全部收起</button>'
            "</div></div>"
        )
        transformed = [sub_parts[0], controls]
        for j in range(1, len(sub_parts), 4):
            h3_id = sub_parts[j + 1]
            h3_inner = sub_parts[j + 2]
            h3_body = sub_parts[j + 3]
            transformed.append(
                f'<details class="evidence-drawer" id="{h3_id}">'
                f"<summary>{h3_inner}</summary>"
                f'<div class="drawer-body">{h3_body}</div>'
                f"</details>"
            )

        rebuilt.append(h2_tag)
        rebuilt.append("\n".join(transformed))

    return "".join(rebuilt)


HTML_TEMPLATE = """<!DOCTYPE html>
<html lang="zh-CN" data-theme="light">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>{title}</title>
  <style>
    :root {{
      --bg: #faf9f6;
      --surface: #ffffff;
      --surface-muted: #f3f2ee;
      --text: #1c1e21;
      --text-secondary: #575b62;
      --border: #e3e1dc;
      --accent: #1d4ed8;
      --accent-soft: #eff6ff;
      --code-bg: #f1f0ec;
      --shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
    }}
    html[data-theme="dark"] {{
      --bg: #121417;
      --surface: #191c20;
      --surface-muted: #21252b;
      --text: #e6e8eb;
      --text-secondary: #9ca3af;
      --border: #2d323a;
      --accent: #60a5fa;
      --accent-soft: rgba(96, 165, 250, 0.12);
      --code-bg: #23272e;
      --shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
    }}
    * {{ box-sizing: border-box; }}
    html {{ scroll-behavior: smooth; }}
    body {{
      margin: 0;
      background: var(--bg);
      color: var(--text);
      font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB",
                   "Noto Sans CJK SC", "Microsoft YaHei", "Segoe UI", sans-serif;
      font-size: 16px;
      line-height: 1.82;
      -webkit-font-smoothing: antialiased;
    }}
    .topbar {{
      position: sticky;
      top: 0;
      z-index: 30;
      background: color-mix(in srgb, var(--bg) 90%, transparent);
      backdrop-filter: blur(10px);
      border-bottom: 1px solid var(--border);
      padding: 10px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 16px;
      flex-wrap: wrap;
      font-size: 13px;
      color: var(--text-secondary);
    }}
    .topbar-meta {{
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }}
    .topbar-right {{
      display: flex;
      align-items: center;
      gap: 10px;
      flex-wrap: wrap;
    }}
    .edition-tabs {{
      display: inline-flex;
      background: var(--surface-muted);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 2px;
      gap: 2px;
    }}
    .edition-tabs a, .edition-tabs span {{
      padding: 4px 11px;
      border-radius: 6px;
      font-size: 12.5px;
      text-decoration: none;
      color: var(--text-secondary);
      font-weight: 500;
    }}
    .edition-tabs span.current {{
      background: var(--surface);
      color: var(--accent);
      box-shadow: var(--shadow);
      font-weight: 600;
    }}
    .edition-tabs a:hover {{
      color: var(--text);
      background: color-mix(in srgb, var(--surface) 60%, transparent);
    }}
    .fidelity-badge {{
      background: var(--accent-soft);
      color: var(--accent);
      border: 1px solid color-mix(in srgb, var(--accent) 28%, transparent);
      padding: 2px 8px;
      border-radius: 999px;
      font-weight: 500;
      font-size: 12px;
    }}
    .topbar button, .drawer-actions button {{
      background: var(--surface);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 6px;
      padding: 4px 10px;
      font-size: 12.5px;
      cursor: pointer;
      transition: border-color 0.15s, background 0.15s;
    }}
    .topbar button:hover, .drawer-actions button:hover {{
      border-color: var(--accent);
      background: var(--surface-muted);
    }}
    .page-shell {{
      max-width: 1200px;
      margin: 0 auto;
      padding: 36px 24px 88px;
      display: grid;
      grid-template-columns: 240px minmax(0, 1fr);
      gap: 48px;
      align-items: start;
    }}
    @media (max-width: 960px) {{
      .page-shell {{
        grid-template-columns: 1fr;
        gap: 24px;
      }}
      .toc-sidebar {{
        position: static !important;
        max-height: none !important;
      }}
    }}
    .toc-sidebar {{
      position: sticky;
      top: 68px;
      max-height: calc(100vh - 96px);
      overflow-y: auto;
      padding-right: 8px;
      font-size: 13.5px;
      border-right: 1px solid var(--border);
    }}
    .toc-title {{
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: var(--text-secondary);
      margin: 0 0 12px;
    }}
    .toc-list {{
      list-style: none;
      padding: 0;
      margin: 0;
    }}
    .toc-list li {{
      margin: 3px 0;
    }}
    .toc-list li.toc-h3 {{
      padding-left: 14px;
      font-size: 12.8px;
    }}
    .toc-list a {{
      display: block;
      padding: 4px 8px;
      border-radius: 5px;
      color: var(--text-secondary);
      text-decoration: none;
      line-height: 1.45;
      transition: color 0.15s, background 0.15s;
    }}
    .toc-list a:hover {{
      color: var(--text);
      background: var(--surface-muted);
    }}
    .toc-list a.active {{
      color: var(--accent);
      background: var(--accent-soft);
      font-weight: 500;
    }}
    main.article-body {{
      max-width: 780px;
      width: 100%;
    }}
    main.article-body > h1:first-child {{
      font-size: 28px;
      line-height: 1.35;
      margin: 0 0 20px;
      letter-spacing: -0.01em;
    }}
    h2 {{
      font-size: 21px;
      line-height: 1.4;
      margin: 42px 0 16px;
      padding-bottom: 8px;
      border-bottom: 1px solid var(--border);
      scroll-margin-top: 74px;
    }}
    h3 {{
      font-size: 17.5px;
      line-height: 1.45;
      margin: 26px 0 10px;
      scroll-margin-top: 74px;
    }}
    h4 {{
      font-size: 15.5px;
      margin: 20px 0 8px;
    }}
    p {{
      margin: 0 0 16px;
    }}
    ul, ol {{
      margin: 0 0 18px;
      padding-left: 22px;
    }}
    li {{
      margin: 6px 0;
    }}
    a {{
      color: var(--accent);
      text-decoration: underline;
      text-underline-offset: 3px;
    }}
    a.ext-link::after {{
      content: " ↗";
      font-size: 0.82em;
      opacity: 0.78;
      text-decoration: none;
      display: inline-block;
    }}
    code {{
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-size: 0.88em;
      background: var(--code-bg);
      padding: 2px 5px;
      border-radius: 4px;
    }}
    pre {{
      background: var(--surface-muted);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 14px 16px;
      overflow-x: auto;
      font-size: 13.5px;
      line-height: 1.6;
      margin: 16px 0 22px;
    }}
    pre code {{
      background: none;
      padding: 0;
    }}
    blockquote, .note, .tip, .important, .warning, .caution {{
      margin: 18px 0 24px;
      padding: 14px 18px;
      background: var(--surface);
      border-left: 3.5px solid var(--accent);
      border-radius: 0 8px 8px 0;
      box-shadow: var(--shadow);
    }}
    blockquote p:last-child, .note p:last-child, .tip p:last-child,
    .important p:last-child, .warning p:last-child {{
      margin-bottom: 0;
    }}
    .note .title, .tip .title, .important .title, .warning .title, .caution .title {{
      font-weight: 600;
      font-size: 13.5px;
      color: var(--accent);
      margin-bottom: 6px;
    }}
    hr {{
      border: 0;
      border-top: 1px solid var(--border);
      margin: 34px 0;
    }}
    figure.landscape-diagram {{
      margin: 22px 0 26px;
      padding: 20px 16px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      box-shadow: var(--shadow);
      overflow-x: auto;
      text-align: center;
    }}
    main.article-body figure:not(.landscape-diagram) {{
      margin: 16px 0 24px;
      padding: 12px;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      box-shadow: var(--shadow);
      text-align: center;
    }}
    main.article-body figure:not(.landscape-diagram) figcaption {{
      margin-top: 8px;
      font-size: 13px;
      line-height: 1.5;
      color: var(--text-secondary);
    }}
    main.article-body img {{
      max-width: 100%;
      max-height: 460px;
      width: auto;
      height: auto;
      object-fit: contain;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--surface);
      box-shadow: var(--shadow);
      display: block;
      margin: 14px auto 8px;
      cursor: zoom-in;
      transition: transform 0.15s ease, box-shadow 0.15s ease;
    }}
    main.article-body img:hover {{
      box-shadow: 0 4px 16px rgba(0, 0, 0, 0.10);
    }}
    main.article-body figure:not(.landscape-diagram) img {{
      margin: 0 auto;
      border: none;
      box-shadow: none;
    }}
    main.article-body p > em:only-child {{
      display: block;
      text-align: center;
      font-style: normal;
      font-size: 13px;
      line-height: 1.55;
      color: var(--text-secondary);
      margin-top: -6px;
      margin-bottom: 18px;
    }}
    .img-lightbox {{
      position: fixed;
      inset: 0;
      z-index: 100;
      background: rgba(15, 18, 22, 0.86);
      backdrop-filter: blur(4px);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 28px;
      cursor: zoom-out;
    }}
    .img-lightbox.open {{
      display: flex;
    }}
    .img-lightbox img {{
      max-width: 94vw;
      max-height: 90vh;
      border-radius: 8px;
      box-shadow: 0 12px 40px rgba(0, 0, 0, 0.45);
      background: #fff;
    }}
    .table-wrap {{
      margin: 18px 0 26px;
      overflow-x: auto;
      max-height: 76vh;
      overflow-y: auto;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      box-shadow: var(--shadow);
    }}
    table {{
      width: 100%;
      border-collapse: collapse;
      font-size: 14px;
      line-height: 1.6;
    }}
    th, td {{
      padding: 10px 13px;
      text-align: left;
      vertical-align: top;
      border-bottom: 1px solid var(--border);
    }}
    td:first-child {{
      min-width: 136px;
      font-weight: 500;
    }}
    th {{
      position: sticky;
      top: 0;
      z-index: 2;
      background: var(--surface-muted);
      font-weight: 600;
      white-space: nowrap;
      box-shadow: inset 0 -1px 0 var(--border);
    }}
    .status-pill {{
      display: inline-block;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 12.5px;
      font-weight: 600;
      line-height: 1.45;
      white-space: nowrap;
      border: 1px solid transparent;
    }}
    .pill-direct {{ background: #ecfdf5; color: #047857; border-color: #a7f3d0; }}
    .pill-combo {{ background: #eff6ff; color: #1d4ed8; border-color: #bfdbfe; }}
    .pill-custom {{ background: #fffbeb; color: #b45309; border-color: #fde68a; }}
    .pill-ref {{ background: #f5f3ff; color: #6d28d9; border-color: #ddd6fe; }}
    .pill-warn {{ background: #fff7ed; color: #c2410c; border-color: #fed7aa; }}
    .pill-stop {{ background: #fef2f2; color: #b91c1c; border-color: #fecaca; }}
    tbody tr:nth-child(even) td {{
      background: rgba(15, 23, 42, 0.018);
    }}
    tbody tr:hover td {{
      background: rgba(29, 78, 216, 0.035);
    }}
    tr:last-child td {{
      border-bottom: none;
    }}
    aside.callout-card {{
      margin: 18px 0 22px;
      padding: 14px 18px;
      border-radius: 10px;
      border: 1px solid var(--border);
      border-left-width: 4px;
      background: var(--surface);
      box-shadow: var(--shadow);
    }}
    aside.callout-card .callout-badge {{
      font-size: 12.5px;
      font-weight: 700;
      letter-spacing: 0.02em;
      margin-bottom: 6px;
    }}
    aside.callout-card .callout-body p:last-child,
    aside.callout-card .callout-body ul:last-child,
    aside.callout-card .callout-body ol:last-child {{
      margin-bottom: 0;
    }}
    aside.callout-important {{
      border-left-color: #4f46e5;
      background: linear-gradient(to right, rgba(79, 70, 229, 0.055), var(--surface) 45%);
    }}
    aside.callout-important .callout-badge {{ color: #4338ca; }}
    aside.callout-tip {{
      border-left-color: #059669;
      background: linear-gradient(to right, rgba(5, 150, 105, 0.055), var(--surface) 45%);
    }}
    aside.callout-tip .callout-badge {{ color: #047857; }}
    aside.callout-warning {{
      border-left-color: #d97706;
      background: linear-gradient(to right, rgba(217, 119, 6, 0.06), var(--surface) 45%);
    }}
    aside.callout-warning .callout-badge {{ color: #b45309; }}
    aside.callout-caution {{
      border-left-color: #dc2626;
      background: linear-gradient(to right, rgba(220, 38, 38, 0.055), var(--surface) 45%);
    }}
    aside.callout-caution .callout-badge {{ color: #b91c1c; }}
    aside.callout-note {{
      border-left-color: #2563eb;
      background: linear-gradient(to right, rgba(37, 99, 235, 0.05), var(--surface) 45%);
    }}
    aside.callout-note .callout-badge {{ color: #1d4ed8; }}
    .drawer-toolbar {{
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
      padding: 10px 14px;
      margin: 12px 0 16px;
      background: var(--surface-muted);
      border-radius: 8px;
      font-size: 13px;
      color: var(--text-secondary);
    }}
    .drawer-actions {{
      display: flex;
      gap: 8px;
    }}
    details.evidence-drawer, main.article-body details {{
      margin: 12px 0;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      box-shadow: var(--shadow);
      scroll-margin-top: 74px;
    }}
    details > summary {{
      padding: 12px 16px;
      font-weight: 600;
      font-size: 15.5px;
      cursor: pointer;
      list-style: none;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }}
    details > summary::-webkit-details-marker {{ display: none; }}
    details > summary::after {{
      content: "展开详情 +";
      font-size: 12px;
      font-weight: 500;
      color: var(--accent);
      flex-shrink: 0;
    }}
    details[open] > summary {{
      border-bottom: 1px solid var(--border);
    }}
    details[open] > summary::after {{
      content: "收起 −";
      color: var(--text-secondary);
    }}
    .drawer-body {{
      padding: 14px 18px 6px;
    }}
    @media print {{
      .topbar, .toc-sidebar, .drawer-toolbar {{ display: none; }}
      .page-shell {{ display: block; padding: 0; }}
      details {{ open: true; }}
    }}
  </style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-meta">
{edition_switcher}
      <span class="fidelity-badge">HTML 阅读版</span>
      <span>原文 <code>{source_name}</code></span>
    </div>
    <div class="topbar-right">
      <span>{generated_at}</span>
      <button type="button" onclick="toggleTheme()" id="theme-btn">切换深色阅读</button>
    </div>
  </header>

  <div class="page-shell">
    <aside class="toc-sidebar" aria-label="目录导航">
      <div class="toc-title">本页目录</div>
      <ul class="toc-list" id="toc-list">
        {toc_items}
      </ul>
    </aside>

    <main class="article-body" id="article-root">
      {body}
    </main>
  </div>

  <div class="img-lightbox" id="img-lightbox" onclick="closeLightbox()" role="dialog" aria-label="放大查看演示截图">
    <img id="img-lightbox-target" src="" alt="" />
  </div>

  <script>
    function closeLightbox() {{
      const box = document.getElementById('img-lightbox');
      box.classList.remove('open');
    }}
    document.addEventListener('keydown', (e) => {{
      if (e.key === 'Escape') closeLightbox();
    }});
    window.addEventListener('DOMContentLoaded', () => {{
      document.querySelectorAll('main.article-body img').forEach((img) => {{
        img.addEventListener('click', (ev) => {{
          ev.stopPropagation();
          const target = document.getElementById('img-lightbox-target');
          target.src = img.currentSrc || img.src;
          target.alt = img.alt || '';
          document.getElementById('img-lightbox').classList.add('open');
        }});
      }});
    }});
    function toggleAllDrawers(openState) {{
      document.querySelectorAll('main.article-body details').forEach((el) => {{
        el.open = openState;
      }});
    }}

    function toggleTheme() {{
      const root = document.documentElement;
      const next = root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      document.getElementById('theme-btn').textContent =
        next === 'dark' ? '切换浅色阅读' : '切换深色阅读';
      if (window.__rerenderMermaid) window.__rerenderMermaid(next);
    }}

    function expandHashTarget() {{
      if (!window.location.hash) return;
      const id = decodeURIComponent(window.location.hash.slice(1));
      const target = document.getElementById(id);
      if (!target) return;
      if (target.tagName.toLowerCase() === 'details') target.open = true;
      const parentDetails = target.closest('details');
      if (parentDetails) parentDetails.open = true;
    }}
    window.addEventListener('DOMContentLoaded', expandHashTarget);
    window.addEventListener('hashchange', expandHashTarget);

    document.querySelectorAll('#toc-list a').forEach((link) => {{
      link.addEventListener('click', () => {{
        const id = decodeURIComponent(link.getAttribute('href').slice(1));
        const target = document.getElementById(id);
        if (!target) return;
        if (target.tagName.toLowerCase() === 'details') target.open = true;
        const parentDetails = target.closest('details');
        if (parentDetails) parentDetails.open = true;
      }});
    }});

    const tocLinks = Array.from(document.querySelectorAll('#toc-list a'));
    const observed = tocLinks
      .map((a) => document.getElementById(decodeURIComponent(a.getAttribute('href').slice(1))))
      .filter(Boolean);

    if ('IntersectionObserver' in window && observed.length > 0) {{
      const spy = new IntersectionObserver(
        (entries) => {{
          entries.forEach((entry) => {{
            if (entry.isIntersecting) {{
              const id = entry.target.id;
              tocLinks.forEach((a) => {{
                a.classList.toggle('active', decodeURIComponent(a.getAttribute('href').slice(1)) === id);
              }});
            }}
          }});
        }},
        {{ rootMargin: '-80px 0px -70% 0px', threshold: 0 }}
      );
      observed.forEach((el) => spy.observe(el));
    }}
  </script>

  <script type="module">
    const diagrams = Array.from(document.querySelectorAll('.mermaid'));
    diagrams.forEach((el) => el.setAttribute('data-raw', el.textContent));

    if (diagrams.length > 0) {{
      try {{
        const mod = await import('https://cdn.jsdelivr.net/npm/mermaid@11/dist/mermaid.esm.min.mjs');
        const mermaid = mod.default;
        const renderAll = async (themeMode) => {{
          mermaid.initialize({{
            startOnLoad: false,
            theme: themeMode === 'dark' ? 'dark' : 'neutral',
            securityLevel: 'strict',
            flowchart: {{ htmlLabels: true, curve: 'basis' }},
          }});
          for (const el of diagrams) {{
            el.removeAttribute('data-processed');
            el.textContent = el.getAttribute('data-raw');
          }}
          await mermaid.run({{ nodes: diagrams }});
        }};
        window.__rerenderMermaid = renderAll;
        await renderAll(document.documentElement.getAttribute('data-theme'));
      }} catch (err) {{
        diagrams.forEach((el) => {{
          el.style.textAlign = 'left';
          el.style.whiteSpace = 'pre';
          el.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
          el.style.fontSize = '13px';
        }});
      }}
    }}
  </script>
</body>
</html>
"""


def build_edition_switcher(
    role: Optional[str],
    companion_html_rel: Optional[str],
) -> str:
    if not role or not companion_html_rel:
        return ""
    safe_rel = html.escape(companion_html_rel)
    if role == "brief":
        return (
            '<nav class="edition-tabs" aria-label="版本切换">'
            '<span class="current">📖 产品经理速读版</span>'
            f'<a href="{safe_rel}">🔬 查看完整研究版 →</a>'
            "</nav>"
        )
    return (
        '<nav class="edition-tabs" aria-label="版本切换">'
        f'<a href="{safe_rel}">← 📖 产品经理速读版</a>'
        '<span class="current">🔬 完整研究版</span>'
        "</nav>"
    )


def render_report(
    md_path: pathlib.Path,
    out_path: pathlib.Path,
    role: Optional[str] = None,
    companion_md_path: Optional[pathlib.Path] = None,
    companion_html_path: Optional[pathlib.Path] = None,
    related_pages=(),
) -> None:
    md_text = md_path.read_text(encoding="utf-8").replace(r"\$", "$")

    raw_html = convert_markdown_via_pandoc(md_text)
    if raw_html is None:
        raw_html = convert_markdown_fallback(md_text)

    companion_rel: Optional[str] = None
    companion_md_name: Optional[str] = None
    if companion_html_path is not None:
        companion_rel = os.path.relpath(companion_html_path, start=out_path.parent)
    if companion_md_path is not None:
        companion_md_name = companion_md_path.name

    body = rewrite_companion_md_links(raw_html, companion_md_name, companion_rel)
    for other_md, other_html in related_pages:
        rel = os.path.relpath(other_html, start=out_path.parent)
        body = rewrite_companion_md_links(body, other_md.name, rel)
    body = upgrade_gfm_alerts(body)
    body = enhance_status_pills(body)
    body = enhance_external_links_and_media(body)
    body = upgrade_mermaid_blocks(body)
    body = wrap_tables_for_scroll(body)
    body, toc, title = inject_heading_ids_and_extract_toc(body)
    body = make_evidence_subsections_collapsible(body)
    sync_relative_assets_if_needed(md_path, out_path, body)

    toc_html_items: List[str] = []
    for level, hid, label in toc:
        cls = "toc-h3" if level == 3 else "toc-h2"
        toc_html_items.append(
            f'<li class="{cls}"><a href="#{html.escape(hid)}">{html.escape(label)}</a></li>'
        )

    final_html = HTML_TEMPLATE.format(
        title=html.escape(title),
        edition_switcher=build_edition_switcher(role, companion_rel),
        source_name=html.escape(md_path.name),
        generated_at=dt.datetime.now().strftime("%Y-%m-%d %H:%M"),
        toc_items="\n        ".join(toc_html_items),
        body=body,
    )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(final_html, encoding="utf-8")


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Render `idea-landscape` Markdown report(s) into faithful long-form HTML reading editions."
    )
    parser.add_argument(
        "input_md",
        nargs="?",
        help="Path to a single Markdown report (omit when using --pair)",
    )
    parser.add_argument(
        "-o",
        "--output",
        help="Output HTML file path for single-file mode (defaults to <input_stem>.html)",
    )
    parser.add_argument(
        "--pair",
        nargs=2,
        metavar=("PM_BRIEF_MD", "FULL_REPORT_MD"),
        help="Render paired PM Brief + Full Research Markdown files with cross-linked edition switchers",
    )
    parser.add_argument(
        "--out-dir",
        help="Optional output directory when using --pair (defaults to each input file's directory)",
    )
    parser.add_argument("--review", help="Render an optional review Markdown file alongside --pair")
    args = parser.parse_args()
    if args.review and not args.pair:
        parser.error("--review requires --pair")

    if args.pair:
        brief_md = pathlib.Path(args.pair[0]).expanduser().resolve()
        full_md = pathlib.Path(args.pair[1]).expanduser().resolve()
        review_md = pathlib.Path(args.review).expanduser().resolve() if args.review else None
        sources = [brief_md, full_md] + ([review_md] if review_md else [])
        if len({p.stem.casefold() for p in sources}) != len(sources):
            parser.error("Each report needs a different file name")
        for p in sources:
            if p.suffix.lower() != ".md":
                parser.error("Report files must use the .md extension")
            if not p.is_file():
                print(f"Error: Markdown file not found: {p}", file=sys.stderr)
                return 1
        out_dir = pathlib.Path(args.out_dir).expanduser().resolve() if args.out_dir else None
        brief_html = (out_dir / brief_md.with_suffix(".html").name) if out_dir else brief_md.with_suffix(".html")
        full_html = (out_dir / full_md.with_suffix(".html").name) if out_dir else full_md.with_suffix(".html")

        related = []
        if review_md:
            review_html = (out_dir or review_md.parent) / review_md.with_suffix(".html").name
            related.append((review_md, review_html))
            render_report(review_md, review_html, related_pages=[(brief_md, brief_html), (full_md, full_html)])

        render_report(
            brief_md,
            brief_html,
            role="brief",
            related_pages=related,
            companion_md_path=full_md,
            companion_html_path=full_html,
        )
        render_report(
            full_md,
            full_html,
            role="full",
            related_pages=related,
            companion_md_path=brief_md,
            companion_html_path=brief_html,
        )
        print(f"Rendered PM Brief HTML (default entry): {brief_html}")
        print(f"Rendered Full Research HTML:            {full_html}")
        return 0

    if not args.input_md:
        parser.print_help()
        return 2

    md_path = pathlib.Path(args.input_md).expanduser().resolve()
    if not md_path.is_file():
        print(f"Error: Markdown file not found: {md_path}", file=sys.stderr)
        return 1

    out_path = (
        pathlib.Path(args.output).expanduser().resolve()
        if args.output
        else md_path.with_suffix(".html")
    )
    render_report(md_path, out_path)
    print(f"Rendered faithful HTML reading report: {out_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
