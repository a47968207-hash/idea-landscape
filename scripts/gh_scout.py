#!/usr/bin/env python3
"""GitHub Multi-Angle Recall & Observable Metadata Auditor for idea-landscape.

Design guarantees:
1. Observable states only (`describe_activity`): reports `archived`, days since last
   push, or `unknown_push_date`—NEVER infers "mature" or "toy" from star counts.
2. Explicit tri-state query diagnostics: distinguishes `hit`, `empty`, and `failed`
   queries; exits non-zero if all search queries or all repo audits fail; surfaces
   partial failures prominently so silent API errors never masquerade as "no prior art".
3. Recall vs. Deep-Audit separation: keeps ALL recalled candidates (`unaudited_candidates`
   included) visible in both JSON and Markdown output while capping per-repo API calls
   via `--audit-top`, and includes an un-gated `--sort updated` recent channel alongside
   relevance and star-sorted channels so low-star novel approaches are never hidden.
"""

from __future__ import annotations

import argparse
import concurrent.futures
import datetime as dt
import json
import math
import re
import subprocess
import sys
from typing import Any, Dict, List, Optional, Tuple


REPO_SLUG_RE = re.compile(
    r"(?:https?://github\.com/)?([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)(?:\.git|/.*)?$"
)


def parse_slug(raw: str) -> Optional[str]:
    raw = raw.strip()
    m = REPO_SLUG_RE.match(raw)
    if not m:
        return None
    owner, repo = m.group(1), m.group(2)
    if owner.lower() in {"topics", "search", "orgs", "users", "collections", "trending"}:
        return None
    return f"{owner}/{repo}"


def run_gh_json(args: List[str], timeout: int = 20) -> Tuple[Optional[Any], Optional[str]]:
    try:
        proc = subprocess.run(
            ["gh", *args],
            capture_output=True,
            text=True,
            timeout=timeout,
        )
    except FileNotFoundError:
        return None, "gh CLI not found on PATH"
    except subprocess.TimeoutExpired:
        return None, f"gh command timed out after {timeout}s"

    if proc.returncode != 0:
        err = (proc.stderr or proc.stdout or "").strip().splitlines()
        return None, err[0] if err else f"gh exited with {proc.returncode}"

    try:
        return json.loads(proc.stdout), None
    except json.JSONDecodeError as exc:
        return None, f"invalid JSON from gh: {exc}"


def describe_activity(
    archived: bool,
    pushed_at: Optional[str],
    now: dt.datetime,
) -> Tuple[str, str, Optional[int]]:
    """Return purely observable repository activity state (code, label, days_since_push).

    Never uses star count or infers project maturity/quality.
    """
    days_since_push: Optional[int] = None
    if pushed_at:
        try:
            pushed_dt = dt.datetime.fromisoformat(pushed_at.replace("Z", "+00:00"))
            days_since_push = max(0, (now - pushed_dt).days)
        except ValueError:
            days_since_push = None

    if archived:
        suffix = f" ({days_since_push}天前最后提交)" if days_since_push is not None else ""
        return "archived", f"🛑 已归档{suffix}", days_since_push
    if days_since_push is None:
        return "unknown_push_date", "❓ 更新时间未知", None
    if days_since_push <= 180:
        return "recent_push", f"🟢 近期有提交 ({days_since_push}天前)", days_since_push
    if days_since_push <= 540:
        return "moderate_idle", f"🟡 180~540天内有提交 ({days_since_push}天前)", days_since_push
    return "long_idle", f"⏸️ 较长时间无提交 ({days_since_push}天前)", days_since_push


