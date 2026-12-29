"""Checks that third-party browser code is pinned to an exact version and hash.

Usage: python3 scripts/check_cdn_pins.py [file ...]
With no arguments, checks every HTML, JavaScript, and CSS file tracked by git.
Skips Turnstile, which Cloudflare updates in place and doesn't support pinning.
In JavaScript and CSS, finds external imports and URLs on well-known CDNs only.
"""

import re
import subprocess
import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse

HOSTS_WITH_CSS_THAT_VARIES_BY_BROWSER = {"fonts.googleapis.com"}
SCRIPTS_THAT_MUST_LOAD_UNPINNED = {
    "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
}
LOADING_RELS = {"stylesheet", "preload", "modulepreload"}
EXACT_VERSION = re.compile(
    r"^/(?:npm/)?(?:@[^/@]+/)?[^/@]+@\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?/"
)
EXTERNAL_IMPORT = re.compile(
    r"""(?:\bfrom|\bimport|\bimportScripts)\s*\(?\s*["'`](?:https?:)?//"""
    r"""|@import\s+(?:url\(\s*)?["']?(?:https?:)?//"""
    r"""|//(?:unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com|esm\.sh|cdn\.skypack\.dev)/"""
)
EXTERNAL_MAP_ENTRY = re.compile(r"""["'](?:https?:)?//""")
REPO_ROOT = Path(__file__).resolve().parent.parent
INTEGRITY = re.compile(r"^sha384-[A-Za-z0-9+/]{64}$")

HASH_COMMAND = "curl -sSfL URL | openssl dgst -sha384 -binary | openssl base64 -A"


class _ResourceParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.resources = []
        self.inline = []
        self._inline_kind = None

    def handle_starttag(self, tag, attrs):
        attrs = {name: value or "" for name, value in reversed(attrs)}
        self._inline_kind = None
        if tag in ("script", "style"):
            is_map = attrs.get("type", "").strip().lower() == "importmap"
            self._inline_kind = "importmap" if is_map else tag
        if tag == "script" and "src" in attrs:
            self.resources.append((self.getpos()[0], tag, attrs["src"], attrs))
        elif tag == "base" and "href" in attrs:
            self.resources.append((self.getpos()[0], tag, attrs["href"], attrs))
        elif tag == "link" and "href" in attrs:
            rels = set(attrs.get("rel", "").lower().split())
            if rels & LOADING_RELS:
                self.resources.append((self.getpos()[0], tag, attrs["href"], attrs))

    def handle_endtag(self, tag):
        self._inline_kind = None

    def handle_data(self, data):
        if self._inline_kind:
            self.inline.append((self.getpos()[0], self._inline_kind, data))


def _is_external(url):
    return urlparse(url).scheme in ("http", "https") or url.startswith("//")


def _normalize(url):
    return url.strip().replace("\\", "/")


def check_imports(text, path="<input>", first_line=1, pattern=EXTERNAL_IMPORT):
    """Returns a list of problem messages for external imports in JavaScript or CSS."""
    return [
        f"{path}:{first_line + text.count(chr(10), 0, match.start())}: external code reference\n"
        "  This form can't carry an integrity hash. Load the library with a pinned"
        " <script src> or <link> tag instead."
        for match in pattern.finditer(text)
    ]


def check_html(text, path="<input>"):
    """Returns a list of problem messages for unpinned CDN resources in text."""
    parser = _ResourceParser()
    parser.feed(text)
    problems = []
    for line, kind, code in parser.inline:
        pattern = EXTERNAL_MAP_ENTRY if kind == "importmap" else EXTERNAL_IMPORT
        problems += check_imports(code, path, line, pattern)
    for line, tag, raw_url, attrs in parser.resources:
        url = _normalize(raw_url)
        if not _is_external(url):
            continue
        where = f"{path}:{line}: <{tag}> {url}"
        if tag == "base":
            problems.append(
                f"{where}\n  An external base URL makes local files load from another site."
                " Remove the <base> tag."
            )
            continue
        if tag == "script" and url in SCRIPTS_THAT_MUST_LOAD_UNPINNED:
            continue
        is_stylesheet = "stylesheet" in attrs.get("rel", "").lower().split()
        if (
            tag == "link"
            and is_stylesheet
            and urlparse(url).hostname in HOSTS_WITH_CSS_THAT_VARIES_BY_BROWSER
        ):
            continue
        if not EXACT_VERSION.search(urlparse(url).path):
            problems.append(
                f"{where}\n  Not pinned to an exact version. Put a full x.y.z in the URL"
                " (for example pkg@1.2.3, not @latest, @2 or @^1.2)."
            )
        if not INTEGRITY.match(attrs.get("integrity", "")):
            problems.append(
                f"{where}\n  Missing or malformed sha384 integrity attribute. Compute it from"
                f" the served file with:\n    {HASH_COMMAND.replace('URL', url)}\n"
                '  then add integrity="sha384-<output>".'
            )
        if attrs.get("crossorigin") not in ("", "anonymous"):
            problems.append(
                f'{where}\n  Missing crossorigin="anonymous". Add it so the browser can'
                " verify the integrity hash."
            )
    return problems


def _tracked_files():
    out = subprocess.run(
        ["git", "ls-files", "-z", "*.html", "*.js", "*.css"],
        check=True, capture_output=True, text=True, cwd=REPO_ROOT,
    ).stdout
    return [REPO_ROOT / name for name in out.split("\0") if name]


def main(argv):
    paths = [Path(arg) for arg in argv] or _tracked_files()
    if not any(path.suffix == ".html" for path in paths):
        print("No HTML files were checked. Pass a file, or fix the file search in this script.")
        return 1
    problems = []
    for path in paths:
        text = path.read_text(encoding="utf-8")
        check = check_html if path.suffix == ".html" else check_imports
        problems += check(text, path)
    if problems:
        print("\n".join(problems))
        print(f"\n{len(problems)} problem(s) found in {len(paths)} file(s).")
        return 1
    print(f"OK: all third-party browser code is pinned in {len(paths)} file(s).")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
