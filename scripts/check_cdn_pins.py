"""Checks that every third-party script and stylesheet in tracked HTML is pinned.

Usage: python3 scripts/check_cdn_pins.py [file.html ...]
With no arguments, checks every HTML file tracked by git.
"""

import re
import subprocess
import sys
from html.parser import HTMLParser
from urllib.parse import urlparse

EXEMPT_HOSTS = {
    "fonts.googleapis.com": "Google Fonts CSS varies by browser, so it cannot carry a hash",
    "fonts.gstatic.com": "Google Fonts files are fetched by the fonts CSS",
}
LOADING_RELS = {"stylesheet", "preload", "modulepreload"}
EXACT_VERSION = re.compile(r"@\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:/|$)")
INTEGRITY = re.compile(r"^sha384-[A-Za-z0-9+/]{64}$")

HASH_COMMAND = "curl -sSfL URL | openssl dgst -sha384 -binary | openssl base64 -A"


class _ResourceParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.resources = []

    def handle_starttag(self, tag, attrs):
        attrs = {name: value or "" for name, value in attrs}
        if tag == "script" and "src" in attrs:
            self.resources.append((self.getpos()[0], tag, attrs["src"], attrs))
        elif tag == "link" and "href" in attrs:
            rels = set(attrs.get("rel", "").lower().split())
            if rels & LOADING_RELS:
                self.resources.append((self.getpos()[0], tag, attrs["href"], attrs))


def _is_external(url):
    return urlparse(url).scheme in ("http", "https") or url.startswith("//")


def check_html(text, path="<input>"):
    """Returns a list of problem messages for unpinned CDN resources in text."""
    parser = _ResourceParser()
    parser.feed(text)
    problems = []
    for line, tag, url, attrs in parser.resources:
        if not _is_external(url):
            continue
        if urlparse(url).hostname in EXEMPT_HOSTS:
            continue
        where = f"{path}:{line}: <{tag}> {url}"
        if not EXACT_VERSION.search(url):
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
        if attrs.get("crossorigin") != "anonymous":
            problems.append(
                f'{where}\n  Missing crossorigin="anonymous". Add it so the browser can'
                " verify the integrity hash."
            )
    return problems


def _tracked_html():
    out = subprocess.run(
        ["git", "ls-files", "*.html"], check=True, capture_output=True, text=True
    ).stdout
    return out.splitlines()


def main(argv):
    paths = argv or _tracked_html()
    problems = []
    for path in paths:
        with open(path, encoding="utf-8") as handle:
            problems += check_html(handle.read(), path)
    if problems:
        print("\n".join(problems))
        print(f"\n{len(problems)} problem(s) found in {len(paths)} file(s).")
        return 1
    print(f"OK: all CDN resources pinned in {len(paths)} file(s).")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
