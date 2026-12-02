#!/usr/bin/env bash
# Universal safe installer for the `idea-landscape` Agent Skill.
# Supports Claude Code, OpenAI Codex, Cursor, Antigravity, OpenCode, and universal `.agents/skills`.

set -euo pipefail

SKILL_NAME="idea-landscape"

resolve_phys_dir() {
  local d="$1"
  if command -v python3 >/dev/null 2>&1; then
    python3 - "$d" <<'PY'
import os, sys
print(os.path.realpath(sys.argv[1]))
PY
  else
    (cd -P "$d" && pwd -P)
  fi
}

SRC_DIR="$(resolve_phys_dir "$(dirname "${BASH_SOURCE[0]}")")"

usage() {
  cat <<'EOF'
用法:
  bash install.sh [--target <host>] [--dest <custom_skills_dir>]

可选 --target 参数:
  auto         自动安装到本机已存在的 Agent skills 目录（默认；若均未找到则装入 ~/.agents/skills）
  claude       安装到 Claude Code      (~/.claude/skills/idea-landscape)
  codex        安装到 OpenAI Codex     (~/.agents/skills/idea-landscape)
  cursor       安装到 Cursor           (~/.cursor/skills/idea-landscape)
  antigravity  安装到 Antigravity      (~/.gemini/config/skills/idea-landscape)
  opencode     安装到 OpenCode         (~/.config/opencode/skills/idea-landscape)
  agents       安装到通用标准目录       (~/.agents/skills/idea-landscape)
  all          同时安装到上述所有全局目录（相同物理路径自动去重）
EOF
}

TARGET="auto"
CUSTOM_DEST=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --target)
      TARGET="${2:-}"
      shift 2
      ;;
    --dest)
      CUSTOM_DEST="${2:-}"
      shift 2
      ;;
    -h|--help)
      usage
      exit 0
      ;;
    *)
      echo "未知参数: $1" >&2
      usage
      exit 1
      ;;
  esac
done

SEEN_REAL_TARGETS=""
LAST_INSTALLED_DIR=""

copy_skill_to() {
  local base_dir="$1"
  local raw_target="${base_dir%/}/${SKILL_NAME}"

  if [[ -L "$raw_target" ]]; then
    echo "错误: 目标路径是符号链接 ($raw_target)，为防止误改外部目录已拒绝覆盖，请先手动检查或移除该链接。" >&2
    exit 1
  fi

  mkdir -p "$base_dir"
  local real_base
  real_base="$(resolve_phys_dir "$base_dir")"
  local real_target="${real_base%/}/${SKILL_NAME}"
  if [[ -e "$raw_target" ]]; then
    real_target="$(resolve_phys_dir "$raw_target")"
  fi

  # Deduplicate identical physical destinations (e.g. codex + agents)
  case " $SEEN_REAL_TARGETS " in
    *" $real_target "*)
      return 0
      ;;
  esac
  SEEN_REAL_TARGETS="$SEEN_REAL_TARGETS $real_target"

  if [[ "$SRC_DIR" == "$real_target" ]]; then
    echo "  [跳过] 源目录已在目标物理位置: $real_target"
    LAST_INSTALLED_DIR="$real_target"
    return 0
  fi

  if [[ "$real_target" == "$SRC_DIR"/* || "$SRC_DIR" == "$real_target"/* ]]; then
    echo "错误: 源目录 ($SRC_DIR) 与目标目录 ($real_target) 互为上下级嵌套关系，拒绝复制！" >&2
    exit 1
  fi

  if command -v rsync >/dev/null 2>&1; then
    mkdir -p "$real_target"
    rsync -a --delete \
      --exclude ".git" \
      --exclude "__pycache__" \
      --exclude "*.pyc" \
      --exclude ".DS_Store" \
      "$SRC_DIR/" "$real_target/"
  else
    local stage_dir="${real_base%/}/.${SKILL_NAME}.stage.$$"
    rm -rf "$stage_dir"
    mkdir -p "$stage_dir"
    cp -R "$SRC_DIR/." "$stage_dir/"
    rm -rf "$stage_dir/.git" "$stage_dir/.DS_Store"
    find "$stage_dir" -name "__pycache__" -type d -exec rm -rf {} + 2>/dev/null || true
    find "$stage_dir" -name "*.pyc" -type f -delete 2>/dev/null || true
    mkdir -p "$real_target"
    cp -R "$stage_dir/." "$real_target/"
    rm -rf "$stage_dir"
  fi

  LAST_INSTALLED_DIR="$real_target"
  echo "  [完成] 已安装至: $real_target"
}

echo "正在安装 ${SKILL_NAME} Skill ..."

if [[ -n "$CUSTOM_DEST" ]]; then
  copy_skill_to "$CUSTOM_DEST"
else
  case "$TARGET" in
    claude)      copy_skill_to "$HOME/.claude/skills" ;;
    codex)       copy_skill_to "$HOME/.agents/skills" ;;
    cursor)      copy_skill_to "$HOME/.cursor/skills" ;;
    antigravity) copy_skill_to "$HOME/.gemini/config/skills" ;;
    opencode)    copy_skill_to "$HOME/.config/opencode/skills" ;;
    agents)      copy_skill_to "$HOME/.agents/skills" ;;
    all)
      copy_skill_to "$HOME/.claude/skills"
      copy_skill_to "$HOME/.agents/skills"
      copy_skill_to "$HOME/.cursor/skills"
      copy_skill_to "$HOME/.gemini/config/skills"
      copy_skill_to "$HOME/.config/opencode/skills"
      ;;
    auto)
      INSTALLED_COUNT=0
      [[ -d "$HOME/.claude" ]]          && { copy_skill_to "$HOME/.claude/skills"; INSTALLED_COUNT=$((INSTALLED_COUNT+1)); }
      [[ -d "$HOME/.codex" || -d "$HOME/.agents" ]] && { copy_skill_to "$HOME/.agents/skills"; INSTALLED_COUNT=$((INSTALLED_COUNT+1)); }
      [[ -d "$HOME/.cursor" ]]          && { copy_skill_to "$HOME/.cursor/skills"; INSTALLED_COUNT=$((INSTALLED_COUNT+1)); }
      [[ -d "$HOME/.gemini" ]]          && { copy_skill_to "$HOME/.gemini/config/skills"; INSTALLED_COUNT=$((INSTALLED_COUNT+1)); }
      [[ -d "$HOME/.config/opencode" ]] && { copy_skill_to "$HOME/.config/opencode/skills"; INSTALLED_COUNT=$((INSTALLED_COUNT+1)); }
      if [[ "$INSTALLED_COUNT" -eq 0 ]]; then
        copy_skill_to "$HOME/.agents/skills"
      fi
      ;;
    *)
      echo "不支持的 --target 值: $TARGET" >&2
      usage
      exit 1
      ;;
  esac
fi

echo ""
CHECK_DIR="${LAST_INSTALLED_DIR:-$SRC_DIR}"
if command -v python3 >/dev/null 2>&1 && [[ -f "$CHECK_DIR/scripts/doctor.py" ]]; then
  python3 "$CHECK_DIR/scripts/doctor.py"
fi
