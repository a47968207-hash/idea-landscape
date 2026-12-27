#!/usr/bin/env python3
"""Zero-dependency Product Demo Link & Authentic UI Screenshot Harvester for `idea-landscape`.

Helps populate `2. 已经做到哪一步？` (in PM Brief) and `完整研究版` with:
1. Direct, clickable external touchpoints (Live Playground / Interactive Demo / Official Feature Tour / Repo).
2. Authentic product UI screenshots & animated demo GIFs extracted from official product pages,
   documentation, changelogs, or GitHub READMEs—filtering out badges, tiny icons, logos, and
   tracking pixels, and verifying binary magic bytes (`PNG`, `JPEG`, `GIF`, `WEBP`, `SVG`) on download
   so anti-hotlink HTML error pages are NEVER saved as broken images.

Iron rule: Only harvests real publisher/repo visuals. Never fabricates or AI-generates UI screenshots.
"""

from __future__ import annotations

import argparse
import hashlib
import html.parser
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys
import urllib.parse
from typing import Any, Dict, List, Optional, Tuple

# Reuse SSRF validation & 4-layer proxy/direct/curl auto-heal from sibling `clean_fetch.py`
SCRIPT_DIR = pathlib.Path(__file__).resolve().parent
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import clean_fetch as cf  # noqa: E402


BADGE_AND_NOISE_PATTERNS = [
    re.compile(r"shields\.io", re.I),
    re.compile(r"badge\.fury\.io", re.I),
    re.compile(r"star-history\.com", re.I),
    re.compile(r"trendshift\.io", re.I),
    re.compile(r"pepy\.tech", re.I),
    re.compile(r"codecov\.io", re.I),
    re.compile(r"coveralls\.io", re.I),
    re.compile(r"npmjs\.com", re.I),
    re.compile(r"badgen\.net", re.I),
    re.compile(r"opencollective\.com", re.I),
    re.compile(r"buymeacoffee\.com", re.I),
    re.compile(r"ko-fi\.com", re.I),
    re.compile(r"komarev\.com", re.I),
    re.compile(r"contrib\.rocks", re.I),
    re.compile(r"avatars\.githubusercontent\.com", re.I),
    re.compile(r"/badge\.svg", re.I),
    re.compile(r"/sponsors?/", re.I),
    re.compile(r"(?:^|[/_.-])(favicon|apple-touch-icon|avatar|emoji|pixel|tracking|analytics)(?:[/_.-]|$)", re.I),
]

LOGO_HINT_RE = re.compile(r"(?:^|[/_.-])(logo|brand|wordmark|icon)(?:[/_.-]|$)", re.I)
DEMO_LINK_KEYWORDS_RE = re.compile(
    r"(playground|live[\s_-]*demo|interactive|try[\s_-]*it|try[\s_-]*now|sandbox|preview|"
    r"demo|在线体验|立即体验|在线试用|交互演示|操作演示|预览|示例)",
    re.I,
)
DEMO_MEDIA_KEYWORDS_RE = re.compile(
    r"(demo|screenshot|screen|preview|ui|interface|workflow|dashboard|editor|canvas|chat|"
    r" walkthrough|example|hero|overview|feature|界面|演示|截图|预览|操作|效果)",
    re.I,
)

GITHUB_REPO_RE = re.compile(
    r"^(?:https?://github\.com/)?([A-Za-z0-9_.-]+)/([A-Za-z0-9_.-]+?)(?:\.git|/.*)?$"
)
MD_IMG_RE = re.compile(r"!\[([^\]]*)\]\(([^)\s]+)(?:\s+\"[^\"]*\")?\)")
HTML_IMG_TAG_RE = re.compile(r"<img\b([^>]*?)/?>", re.I | re.S)
HTML_ATTR_RE = re.compile(r'([A-Za-z_:][-A-Za-z0-9_:.]*)\s*=\s*(?:"([^"]*)"|\'([^\']*)\'|([^\s"\'>]+))')
MD_LINK_RE = re.compile(r"(?<!!)\[([^\]]+)\]\((https?://[^)\s]+)\)")