def fetch_repo_detail(slug: str, now: dt.datetime) -> Dict[str, Any]:
    fields = (
        "nameWithOwner,description,url,stargazerCount,forkCount,"
        "isArchived,pushedAt,createdAt,licenseInfo,latestRelease,repositoryTopics"
    )
    data, err = run_gh_json(["repo", "view", slug, "--json", fields], timeout=15)
    if err or not isinstance(data, dict):
        return {
            "repo": slug,
            "audit_ok": False,
            "error": err or "unknown error",
        }

    archived = bool(data.get("isArchived"))
    stars = int(data.get("stargazerCount") or 0)
    pushed_at = data.get("pushedAt")
    activity_code, activity_label, days_since_push = describe_activity(archived, pushed_at, now)

    lic = data.get("licenseInfo") or {}
    license_key = lic.get("spdxId") or lic.get("key") or "Unknown"
    if license_key == "NOASSERTION":
        license_key = lic.get("name") or "Custom/Unspecified"

    rel = data.get("latestRelease") or {}
    latest_release = None
    if rel.get("tagName"):
        pub = (rel.get("publishedAt") or "")[:10]
        latest_release = f"{rel['tagName']} ({pub})" if pub else rel["tagName"]

    topics_raw = data.get("repositoryTopics") or []
    topics = [t.get("name") for t in topics_raw if isinstance(t, dict) and t.get("name")]

    return {
        "repo": data.get("nameWithOwner") or slug,
        "audit_ok": True,
        "url": data.get("url") or f"https://github.com/{slug}",
        "stars": stars,
        "forks": int(data.get("forkCount") or 0),
        "archived": archived,
        "pushed_at": (pushed_at or "")[:10] or "unknown",
        "created_at": (data.get("createdAt") or "")[:10] or "unknown",
        "days_since_push": days_since_push,
        "activity_state": activity_code,
        "activity_label": activity_label,
        "license": license_key,
        "latest_release": latest_release or "-",
        "topics": topics[:6],
        "description": (data.get("description") or "").strip(),
        "metadata_scope_note": "metadata_only (check README/docs/releases to verify features & runnability)",
    }


def search_single_query(
    effective_query: str,
    base_angle: str,
    channel_label: str,
    sort: Optional[str],
    limit: int,
) -> Dict[str, Any]:
    fields = "fullName,description,stargazersCount,updatedAt,pushedAt,isArchived,url"
    args = [
        "search",
        "repos",
        effective_query,
        "--limit",
        str(limit),
        "--json",
        fields,
    ]
    if sort:
        args.extend(["--sort", sort, "--order", "desc"])

    data, err = run_gh_json(args, timeout=20)
    if err is not None:
        return {
            "status": "failed",
            "base_angle": base_angle,
            "channel": channel_label,
            "effective_query": effective_query,
            "sort": sort or "best-match",
            "count": 0,
            "error": err,
            "items": [],
        }
    if not isinstance(data, list):
        return {
            "status": "failed",
            "base_angle": base_angle,
            "channel": channel_label,
            "effective_query": effective_query,
            "sort": sort or "best-match",
            "count": 0,
            "error": "unexpected non-list payload from gh search",
            "items": [],
        }

    return {
        "status": "hit" if len(data) > 0 else "empty",
        "base_angle": base_angle,
        "channel": channel_label,
        "effective_query": effective_query,
        "sort": sort or "best-match",
        "count": len(data),
        "error": None,
        "items": data,
    }


def build_light_candidate(
    item: Dict[str, Any],
    matched_angles: List[str],
    matched_channels: List[str],
    now: dt.datetime,
) -> Dict[str, Any]:
    full_name = item.get("fullName") or ""
    archived = bool(item.get("isArchived"))
    pushed_at = item.get("pushedAt")
    activity_code, activity_label, days_since_push = describe_activity(archived, pushed_at, now)
    return {
        "repo": full_name,
        "url": item.get("url") or f"https://github.com/{full_name}",
        "stars": int(item.get("stargazersCount") or 0),
        "archived": archived,
        "pushed_at": (pushed_at or "")[:10] or "unknown",
        "days_since_push": days_since_push,
        "activity_state": activity_code,
        "activity_label": activity_label,
        "matched_queries": matched_angles,
        "matched_channels": matched_channels,
        "description": (item.get("description") or "").strip(),
        "deep_audited": False,
    }


