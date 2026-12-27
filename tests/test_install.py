import os
from pathlib import Path
import subprocess
import tempfile
import unittest

SOURCE = Path(__file__).resolve().parents[1]


class InstallTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.home = Path(tmp.name)
        self.base = self.home / "installed skills"
        self.dest = self.base / "idea-landscape"

    def install(self, *args, ok=True):
        env = {"HOME": str(self.home), "PATH": os.environ["PATH"],
               "XDG_STATE_HOME": str(self.home / "state")}
        result = subprocess.run(["bash", str(SOURCE / "install.sh"), *args],
                                env=env, text=True, capture_output=True)
        self.assertEqual(result.returncode == 0, ok, result.stdout + result.stderr)

    def test_preserve_custom_files_and_back_up_edits(self):
        args = ("--dest", str(self.base))
        self.install(*args)
        custom = self.dest / "scripts" / "my research.md"
        custom.write_text("notes")
        doc = self.dest / "SKILL.md"
        doc.write_text("edited")
        self.install(*args)
        self.install(*args)
        self.assertEqual(custom.read_text(), "notes")
        self.assertEqual(doc.read_bytes(), (SOURCE / "SKILL.md").read_bytes())
        backups = list((self.home / "state").rglob("SKILL.md"))
        self.assertEqual([file.read_text() for file in backups], ["edited"])
        self.assertFalse((self.dest / ".git").exists())

    def test_linked_directory_and_file(self):
        self.base.mkdir()
        outside = self.home / "outside"
        outside.mkdir()
        self.dest.symlink_to(outside)
        self.install("--dest", str(self.base), ok=False)
        self.dest.unlink()
        self.dest.mkdir()
        (self.dest / "scripts").symlink_to(outside)
        self.install("--dest", str(self.base), ok=False)
        self.assertFalse(list(outside.iterdir()))
        (self.dest / "scripts").unlink()
        (self.dest / "SKILL.md").symlink_to(outside / "missing")
        self.install("--dest", str(self.base), ok=False)
        self.assertFalse(list(outside.iterdir()))

    def test_auto_and_no_op(self):
        # Other programs may already use XDG_STATE_HOME.
        state = self.home / "state"
        state.mkdir()
        other = state / "another-tool"
        other.write_text("unchanged")
        self.install()
        skill = self.home / ".agents/skills/idea-landscape/SKILL.md"
        self.assertTrue(skill.is_file())
        stamp = skill.stat().st_mtime_ns
        self.install("--target", "codex")
        self.assertEqual(skill.stat().st_mtime_ns, stamp)
        self.assertFalse((state / "idea-landscape" / "backups").exists())
        self.assertEqual(other.read_text(), "unchanged")

    def test_invalid_arguments(self):
        self.install("--target", "unknown", ok=False)
        self.install("--dest", str(SOURCE / "output"), ok=False)