def is_noise_image(url: str, alt: str = "", width: int = 0, height: int = 0) -> bool:
    u = url.strip()
    if not u or u.startswith(("data:", "blob:", "javascript:", "about:")):
        return True
    if (0 < width < 140) or (0 < height < 90):
        return True
    for pat in BADGE_AND_NOISE_PATTERNS:
        if pat.search(u) or (alt and pat.search(alt) and "shields" in u.lower()):
            return True
    lower_path = urllib.parse.urlparse(u).path.lower()
    if lower_path.endswith(".ico"):
        return True
    # Pure SVG logos are usually brand marks rather than product UI screenshots
    if lower_path.endswith(".svg") and (LOGO_HINT_RE.search(lower_path) or LOGO_HINT_RE.search(alt)):
        return True
    if LOGO_HINT_RE.search(lower_path) and not DEMO_MEDIA_KEYWORDS_RE.search(lower_path + " " + alt):
        return True
    return False


def unwrap_nextjs_image_url(img_url: str, page_url: str) -> str:
    """If `img_url` is a `/_next/image?url=...` wrapper, resolve to full absolute URL safely."""
    abs_u = urllib.parse.urljoin(page_url, img_url.strip())
    parsed = urllib.parse.urlparse(abs_u)
    if "/_next/image" in parsed.path:
        qs = dict(urllib.parse.parse_qsl(parsed.query))
        inner = qs.get("url", "")
        if inner:
            return urllib.parse.urljoin(page_url, urllib.parse.unquote(inner))
    return abs_u


def pick_best_from_srcset(srcset: str) -> str:
    best_url = ""
    best_score = -1
    for part in srcset.split(","):
        tokens = part.strip().split()
        if not tokens:
            continue
        u = tokens[0]
        score = 1
        if len(tokens) >= 2:
            desc = tokens[1].lower()
            if desc.endswith("w") and desc[:-1].isdigit():
                score = int(desc[:-1])
            elif desc.endswith("x"):
                try:
                    score = int(float(desc[:-1]) * 1000)
                except ValueError:
                    score = 1
        if score > best_score:
            best_score = score
            best_url = u
    return best_url


def score_media_candidate(url: str, alt: str, context_hint: str, is_og: bool = False) -> int:
    score = 10
    lower_u = url.lower()
    combined = f"{lower_u} {alt} {context_hint}"
    if ".gif" in lower_u:
        score += 35  # Animated product workflow GIFs are gold for `2. 已经做到哪一步？`
    elif any(ext in lower_u for ext in (".webp", ".png", ".jpg", ".jpeg")):
        score += 20
    elif ".svg" in lower_u:
        score -= 10
    if DEMO_MEDIA_KEYWORDS_RE.search(combined):
        score += 25
    if alt and len(alt.strip()) >= 8:
        score += 10
    if is_og:
        score -= 8  # Prefer real in-page UI screenshots over generic OpenGraph banners
    if LOGO_HINT_RE.search(combined):
        score -= 30
    return score


