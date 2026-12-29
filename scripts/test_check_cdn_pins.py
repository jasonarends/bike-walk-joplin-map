import contextlib
import io
import os
import tempfile
import unittest
from unittest import mock

import check_cdn_pins
from check_cdn_pins import check_html, check_imports

HASH = "sha384-" + "A" * 64
GOOD_SCRIPT = (
    '<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"'
    f' integrity="{HASH}" crossorigin="anonymous"></script>'
)
GOOD_LINK = (
    '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/pkg@1.2.3-beta.1/a.css"'
    f' integrity="{HASH}" crossorigin="anonymous">'
)


class CheckHtmlTest(unittest.TestCase):
    def test_pinned_resources_pass(self):
        self.assertEqual(check_html(GOOD_SCRIPT + GOOD_LINK), [])

    def test_scoped_package_pinned_passes(self):
        html = GOOD_SCRIPT.replace("leaflet@1.9.4", "@scope/pkg@2.0.0")
        self.assertEqual(check_html(html), [])

    def test_local_files_ignored(self):
        self.assertEqual(check_html('<script src="app.js"></script><link rel="stylesheet" href="style.css">'), [])

    def test_google_fonts_exempt(self):
        html = '<link href="https://fonts.googleapis.com/css2?family=Work+Sans" rel="stylesheet">'
        self.assertEqual(check_html(html), [])

    def test_only_the_exact_turnstile_script_is_exempt(self):
        url = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        self.assertEqual(check_html(f'<script src="{url}"></script>'), [])
        for other in (url.replace("api.js", "other.js"), url.replace("https", "http"), url + "&x=1"):
            self.assertTrue(check_html(f'<script src="{other}"></script>'), other)

    def test_preconnect_ignored(self):
        self.assertEqual(check_html('<link rel="preconnect" href="https://unpkg.com">'), [])

    def test_latest_tag_fails(self):
        html = GOOD_SCRIPT.replace("@1.9.4", "@latest")
        problems = check_html(html)
        self.assertEqual(len(problems), 1)
        self.assertIn("exact version", problems[0])

    def test_major_only_tag_fails(self):
        html = GOOD_SCRIPT.replace("@1.9.4", "@2")
        self.assertEqual(len(check_html(html)), 1)

    def test_missing_version_fails(self):
        html = GOOD_SCRIPT.replace("@1.9.4", "")
        self.assertEqual(len(check_html(html)), 1)

    def test_missing_integrity_fails_with_hash_command(self):
        html = '<script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" crossorigin="anonymous"></script>'
        problems = check_html(html)
        self.assertEqual(len(problems), 1)
        self.assertIn("openssl dgst -sha384", problems[0])
        self.assertIn("https://unpkg.com/leaflet@1.9.4/dist/leaflet.js", problems[0])

    def test_sha256_integrity_fails(self):
        html = GOOD_SCRIPT.replace("sha384-", "sha256-")
        self.assertEqual(len(check_html(html)), 1)

    def test_missing_crossorigin_fails(self):
        html = GOOD_SCRIPT.replace(' crossorigin="anonymous"', "")
        problems = check_html(html)
        self.assertEqual(len(problems), 1)
        self.assertIn("crossorigin", problems[0])

    def test_unpinned_stylesheet_reports_line(self):
        html = "<html>\n" + '<link rel="stylesheet" href="https://unpkg.com/x@latest/x.css">'
        problems = check_html(html, "page.html")
        self.assertTrue(problems[0].startswith("page.html:2:"))
        self.assertEqual(len(problems), 3)

    def test_version_outside_package_name_fails(self):
        for url in ("a@latest/a.js?v=@1.2.3", "a@latest/x@1.2.3/a.js"):
            with self.subTest(url):
                html = GOOD_SCRIPT.replace("leaflet@1.9.4/dist/leaflet.js", url)
                self.assertEqual(len(check_html(html)), 1)

    def test_unusual_external_urls_are_checked(self):
        for url in (" //unpkg.com/a@latest/a.js", "\\\\unpkg.com/a@latest/a.js"):
            with self.subTest(url):
                self.assertEqual(len(check_html(f'<script src="{url}"></script>')), 3)

    def test_first_duplicate_attribute_wins(self):
        html = '<script src="https://unpkg.com/a@latest/a.js" src="app.js"></script>'
        self.assertEqual(len(check_html(html)), 3)

    def test_bare_crossorigin_passes(self):
        self.assertEqual(check_html(GOOD_SCRIPT.replace('crossorigin="anonymous"', "crossorigin")), [])

    def test_external_code_in_inline_blocks_fails(self):
        for html in (
            '<script type="module">import x from "https://esm.sh/a"</script>',
            '<script type="importmap">{"imports": {"a": "https://example.com/a.js"}}</script>',
            '<style>@import "https://unpkg.com/a/a.css";</style>',
        ):
            with self.subTest(html):
                self.assertEqual(len(check_html(html)), 1)

    def test_external_base_fails(self):
        self.assertEqual(len(check_html('<base href="https://unpkg.com/">')), 1)

    def test_script_from_fonts_host_fails(self):
        html = '<script src="https://fonts.googleapis.com/x.js"></script>'
        self.assertEqual(len(check_html(html)), 3)


class CheckImportsTest(unittest.TestCase):
    def test_external_code_fails(self):
        for code in (
            'import "https://example.com/a.js"',
            'import {a} from "//example.com/a.js"',
            "await import(`https://example.com/a.js`)",
            'importScripts("https://example.com/a.js")',
            'script.src = "https://unpkg.com/a@1.2.3/a.js"',
            "@import url(https://example.com/a.css);",
        ):
            with self.subTest(code):
                self.assertEqual(len(check_imports(code)), 1)

    def test_data_urls_and_local_imports_pass(self):
        code = 'import a from "./a.js"\nfetch("https://services6.arcgis.com/x")'
        self.assertEqual(check_imports(code), [])

    def test_reports_line(self):
        self.assertTrue(check_imports('\n\nimport "https://a.com/a.js"', "a.js")[0].startswith("a.js:3:"))


class MainTest(unittest.TestCase):
    def run_main(self, argv):
        with contextlib.redirect_stdout(io.StringIO()) as out:
            return check_cdn_pins.main(argv), out.getvalue()

    def test_no_files_fails(self):
        with mock.patch.object(check_cdn_pins, "_tracked_files", return_value=[]):
            self.assertEqual(self.run_main([])[0], 1)

    def test_finds_repo_files_from_any_directory(self):
        self.addCleanup(os.chdir, os.getcwd())
        with tempfile.TemporaryDirectory() as folder:
            os.chdir(folder)
            code, out = self.run_main([])
            os.chdir(check_cdn_pins.REPO_ROOT)
        self.assertEqual(code, 0, out)


if __name__ == "__main__":
    unittest.main()
