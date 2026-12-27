"""Install the distribution files and back up replaced versions outside the skill."""
import os
from pathlib import Path
import shutil
import sys
import tempfile

FILES = ("SKILL.md", "LICENSE", "README.md", "README_EN.md", "install.sh")
FOLDERS = ("scripts", "references", "examples", "assets")


def distribution(root):
    for name in FILES:
        yield Path(name)
    for name in FOLDERS:
        folder = root / name
        for file in sorted(folder.rglob("*")):
            rel = file.relative_to(root)
            if any(part.startswith(".") or part == "__pycache__" for part in rel.parts):
                continue
            if file.is_file() and file.suffix != ".pyc":
                yield rel


def check_path(root, relative):
    path = root
    for part in relative.parts:
        path /= part
        if path.is_symlink():
            raise ValueError(f"拒绝通过符号链接安装文件 {path}")
    if path.exists() and not path.is_file():
        raise ValueError(f"安装路径被目录占用 {path}")
    return path


def install(source, target):
    source = source.resolve()
    if target.is_symlink():
        raise ValueError(f"安装目录是符号链接 {target}")
    target = target.resolve()
    if source == target or source in target.parents or target in source.parents:
        raise ValueError("源目录和目标目录不能互相包含")
    jobs = []
    for relative in distribution(source):
        src = check_path(source, relative)
        dst = check_path(target, relative)
        if not src.is_file():
            raise FileNotFoundError(src)
        if dst.exists() and src.read_bytes() == dst.read_bytes():
            continue
        jobs.append((relative, src, dst))
    backup = None
    originals = {}
    for relative, src, dst in jobs:
        if dst.exists():
            if backup is None:
                state = Path(os.environ.get("XDG_STATE_HOME") or Path.home() / ".local/state")
                storage = state / "idea-landscape" / "backups"
                storage.mkdir(parents=True, exist_ok=True)
                backup = Path(tempfile.mkdtemp(prefix="update-", dir=storage))
                print(f"已保留旧文件，备份目录为 {backup}")
            saved = backup / relative
            saved.parent.mkdir(exist_ok=True, parents=True)
            shutil.copy2(dst, saved)
            originals[dst] = saved

    for relative, src, dst in jobs:
        check_path(target, relative)
        dst.parent.mkdir(exist_ok=True, parents=True)
        with tempfile.TemporaryDirectory(dir=dst.parent) as stage:
            staged = Path(stage) / src.name
            shutil.copy2(src, staged)
            if dst in originals:
                if dst.read_bytes() != originals[dst].read_bytes():
                    raise RuntimeError(f"文件在安装期间发生变化，已停止更新 {dst}")
                os.replace(staged, dst)
            else:
                # Exclusive creation also protects a file added during the update.
                with dst.open("xb") as out, staged.open("rb") as data:
                    shutil.copyfileobj(data, out)
                shutil.copymode(src, dst)


if __name__ == "__main__":
    try:
        install(Path(sys.argv[1]), Path(sys.argv[2]))
    except (OSError, ValueError, RuntimeError) as error:
        sys.exit(f"安装中止。{error}")