def cmd_audit(slugs_raw: List[str], as_json: bool) -> int:
    seen = set()
    slugs: List[str] = []
    for item in slugs_raw:
        slug = parse_slug(item)
        if slug and slug.lower() not in seen:
            seen.add(slug.lower())
            slugs.append(slug)

    if not slugs:
        print("No valid owner/repo slugs provided.", file=sys.stderr)
        return 1

    now = dt.datetime.now(dt.timezone.utc)
    results: List[Dict[str, Any]] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=min(8, len(slugs))) as pool:
        future_map = {pool.submit(fetch_repo_detail, s, now): s for s in slugs}
        for fut in concurrent.futures.as_completed(future_map):
            results.append(fut.result())

    order = {s.lower(): idx for idx, s in enumerate(slugs)}
    results.sort(key=lambda r: order.get(str(r.get("repo", "")).lower(), 999))

    succeeded = sum(1 for r in results if r.get("audit_ok"))
    failed = len(results) - succeeded

    if as_json:
        payload = {
            "coverage": {
                "requested": len(results),
                "succeeded": succeeded,
                "failed": failed,
                "complete": failed == 0,
                "note": "Repo metadata only; inspect README/docs/releases to confirm feature fit and runnability.",
            },
            "results": results,
        }
        print(json.dumps(payload, ensure_ascii=False, indent=2))
        return 2 if succeeded == 0 else 0

    if failed > 0:
        print(f"> ⚠️ **审计覆盖不完整**：请求 {len(results)} 个仓库，成功 {succeeded} 个，失败 {failed} 个。\n")

    print("| Repo | Stars | Observable Activity | Last Push | Created | Latest Release | License | Summary |")
    print("| :--- | ---: | :--- | :--- | :--- | :--- | :--- | :--- |")
    for r in results:
        if not r.get("audit_ok"):
            err_txt = str(r.get("error") or "unknown error").replace("|", "\\|")
            print(f"| `{r['repo']}` | - | ❌ 审计失败: {err_txt} | - | - | - | - | - |")
            continue
        desc = (r["description"] or "").replace("|", "\\|").replace("\n", " ")
        if len(desc) > 90:
            desc = desc[:87] + "..."
        print(
            f"| [{r['repo']}]({r['url']}) | {r['stars']:,} | {r['activity_label']} | "
            f"{r['pushed_at']} | {r['created_at']} | {r['latest_release']} | "
            f"`{r['license']}` | {desc} |"
        )

    return 2 if succeeded == 0 else 0