class PageAssetParser(html.parser.HTMLParser):
    """Extracts candidate UI screenshots/GIFs and interactive demo links from an HTML page."""

    def __init__(self, base_url: str) -> None:
        super().__init__(convert_charrefs=True)
        self.base_url = base_url
        self.in_boilerplate = 0
        self.current_heading = ""
        self.in_heading = False
        self.heading_buf: List[str] = []
        self.in_a_href: Optional[str] = None
        self.a_text_buf: List[str] = []
        self.media: List[Dict[str, Any]] = []
        self.links: List[Dict[str, str]] = []
        self.og_images: List[str] = []

    def handle_starttag(self, tag: str, attrs: List[Tuple[str, Optional[str]]]) -> None:
        t = tag.lower()
        amap = {k.lower(): (v or "") for k, v in attrs if k}
        if t in {"nav", "footer"}:
            self.in_boilerplate += 1
        if t in {"h1", "h2", "h3"}:
            self.in_heading = True
            self.heading_buf.clear()
        elif t == "meta":
            prop = (amap.get("property") or amap.get("name") or "").lower()
            content = amap.get("content", "").strip()
            if prop in {"og:image", "twitter:image"} and content:
                self.og_images.append(urllib.parse.urljoin(self.base_url, content))
        elif t == "a":
            href = amap.get("href", "").strip()
            if href and not href.lower().startswith(("javascript:", "mailto:", "#")):
                self.in_a_href = urllib.parse.urljoin(self.base_url, href)
                self.a_text_buf.clear()
        elif t == "img" and self.in_boilerplate == 0:
            raw_src = (
                pick_best_from_srcset(amap.get("srcset", ""))
                or amap.get("src")
                or amap.get("data-src")
                or amap.get("data-lazy-src")
                or ""
            ).strip()
            if not raw_src:
                return
            resolved = unwrap_nextjs_image_url(raw_src, self.base_url)
            alt = re.sub(r"\s+", " ", amap.get("alt", "")).strip()
            w = int(amap["width"]) if amap.get("width", "").isdigit() else 0
            h = int(amap["height"]) if amap.get("height", "").isdigit() else 0
            if not is_noise_image(resolved, alt=alt, width=w, height=h):
                self.media.append(
                    {
                        "url": resolved,
                        "alt": alt,
                        "section": self.current_heading,
                        "kind": "gif" if ".gif" in resolved.lower() else "image",
                        "score": score_media_candidate(resolved, alt, self.current_heading, is_og=False),
                    }
                )
        elif t == "video" and self.in_boilerplate == 0:
            poster = amap.get("poster", "").strip()
            vsrc = amap.get("src", "").strip()
            if poster:
                rp = urllib.parse.urljoin(self.base_url, poster)
                if not is_noise_image(rp):
                    self.media.append(
                        {
                            "url": rp,
                            "alt": "产品演示视频封面截图",
                            "section": self.current_heading,
                            "kind": "video_poster",
                            "score": score_media_candidate(rp, "video demo", self.current_heading) + 5,
                        }
                    )
            if vsrc:
                rv = urllib.parse.urljoin(self.base_url, vsrc)
                self.links.append({"label": f"演示视频 ({self.current_heading or 'Video'})", "url": rv, "kind": "video_demo"})

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t in {"nav", "footer"} and self.in_boilerplate > 0:
            self.in_boilerplate -= 1
        elif t in {"h1", "h2", "h3"} and self.in_heading:
            self.in_heading = False
            self.current_heading = re.sub(r"\s+", " ", "".join(self.heading_buf)).strip()
        elif t == "a" and self.in_a_href:
            label = re.sub(r"\s+", " ", "".join(self.a_text_buf)).strip()
            href = self.in_a_href
            self.in_a_href = None
            if label and DEMO_LINK_KEYWORDS_RE.search(f"{label} {href}"):
                self.links.append({"label": label[:80], "url": href, "kind": "interactive_or_demo"})

    def handle_data(self, data: str) -> None:
        if self.in_heading:
            self.heading_buf.append(data)
        if self.in_a_href:
            self.a_text_buf.append(data)


def resolve_github_readme_media_url(raw_src: str, owner: str, repo: str, branch: str) -> str:
    s = raw_src.strip()
    if s.startswith(("http://", "https://")):
        parsed = urllib.parse.urlparse(s)
        if parsed.hostname and parsed.hostname.lower() == "github.com":
            parts = [p for p in parsed.path.split("/") if p]
            if len(parts) >= 5 and parts[2] in {"blob", "raw"}:
                o, r, _, b = parts[:4]
                rest = "/".join(parts[4:])
                return f"https://raw.githubusercontent.com/{o}/{r}/{b}/{rest}"
        return s
    rel = s.lstrip("./")
    return f"https://raw.githubusercontent.com/{owner}/{repo}/{branch}/{rel}"


