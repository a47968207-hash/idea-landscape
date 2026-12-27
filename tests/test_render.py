import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
DEMO = ROOT / "examples/04-iphone-obsidian"
SCRIPT = ROOT / "scripts/render_html_report.py"


class Reports(unittest.TestCase):
    def render(self, env):
        with tempfile.TemporaryDirectory() as temp:
            target = Path(temp)
            names = ["pm-brief", "full-research", "review"]
            brief, full, review = [DEMO / (name + ".md") for name in names]
            subprocess.run([sys.executable, str(SCRIPT), "--pair", str(brief), str(full),
                            "--review", str(review), "--out-dir", temp],
                           env=env, check=True, capture_output=True)
            for name in names:
                page = (target / (name + ".html")).read_text()
                for other in set(names) - {name}:
                    self.assertIn(f'href="{other}.html"', page)
                self.assertNotIn('href="./review.md"', page)
                self.assertNotIn(str(DEMO), page)
            self.assertIn('<details', (target / "full-research.html").read_text())
            self.assertIn("17.7", (target / "pm-brief.html").read_text())
            asset = Path("assets/voice-memory.gif")
            self.assertEqual((DEMO / asset).read_bytes(), (target / asset).read_bytes())

    def test_installed_converter(self):
        self.render(os.environ.copy())

    def test_without_pandoc(self):
        self.render(dict(os.environ, PATH=""))

    def test_identical_names_rejected_before_writing(self):
        with tempfile.TemporaryDirectory() as temp:
            page = DEMO / "pm-brief.md"
            result = subprocess.run([sys.executable, str(SCRIPT), "--pair", str(page),
                                     str(page), "--out-dir", temp], capture_output=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertFalse(list(Path(temp).iterdir()))