def cmd_search(
    queries: List[str],
    per_query: int,
    audit_top: int,
    include_recent: bool,
    as_json: bool,
) -> int:
    now = dt.datetime.now(dt.timezone.utc)
    recent_cutoff = (now - dt.timedelta(days=180)).strftime("%Y-%m-%d")

    # (effective_query, base_angle, channel_label, sort_field_or_None)
    tasks: List[Tuple[str, str, str, Optional[str]]] = []
    clean_queries = [q.strip() for q in queries if q.strip()]
    if not clean_queries:
        print("No queries provided.", file=sys.stderr)
        return 1

    for q in clean_queries:
        tasks.append((q, q, "best-match", None))
        tasks.append((q, q, "all-time-stars", "stars"))
        if include_recent:
            # Rising recent projects with early traction
            tasks.append((f"{q} pushed:>={recent_cutoff} stars:>=10", q, "recent-traction", "stars"))
            # Un-gated latest updates so brand-new / low-star novel ideas are never filtered out
            tasks.append((f"{q} pushed:>={recent_cutoff}", q, "recent-updated-no-star-gate", "updated"))

    diagnostics: List[Dict[str, Any]] = []
    pooled: Dict[str, Dict[str, Any]] = {}
    matched_angles: Dict[str, List[str]] = {}
    matched_channels: Dict[str, List[str]] = {}

    with concurrent.futures.ThreadPoolExecutor(max_workers=min(8, len(tasks))) as pool:
        fut_map = {
            pool.submit(search_single_query, eff_q, base_q, ch_label, sort, per_query): idx
            for idx, (eff_q, base_q, ch_label, sort) in enumerate(tasks)
        }
        raw_task_results: List[Tuple[int, Dict[str, Any]]] = []
        for fut in concurrent.futures.as_completed(fut_map):
            idx = fut_map[fut]
            raw_task_results.append((idx, fut.result()))

    raw_task_results.sort(key=lambda pair: pair[0])

    for _, res in raw_task_results:
        diagnostics.append(
            {
                "base_angle": res["base_angle"],
                "channel": res["channel"],
                "effective_query": res["effective_query"],
                "sort": res["sort"],
                "status": res["status"],
                "count": res["count"],
                "error": res["error"],
            }
        )
        for item in res["items"]:
            full_name = item.get("fullName")
            if not full_name:
                continue
            key = full_name.lower()
            matched_angles.setdefault(key, [])
            if res["base_angle"] not in matched_angles[key]:
                matched_angles[key].append(res["base_angle"])
            matched_channels.setdefault(key, [])
            if res["channel"] not in matched_channels[key]:
                matched_channels[key].append(res["channel"])
            if key not in pooled:
                pooled[key] = item

    hit_count = sum(1 for d in diagnostics if d["status"] == "hit")
    empty_count = sum(1 for d in diagnostics if d["status"] == "empty")
    failed_count = sum(1 for d in diagnostics if d["status"] == "failed")
    succeeded_queries = hit_count + empty_count

    # Priority ordering ONLY decides which subset receives the extra per-repo `gh repo view`
    # API budget (`audit_top`). Remaining recalled items are NEVER discarded.
    def audit_priority(item: Dict[str, Any]) -> float:
        key = item["fullName"].lower()
        angle_hits = len(matched_angles.get(key, []))
        stars = max(0, int(item.get("stargazersCount") or 0))
        archived_offset = -1.0 if item.get("isArchived") else 0.0
        return angle_hits * 2.5 + math.log10(stars + 1) + archived_offset

    ranked_raw = sorted(pooled.values(), key=audit_priority, reverse=True)

    top_items = ranked_raw[: max(0, audit_top)]
    rest_items = ranked_raw[max(0, audit_top) :]

    audited: List[Dict[str, Any]] = []
    if top_items:
        with concurrent.futures.ThreadPoolExecutor(max_workers=min(8, len(top_items))) as pool:
            fmap = {pool.submit(fetch_repo_detail, item["fullName"], now): item for item in top_items}
            for fut in concurrent.futures.as_completed(fmap):
                src_item = fmap[fut]
                res = fut.result()
                key = src_item["fullName"].lower()
                res["matched_queries"] = matched_angles.get(key, [])
                res["matched_channels"] = matched_channels.get(key, [])
                res["deep_audited"] = bool(res.get("audit_ok"))
                if not res.get("audit_ok"):
                    # Preserve search-level summary fields even when deep `repo view` fails
                    fallback = build_light_candidate(
                        src_item,
                        matched_angles.get(key, []),
                        matched_channels.get(key, []),
                        now,
                    )
                    fallback["audit_ok"] = False
                    fallback["error"] = res.get("error")
                    res = fallback
                audited.append(res)

    top_order = {item["fullName"].lower(): i for i, item in enumerate(top_items)}
    audited.sort(key=lambda r: top_order.get(str(r.get("repo", "")).lower(), 999))

    unaudited = [
        build_light_candidate(
            item,
            matched_angles.get(item["fullName"].lower(), []),
            matched_channels.get(item["fullName"].lower(), []),
            now,
        )
        for item in rest_items
    ]

    audit_ok_count = sum(1 for r in audited if r.get("audit_ok"))
    audit_failures = len(audited) - audit_ok_count

    if as_json:
        payload = {
            "search_coverage": {
                "total_subqueries": len(diagnostics),
                "succeeded_with_hits": hit_count,
                "succeeded_empty": empty_count,
                "failed": failed_count,
                "coverage_complete": failed_count == 0 and audit_failures == 0,
                "total_recalled_unique": len(pooled),
                "deep_audit_attempted_count": len(audited),
                "deep_audited_count": audit_ok_count,
                "deep_audit_failed_count": audit_failures,
                "unaudited_retained_count": len(unaudited),
            },
            "query_diagnostics": diagnostics,
            "audited_candidates": audited,
            "unaudited_candidates": unaudited,
        }
        print(json.dumps(payload, ensure_ascii=False, indent=2))
        return 2 if succeeded_queries == 0 else 0

    if succeeded_queries == 0:
        print("❌ **GitHub 检索全部失败（不能据此判断该方向无人探索）**：", file=sys.stderr)
        for d in diagnostics:
            print(
                f"  - `{d['effective_query']}` [{d['channel']}]: {d['error']}",
                file=sys.stderr,
            )
        return 2

    fail_note = f"、深审失败 {audit_failures} 个" if audit_failures > 0 else ""
    print(
        f"GitHub 检索汇总：共执行 {len(diagnostics)} 个子查询（命中 {hit_count} / 空结果 {empty_count} / 失败 {failed_count}），"
        f"去重召回 {len(pooled)} 个仓库（尝试深审 {len(audited)} 个：成功 {audit_ok_count} 个{fail_note}；保留未深审候选 {len(unaudited)} 个）。\n"
    )

    if failed_count > 0 or empty_count > 0:
        print("### 查询通道状态记录")
        for d in diagnostics:
            if d["status"] == "failed":
                print(f"- ❌ **查询失败** `{d['effective_query']}` (`{d['channel']}`): {d['error']}")
            elif d["status"] == "empty":
                print(f"- ⚪ **查询无命中** `{d['effective_query']}` (`{d['channel']}`)")
        print("")

    if audited:
        print("### 已深审候选（仅代表仓库级可观测元数据，不代表已验证功能可用或成熟度）")
        print("| Repo | Stars | Observable Activity | Last Push | Latest Release | License | Matched Angles | Summary |")
        print("| :--- | ---: | :--- | :--- | :--- | :--- | :--- | :--- |")
        for r in audited:
            desc = (r.get("description") or "").replace("|", "\\|").replace("\n", " ")
            if len(desc) > 85:
                desc = desc[:82] + "..."
            angles = ", ".join(r.get("matched_queries") or [])[:45]
            if not r.get("audit_ok"):
                err_txt = str(r.get("error") or "unknown").replace("|", "\\|")
                print(
                    f"| [{r['repo']}]({r['url']}) | {r['stars']:,} | "
                    f"{r['activity_label']} *(深审失败: {err_txt})* | {r['pushed_at']} | - | - | {angles} | {desc} |"
                )
            else:
                print(
                    f"| [{r['repo']}]({r['url']}) | {r['stars']:,} | {r['activity_label']} | "
                    f"{r['pushed_at']} | {r['latest_release']} | `{r['license']}` | {angles} | {desc} |"
                )
        print("")

    if unaudited:
        print(
            f"### 其余已召回候选（共 {len(unaudited)} 个，未做详情深审；请浏览简介判断是否有不同解决机制，必要时调用 `gh_scout.py audit <repo>` 补审）"
        )
        print("| Repo | Stars | Observable Activity | Last Push | Channels | Matched Angles | Summary |")
        print("| :--- | ---: | :--- | :--- | :--- | :--- | :--- |")
        for u in unaudited:
            desc = (u.get("description") or "").replace("|", "\\|").replace("\n", " ")
            if len(desc) > 95:
                desc = desc[:92] + "..."
            angles = ", ".join(u.get("matched_queries") or [])[:40]
            chs = ", ".join(u.get("matched_channels") or [])[:35]
            print(
                f"| [{u['repo']}]({u['url']}) | {u['stars']:,} | {u['activity_label']} | "
                f"{u['pushed_at']} | `{chs}` | {angles} | {desc} |"
            )
        print("")

    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="GitHub multi-angle recall and observable repository metadata auditor."
    )
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_search = sub.add_parser("search", help="Multi-query all-time + recent GitHub repo recall")
    p_search.add_argument("queries", nargs="+", help="Semantic English search queries")
    p_search.add_argument("--per-query", type=int, default=10, help="Results per query per channel")
    p_search.add_argument(
        "--audit-top",
        type=int,
        default=12,
        help="Max unique repos to enrich via `gh repo view` (remaining recalled repos are still output)",
    )
    p_search.add_argument(
        "--stars-only",
        action="store_true",
        help="Skip the two 180-day recent channels",
    )
    p_search.add_argument("--json", action="store_true", help="Emit structured JSON output")

    p_audit = sub.add_parser("audit", help="Batch-audit specific GitHub repo slugs or URLs")
    p_audit.add_argument("repos", nargs="+", help="Repo slugs (owner/repo) or GitHub URLs")
    p_audit.add_argument("--json", action="store_true", help="Emit structured JSON output")

    args = parser.parse_args()
    if args.cmd == "search":
        return cmd_search(
            queries=args.queries,
            per_query=args.per_query,
            audit_top=args.audit_top,
            include_recent=not args.stars_only,
            as_json=args.json,
        )
    if args.cmd == "audit":
        return cmd_audit(slugs_raw=args.repos, as_json=args.json)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