def inspect_github_repo(owner: str, repo: str) -> Dict[str, Any]:
    slug = f"{owner}/{repo}"
    repo_url = f"https://github.com/{slug}"
    homepage = ""
    default_branch = "main"
    readme_text = ""

    gh_bin = shutil.which("gh")
    if gh_bin:
        try:
            proc = subprocess.run(
                [gh_bin, "api", f"repos/{slug}"],
                capture_output=True,
                text=True,
                timeout=12,
            )
            if proc.returncode == 0 and proc.stdout.strip():
                meta = json.loads(proc.stdout)
                homepage = (meta.get("homepage") or "").strip()
                default_branch = (meta.get("default_branch") or "main").strip()
        except Exception:
            pass
        try:
            proc_rm = subprocess.run(
                [gh_bin, "api", f"repos/{slug}/readme", "-H", "Accept: application/vnd.github.raw+json"],
                capture_output=True,
                text=True,
                timeout=12,
            )
            if proc_rm.returncode == 0 and proc_rm.stdout.strip():
                readme_text = proc_rm.stdout
        except Exception:
            pass

    if not readme_text:
        for br in ([default_branch, "main", "master"]):
            for fname in ("README.md", "readme.md"):
                raw_u = f"https://raw.githubusercontent.com/{owner}/{repo}/{br}/{fname}"
                res = cf.safe_http_get(raw_u, headers={"User-Agent": cf.USER_AGENT}, timeout=10)
                if res.get("code") == 200 and res.get("text"):
                    default_branch = br
                    readme_text = res["text"]
                    break
            if readme_text:
                break

    direct_links: List[Dict[str, str]] = []
    if homepage and homepage.startswith(("http://", "https://")):
        direct_links.append({"label": "官方主页 / 在线入口", "url": homepage, "kind": "homepage"})
    direct_links.append({"label": f"GitHub 仓库 ({slug})", "url": repo_url, "kind": "repo"})

    seen_links = {d["url"] for d in direct_links}
    for m_lk in MD_LINK_RE.finditer(readme_text):
        lbl, lk_url = m_lk.group(1).strip(), m_lk.group(2).strip()
        if lk_url not in seen_links and DEMO_LINK_KEYWORDS_RE.search(f"{lbl} {lk_url}"):
            seen_links.add(lk_url)
            direct_links.append({"label": lbl[:80], "url": lk_url, "kind": "demo_link"})
            if len(direct_links) >= 6:
                break

    media_candidates: List[Dict[str, Any]] = []
    seen_media: set[str] = set()

    for m_img in MD_IMG_RE.finditer(readme_text):
        alt, src = m_img.group(1).strip(), m_img.group(2).strip()
        full_u = resolve_github_readme_media_url(src, owner, repo, default_branch)
        if full_u not in seen_media and not is_noise_image(full_u, alt=alt):
            seen_media.add(full_u)
            media_candidates.append(
                {
                    "url": full_u,
                    "alt": alt or f"{repo} 演示图",
                    "section": "README",
                    "kind": "gif" if ".gif" in full_u.lower() else "image",
                    "score": score_media_candidate(full_u, alt, "README"),
                }
            )

    for m_tag in HTML_IMG_TAG_RE.finditer(readme_text):
        attr_str = m_tag.group(1)
        amap: Dict[str, str] = {}
        for ma in HTML_ATTR_RE.finditer(attr_str):
            k = ma.group(1).lower()
            v = ma.group(2) or ma.group(3) or ma.group(4) or ""
            amap[k] = v
        src = amap.get("src", "").strip()
        alt = amap.get("alt", "").strip()
        w = int(amap["width"]) if amap.get("width", "").isdigit() else 0
        h = int(amap["height"]) if amap.get("height", "").isdigit() else 0
        if not src:
            continue
        full_u = resolve_github_readme_media_url(src, owner, repo, default_branch)
        if full_u not in seen_media and not is_noise_image(full_u, alt=alt, width=w, height=h):
            seen_media.add(full_u)
            media_candidates.append(
                {
                    "url": full_u,
                    "alt": alt or f"{repo} 界面截图",
                    "section": "README",
                    "kind": "gif" if ".gif" in full_u.lower() else "image",
                    "score": score_media_candidate(full_u, alt, "README"),
                }
            )

    media_candidates.sort(key=lambda x: x["score"], reverse=True)
    return {
        "target": slug,
        "status": "ok" if (readme_text or homepage) else "empty",
        "direct_links": direct_links,
        "media_candidates": media_candidates[:8],
    }


