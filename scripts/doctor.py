#!/usr/bin/env python3
"""Environment readiness health check for `idea-landscape` (zero external dependencies)."""

from __future__ import annotations

import json
import os
import pathlib
import shutil
import subprocess
import sys


def run_quiet(cmd: list[str], timeout: int = 8) -> tuple[int, str, str]:
    try:
        proc = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return proc.returncode, proc.stdout.strip(), proc.stderr.strip()
    except Exception as exc:
        return 1, "", str(exc)


def main() -> int:
    skill_dir = pathlib.Path(__file__).resolve().parent.parent
    print("============================================================")
    print("  idea-landscape · 环境就绪自检 (Environment Doctor)")
    print("============================================================")
    print(f"Skill 目录: {skill_dir}\n")

    # 1. Core Python (Required) & Built-in Clean Fetcher
    py_ver = f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}"
    py_ok = sys.version_info >= (3, 8)
    print(
        f"[{'✅ 已就绪' if py_ok else '❌ 需升级'}] 基础运行环境 Python 3.8+ : 当前 {py_ver}"
    )
    clean_fetch_script = skill_dir / "scripts" / "clean_fetch.py"
    demo_assets_script = skill_dir / "scripts" / "fetch_demo_assets.py"
    if clean_fetch_script.exists():
        print(
            "[✅ 已就绪] 网页去噪选段与续读 (clean_fetch) : 纯标准库内置（原站 Markdown 直读 + 本地去菜单 + 关键词/续读选段）"
        )
    if demo_assets_script.exists():
        print(
            "[✅ 已就绪] 真实演示图与直达链提取 (demo_ui) : 纯标准库内置（官网/README 真实界面截图与 GIF 提取校验）"
        )

    # 2. GitHub CLI (Recommended for Channel B)
    gh_bin = shutil.which("gh")
    if not gh_bin:
        print(
            "[⚪ 可选未装] GitHub 多路搜索与状态体检 (gh) : 未检测到 `gh` CLI（未装时将自动退回网页搜索；如需开启请装 GitHub CLI 并执行 `gh auth login`）"
        )
    else:
        code, _, _ = run_quiet([gh_bin, "auth", "status"])
        if code != 0:
            # Fallback to local keyring token check when api.github.com is transiently unreachable
            t_code, t_out, _ = run_quiet([gh_bin, "auth", "token"], timeout=4)
            if t_code == 0 and t_out:
                code = 0
        if code == 0:
            print("[✅ 已就绪] GitHub 多路搜索与状态体检 (gh) : 已安装并完成认证")
        else:
            print(
                "[⚠️ 待登录] GitHub 多路搜索与状态体检 (gh) : 已安装 `gh`，但尚未登录（执行 `gh auth login` 后即可启用 `gh_scout.py`）"
            )

    # 3. Pandoc (Optional for richer HTML rendering; fallback built-in)
    pandoc_bin = shutil.which("pandoc")
    if pandoc_bin:
        _, out, _ = run_quiet([pandoc_bin, "--version"])
        first_line = out.splitlines()[0] if out else "pandoc"
        print(f"[✅ 已就绪] 双页 HTML 增强排版 (pandoc)    : {first_line}")
    else:
        print(
            "[✅ 内置渲染] 双页 HTML 渲染器               : 未装 `pandoc`，将自动使用脚本内置的纯 Python 渲染器（可选装 `pandoc` 获得更佳表格排版）"
        )

    # 4. Node + @openai/codex-sdk + Auth (Optional for Dual-Model GPT/Codex Audit)
    node_bin = shutil.which("node")
    verify_script = skill_dir / "scripts" / "verify_survey_sdk.mjs"
    if not node_bin:
        print(
            "[⚪ 可选未装] 双模独立盲搜与复核 (Codex SDK) : 未检测到 `node`（仍可完整使用标准单模版）"
        )
    else:
        code, out, err = run_quiet([node_bin, str(verify_script), "--check-env"], timeout=10)
        info = {}
        if out:
            try:
                info = json.loads(out)
            except Exception:
                info = {}
        node_ver = info.get("node_version") or "unknown"
        sdk_ok = bool(info.get("sdk_loadable"))
        auth_ok = bool(info.get("auth_confirmed"))
        model_str = f"{info.get('selected_model', '?')} · {info.get('selected_reasoning_effort', '?')}"

        if code == 0 and sdk_ok and auth_ok:
            print(
                f"[✅ 已就绪] 双模独立盲搜与复核 (Codex SDK) : Node {node_ver} · SDK 可加载 · 认证已确认（默认模型: {model_str}）"
            )
        elif sdk_ok and not auth_ok:
            print(
                f"[⚠️ 待登录] 双模独立盲搜与复核 (Codex SDK) : Node {node_ver} · SDK 已安装，但未确认登录态（{info.get('auth_detail', '请运行 codex login')}；单模版不受影响）"
            )
        elif out or err:
            detail = info.get("sdk_error") or err or "未检测到 `@openai/codex-sdk`"
            print(
                f"[⚪ 可选未装] 双模独立盲搜与复核 (Codex SDK) : Node {node_ver} · {detail}（单模版不受影响；如需开启双模可执行 `npm i -g @openai/codex @openai/codex-sdk && codex login`）"
            )
        else:
            print(
                "[⚪ 可选未装] 双模独立盲搜与复核 (Codex SDK) : 未安装 Codex SDK（日常单模版不受影响）"
            )

    # 5. Optional sibling tools (anysearch / last30days / patent)
    home = pathlib.Path.home()
    anysearch_candidates = [
        skill_dir.parent / "anysearch",
        home / ".gemini" / "config" / "plugins" / "web-search-context" / "skills" / "anysearch",
        home / ".agents" / "skills" / "anysearch",
        home / ".claude" / "skills" / "anysearch",
        home / ".codebuddy" / "skills" / "anysearch",
        home / ".gemini" / "config" / "skills" / "anysearch",
    ]
    anysearch_dir = next(
        (p for p in anysearch_candidates if (p / "scripts" / "anysearch_cli.js").exists() or (p / "scripts" / "anysearch_cli.py").exists()),
        None,
    )
    if anysearch_dir:
        ver = "unknown"
        skill_md = anysearch_dir / "SKILL.md"
        if skill_md.exists():
            for line in skill_md.read_text(encoding="utf-8", errors="ignore").splitlines()[:20]:
                if line.strip().startswith("version:"):
                    ver = line.split(":", 1)[1].strip()
                    break
        has_key = bool(os.environ.get("ANYSEARCH_API_KEY")) or bool(
            (anysearch_dir / ".env").exists()
            and "ANYSEARCH_API_KEY=" in (anysearch_dir / ".env").read_text(encoding="utf-8", errors="ignore")
        )
        key_note = "已配 API Key" if has_key else "匿名模式可用"
        print(
            f"[✅ 已就绪] 并发检索与社媒加速 (anysearch)   : v{ver} · {key_note}（{anysearch_dir}）"
        )
    else:
        print(
            "[⚪ 可选未装] 并发检索与社媒加速 (anysearch)   : 未安装（不影响运行；选装 `anysearch-ai/anysearch-skill` 可加速并发拿原始链接及公众号/知乎/Reddit 检索）"
        )

    sibling_gpt_review_candidates = [
        skill_dir.parent / "gpt-review" / "scripts" / "run_gpt_review.mjs",
        home / ".agents" / "skills" / "gpt-review" / "scripts" / "run_gpt_review.mjs",
        home / ".claude" / "skills" / "gpt-review" / "scripts" / "run_gpt_review.mjs",
        home / ".gemini" / "config" / "skills" / "gpt-review" / "scripts" / "run_gpt_review.mjs",
    ]
    has_gpt_review = any(p.exists() for p in sibling_gpt_review_candidates)
    sibling_l30 = skill_dir.parent / "last30days" / "scripts" / "last30days.py"
    patent_bin = shutil.which("patent")
    extras = []
    if has_gpt_review:
        extras.append("gpt-review(已联动，共享72h网页快照用于方案/代码独立审阅)")
    if sibling_l30.exists():
        extras.append("last30days(已联动)")
    if patent_bin:
        extras.append("patent(已安装)")
    if extras:
        print(f"[✅ 扩展加分] 可选社区/兄弟技能组件          : {', '.join(extras)}")

    print("")
    if not py_ok:
        print("结论: ❌ 当前 Python 版本低于 3.8，请先升级 Python 3.8+ 后再运行内置脚本。")
        return 1

    print("结论: ✅ 核心运行环境已就绪，可直接在你的 AI 工具里用大白话提问启动 `idea-landscape`！")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
