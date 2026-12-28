import unittest

from check_cdn_pins import check_html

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


if __name__ == "__main__":
    unittest.main()