def inspect_web_page(url: str, timeout: int = 15) -> Dict[str, Any]:
    # Request `text/html` explicitly here so `<img src=...>` tags are preserved!
    res = cf.safe_http_get(
        url,
        headers={
            "User-Agent": cf.USER_AGENT,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "zh-CN,zh;q=0.9,en;q=0.8",
        },
        timeout=timeout,
        max_bytes=2_500_000,
    )
    final_url = res.get("final_url") or url
    if res.get("error") or not res.get("text"):
        return {
            "target": url,
            "final_url": final_url,
            "status": "error",
            "error": res.get("error") or "页面读取为空",
            "direct_links": [{"label": "原始链接", "url": final_url, "kind": "page"}],
            "media_candidates": [],
        }

    parser = PageAssetParser(final_url)
    try:
        parser.feed(res["text"])
        parser.close()
    except Exception:
        pass

    seen_links = {final_url}
    direct_links: List[Dict[str, str]] = [{"label": "产品/文档原页面", "url": final_url, "kind": "primary_page"}]
    for lk in parser.links:
        if lk["url"] not in seen_links:
            seen_links.add(lk["url"])
            direct_links.append(lk)
            if len(direct_links) >= 6:
                break

    seen_media: set[str] = set()
    dedup_media: List[Dict[str, Any]] = []
    for m in parser.media:
        if m["url"] not in seen_media:
            seen_media.add(m["url"])
            dedup_media.append(m)
    for og_u in parser.og_images:
        if og_u not in seen_media and not is_noise_image(og_u, alt="og:image"):
            seen_media.add(og_u)
            dedup_media.append(
                {
                    "url": og_u,
                    "alt": "页面官方预览卡 (og:image，仅在无界面实拍图时备用)",
                    "section": "meta",
                    "kind": "og_preview",
                    "score": score_media_candidate(og_u, "", "", is_og=True),
                }
            )

    dedup_media.sort(key=lambda x: x["score"], reverse=True)
    return {
        "target": url,
        "final_url": final_url,
        "status": "ok",
        "direct_links": direct_links,
        "media_candidates": dedup_media[:8],
    }


def detect_image_extension(data: bytes) -> Optional[str]:
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return ".png"
    if data.startswith(b"\xff\xd8\xff"):
        return ".jpg"
    if data.startswith((b"GIF87a", b"GIF89a")):
        return ".gif"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return ".webp"
    return None


