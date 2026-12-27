from pathlib import Path
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from find_reports import search


class ReportSearch(unittest.TestCase):
    def test_scoped_search_and_ranking(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            folder = root / "docs"
            folder.mkdir()
            outside = root / "outside.md"
            outside.write_text("# Obsidian 录音")
            (folder / "out.md").symlink_to(outside)
            (folder / "linked").symlink_to(root)
            (folder / ".local.md").write_text("# Obsidian 录音")
            (folder / "config.json").write_text("obsidian")
            doc = folder / "case.md"
            doc.write_text("# 录音\n说明\n## Obsidian\n录音内容\n")
            self.assertEqual(search([folder, doc], ["OBSIDIAN", "录音", "录音"]), [
                (2, str(doc), 3, "Obsidian"), (1, str(doc), 1, "录音")])

    def test_missing_path_or_empty_terms(self):
        with self.assertRaises(ValueError):
            search([], [" "])
        with self.assertRaises(FileNotFoundError):
            search([Path("missing-case-9327")], ["录音"])
