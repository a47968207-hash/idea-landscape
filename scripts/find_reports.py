#!/usr/bin/env python3
"""Locate relevant Markdown sections locally, within explicitly selected paths."""
import argparse
import json
from pathlib import Path
import re

HEADING = re.compile(r"^#{1,6}\s+(.+)")
SKIP = {"node_modules", "venv", "__pycache__", "archive_audio", "episodes", "ramblings", "meetings"}


def documents(roots):
    seen = set()
    for root in roots:
        if not root.exists():
            raise FileNotFoundError(str(root))
        if root.is_symlink():
            continue
        stack = [root]
        while stack:
            path = stack.pop()
            if path.is_symlink() or path in seen:
                continue
            seen.add(path)
            if path.is_dir():
                children = (p for p in path.iterdir() if not p.name.startswith(".") and p.name not in SKIP)
                stack.extend(sorted(children, reverse=True))
            elif path.is_file() and path.suffix.lower() == ".md":
                yield path


def search(roots, terms):
    terms = sorted({word.strip().casefold() for word in terms if word.strip()})
    if not terms:
        raise ValueError("请指定检索关键词")
    results = []
    for path in documents(roots):
        title, start, matches = path.stem, 1, set()
        with path.open(encoding="utf-8", errors="replace") as stream:
            for number, line in enumerate(stream, 1):
                heading = HEADING.match(line)
                if heading:
                    if matches:
                        results.append((len(matches), str(path), start, title))
                    title, start, matches = heading.group(1).strip(), number, set()
                folded = line.casefold()
                matches.update(term for term in terms if term in folded)
        if matches:
            results.append((len(matches), str(path), start, title))
    return sorted(results, key=lambda row: (-row[0], row[1], row[2]))


def main():
    parser = argparse.ArgumentParser(description="在指定的本地 Markdown 文档中查找相关章节")
    parser.add_argument("--root", action="append", type=Path, required=True, help="指定文件或目录，可重复使用")
    parser.add_argument("--limit", type=int, default=10)
    parser.add_argument("terms", nargs="+")
    args = parser.parse_args()
    if args.limit < 1:
        parser.error("--limit 须为正整数")
    try:
        results = search([p.expanduser().absolute() for p in args.root], args.terms)
    except (OSError, ValueError) as error:
        parser.error(str(error))
    print(json.dumps([dict(matches=n, file=f, line=i, heading=t)
                      for n, f, i, t in results[:args.limit]], ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