def download_verified_image(
    img_url: str,
    out_path: pathlib.Path,
    referer: str = "",
    timeout: int = 18,
    max_bytes: int = 12_000_000,
) -> Tuple[Optional[pathlib.Path], Optional[str]]:
    """Download `img_url` safely with hop-by-hop SSRF checks, auto-healing local proxy issues, and verify raster/GIF magic bytes."""
    try:
        cf.validate_public_url(img_url, resolve_dns=True)
    except cf.UnsafeTargetError as exc:
        return None, str(exc)

    headers = {
        "User-Agent": cf.USER_AGENT,
        "Accept": "image/webp,image/apng,image/png,image/jpeg,image/gif,image/*;q=0.8",
    }
    if referer:
        headers["Referer"] = referer

    raw_bytes: Optional[bytes] = None
    last_err = ""

    import urllib.request

    has_proxy = bool(urllib.request.getproxies())
    for bypass in ([False, True] if has_proxy else [False]):
        handlers: List[Any] = []
        if bypass:
            handlers.append(urllib.request.ProxyHandler({}))
        handlers.append(cf.SafeRedirectHandler(max_redirects=5, resolve_dns=True))
        opener = urllib.request.build_opener(*handlers)
        req = urllib.request.Request(img_url, headers=headers, method="GET")
        try:
            with opener.open(req, timeout=min(timeout, 8) if has_proxy else timeout) as resp:
                fin_u = resp.geturl() or img_url
                cf.validate_public_url(fin_u, resolve_dns=True)
                buf = resp.read(max_bytes + 1)
                if len(buf) > max_bytes:
                    return None, f"图片体积超过上限 ({max_bytes // 1_000_000}MB)，已跳过"
                if detect_image_extension(buf):
                    raw_bytes = buf
                    break
                last_err = "返回内容不是受支持的位图/动图格式（仅收 PNG/JPG/GIF/WebP，已排除 SVG 与防盗链 HTML 页）"
        except cf.UnsafeTargetError as exc:
            return None, str(exc)
        except Exception as exc:
            if isinstance(getattr(exc, "reason", None), cf.UnsafeTargetError):
                return None, str(exc.reason)
            last_err = str(exc)

    if raw_bytes is None:
        curl_bin = shutil.which("curl")
        if curl_bin:
            for bypass in ([False, True] if has_proxy else [False]):
                cur_u = img_url
                hop_ok = True
                for hop in range(6):
                    try:
                        cf.validate_public_url(cur_u, resolve_dns=True)
                    except cf.UnsafeTargetError as exc:
                        return None, str(exc)
                    cmd = [
                        curl_bin,
                        "-sS",
                        "--proto",
                        "=http,https",
                        "--max-time",
                        str(max(8, timeout)),
                        "--max-filesize",
                        str(max_bytes),
                        "-D",
                        "-",
                        "-w",
                        "\n__AGY_IMG_META__:%{http_code}",
                    ]
                    if bypass:
                        cmd.extend(["--noproxy", "*"])
                    for k, v in headers.items():
                        cmd.extend(["-H", f"{k}: {v}"])
                    cmd.append(cur_u)
                    try:
                        proc = subprocess.run(cmd, capture_output=True, timeout=timeout + 3)
                    except Exception as exc:
                        last_err = str(exc)
                        hop_ok = False
                        break
                    out_b = proc.stdout or b""
                    mk = b"\n__AGY_IMG_META__:"
                    mi = out_b.rfind(mk)
                    if mi == -1:
                        hop_ok = False
                        break
                    try:
                        hcode = int(out_b[mi + len(mk) :].decode("ascii", errors="ignore").strip())
                    except ValueError:
                        hcode = 0
                    pay = out_b[:mi]
                    hdr_b = b""
                    body_b = pay
                    if body_b.startswith(b"HTTP/"):
                        sp = body_b.find(b"\r\n\r\n")
                        spl = 4
                        if sp == -1:
                            sp = body_b.find(b"\n\n")
                            spl = 2
                        if sp != -1:
                            hdr_b = body_b[:sp]
                            body_b = body_b[sp + spl :]
                    if hcode in {301, 302, 303, 307, 308}:
                        if hop >= 5:
                            hop_ok = False
                            break
                        loc = None
                        for hl in hdr_b.decode("iso-8859-1", errors="replace").splitlines()[1:]:
                            if ":" in hl:
                                hk, hv = hl.split(":", 1)
                                if hk.strip().lower() == "location":
                                    loc = hv.strip()
                                    break
                        if not loc:
                            hop_ok = False
                            break
                        cur_u = urllib.parse.urljoin(cur_u, loc)
                        continue
                    if proc.returncode == 0 and body_b and detect_image_extension(body_b):
                        raw_bytes = body_b
                    else:
                        hop_ok = False
                    break
                if raw_bytes is not None and hop_ok:
                    break

    if raw_bytes is None:
        return None, last_err or "图片下载失败或未通过 PNG/JPG/GIF/WebP 魔数校验"

    real_ext = detect_image_extension(raw_bytes) or ".png"
    if out_path.suffix.lower() not in {".png", ".jpg", ".jpeg", ".gif", ".webp"}:
        final_path = out_path.with_suffix(real_ext)
    elif out_path.suffix.lower() != real_ext and not (out_path.suffix.lower() == ".jpeg" and real_ext == ".jpg"):
        final_path = out_path.with_suffix(real_ext)
    else:
        final_path = out_path

    final_path.parent.mkdir(parents=True, exist_ok=True)
    final_path.write_bytes(raw_bytes)
    try:
        import hashlib as _hashlib
        import time as _time
        meta_sidecar = pathlib.Path(str(final_path) + ".meta.json")
        meta_payload = {
            "file": final_path.name,
            "source_url": img_url,
            "referer": referer or None,
            "format": real_ext.lstrip("."),
            "bytes": len(raw_bytes),
            "sha256": _hashlib.sha256(raw_bytes).hexdigest()[:16],
            "downloaded_at": _time.strftime("%Y-%m-%dT%H:%M:%SZ", _time.gmtime()),
        }
        meta_sidecar.write_text(json.dumps(meta_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    except Exception as exc:
        print(f"⚠️ 写入截图溯源元数据失败: {exc}", file=sys.stderr)
    return final_path, None


def format_inspect_markdown(item: Dict[str, Any]) -> str:
    lines = [f"### 🎯 候选触达与演示素材：{item['target']}"]
    if item.get("error"):
        lines.append(f"- ⚠️ 读取受限：{item['error']}")
    dlinks = item.get("direct_links") or []
    if dlinks:
        lines.append("- **可直接点击触达的入口**：")
        for lk in dlinks:
            lines.append(f"  - [{lk['label']}]({lk['url']}) (`{lk['kind']}`)")
    media = item.get("media_candidates") or []
    if media:
        lines.append("- **发现的官方界面截图 / 演示动图候选**（请挑选真实展示操作界面的图片用 `download` 子命令存至 `./assets/`）：")
        for idx, m in enumerate(media, 1):
            sec = f" · 所在章节: {m['section']}" if m.get("section") else ""
            lines.append(f"  {idx}. `[{m['kind']} · 评分 {m['score']}]` **{m['alt'] or '无图注'}**{sec}\n     - `{m['url']}`")
    else:
        lines.append("- **发现的界面截图候选**：未在当前页面检测到公开界面截图（若为纯 CLI/API 或动态站，建议只附上方直达体验链接，切勿伪造图片）。")
    return "\n".join(lines)


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Inspect product pages / GitHub repos for clickable demo links & authentic UI screenshots, and download verified image files locally."
    )
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_ins = sub.add_parser("inspect", help="Extract clickable demo links & screenshot/GIF candidates from URLs or owner/repo slugs.")
    p_ins.add_argument("targets", nargs="+", help="Product/doc URLs (`https://...`) or GitHub repo slugs (`owner/repo`).")
    p_ins.add_argument("--json", action="store_true", help="Emit JSON output.")

    p_dl = sub.add_parser("download", help="Download and magic-byte-verify an official screenshot/GIF into `./assets/`.")
    p_dl.add_argument("image_url", help="Direct `http(s)://` URL of the official screenshot or demo GIF.")
    p_dl.add_argument("--out", "-o", required=True, help="Destination file path (e.g. `./assets/onyx-connectors.webp`). Extension auto-corrected to match real image format.")
    p_dl.add_argument("--referer", default="", help="Optional Referer page URL if the host checks hotlink Referer.")

    args = parser.parse_args(argv)

    if args.cmd == "inspect":
        results: List[Dict[str, Any]] = []
        for raw_t in args.targets[:8]:
            t = raw_t.strip()
            m_gh = GITHUB_REPO_RE.match(t)
            # Treat `https://github.com/owner/repo` (root repo URL, not `/issues` or `/blob`) as repo inspection
            is_repo_root = False
            if m_gh:
                if not t.startswith(("http://", "https://")):
                    is_repo_root = True
                else:
                    path_segs = [s for s in urllib.parse.urlparse(t).path.split("/") if s]
                    if len(path_segs) == 2:
                        is_repo_root = True
            if is_repo_root and m_gh:
                results.append(inspect_github_repo(m_gh.group(1), m_gh.group(2)))
            elif t.startswith(("http://", "https://")):
                results.append(inspect_web_page(t))
            else:
                results.append({"target": t, "status": "error", "error": "请输入有效的 `https://` 网址或 `owner/repo` 仓库名"})
        if args.json:
            print(json.dumps(results, ensure_ascii=False, indent=2))
        else:
            print("\n\n---\n\n".join(format_inspect_markdown(r) for r in results))
        return 0

    if args.cmd == "download":
        out_p = pathlib.Path(args.out).expanduser()
        saved, err = download_verified_image(args.image_url.strip(), out_p, referer=args.referer.strip())
        if saved is None:
            print(f"❌ 下载或图片校验失败: {err}", file=sys.stderr)
            return 1
        sz_kb = round(saved.stat().st_size / 1024, 1)
        print(f"✅ 已保存真实产品演示图: {saved} ({sz_kb} KB)")
        print(f"Markdown 引用示例: ![产品真实操作界面演示]({saved.as_posix()})")
        return 0

    return 2


if __name__ == "__main__":
    raise SystemExit(main())
