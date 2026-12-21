#!/bin/sh
set -eu

REPO="${PHAROL_REPO:-Leviant-labs/Pharol}"
INSTALL_DIR="${PHAROL_INSTALL_DIR:-$HOME/.pharol/cli}"
NO_MODIFY_PATH="${PHAROL_NO_MODIFY_PATH:-0}"
REQUESTED_VERSION="${1:-${PHAROL_VERSION:-}}"

if [ -n "${PHAROL_BIN_DIR:-}" ]; then
  BIN_DIR="$PHAROL_BIN_DIR"
else
  LOCAL_BIN="$HOME/.local/bin"
  IN_LOCAL_BIN=0
  IN_USR_LOCAL_BIN=0
  case ":${PATH:-}:" in
    *":$LOCAL_BIN:"*) IN_LOCAL_BIN=1 ;;
  esac
  case ":${PATH:-}:" in
    *":/usr/local/bin:"*) IN_USR_LOCAL_BIN=1 ;;
  esac
  if [ "$IN_LOCAL_BIN" -eq 0 ] && [ "$IN_USR_LOCAL_BIN" -eq 1 ] && [ -d "/usr/local/bin" ] && [ -w "/usr/local/bin" ]; then
    BIN_DIR="/usr/local/bin"
  else
    BIN_DIR="$LOCAL_BIN"
  fi
fi

say() {
  printf '%s\n' "$*"
}

err() {
  printf 'pharol-install error: %s\n' "$*" >&2
  exit 1
}

if ! command -v node >/dev/null 2>&1; then
  err "Node.js >= 20.18.1 is required. Install Node.js from https://nodejs.org/ and re-run."
fi

if ! node -e '
  const [maj, min, pat] = process.versions.node.split(".").map(Number);
  const ok = maj > 20 || (maj === 20 && (min > 18 || (min === 18 && pat >= 1)));
  if (!ok) {
    console.error("Found Node.js " + process.versions.node + ", require >= 20.18.1");
    process.exit(1);
  }
'; then
  exit 1
fi

if ! command -v npm >/dev/null 2>&1; then
  err "npm is required alongside Node.js. Please install npm and re-run."
fi

download_file() {
  url="$1"
  dest="$2"
  if command -v curl >/dev/null 2>&1; then
    curl -fsSL "$url" -o "$dest"
  elif command -v wget >/dev/null 2>&1; then
    wget -qO "$dest" "$url"
  else
    err "Either curl or wget is required to download Pharol."
  fi
}

resolve_latest_tag() {
  latest_url="https://github.com/${REPO}/releases/latest"
  effective=""
  if command -v curl >/dev/null 2>&1; then
    effective="$(curl -fsSLI -o /dev/null -w '%{url_effective}' "$latest_url" 2>/dev/null || true)"
  elif command -v wget >/dev/null 2>&1; then
    effective="$(wget --max-redirect=5 --spider -S "$latest_url" 2>&1 | awk '/^[[:space:]]*Location:/ { loc=$2 } END { print loc }' | tr -d '\r' || true)"
  else
    err "Either curl or wget is required to resolve the latest Pharol release."
  fi

  case "$effective" in
    *"/releases/tag/"*)
      printf '%s\n' "${effective##*/releases/tag/}" | tr -d '\r/'
      return 0
      ;;
  esac

  # Fallback to GitHub Releases API if redirect inspection did not yield a tag.
  api_url="https://api.github.com/repos/${REPO}/releases/latest"
  api_body=""
  if command -v curl >/dev/null 2>&1; then
    api_body="$(curl -fsSL "$api_url" 2>/dev/null || true)"
  elif command -v wget >/dev/null 2>&1; then
    api_body="$(wget -qO- "$api_url" 2>/dev/null || true)"
  fi
  tag="$(printf '%s' "$api_body" | node -e '
    const fs = require("fs");
    const raw = fs.readFileSync(0, "utf8");
    if (!raw) process.exit(1);
    const data = JSON.parse(raw);
    if (!data.tag_name) process.exit(1);
    process.stdout.write(String(data.tag_name));
  ' 2>/dev/null || true)"

  if [ -z "$tag" ]; then
    err "Could not determine the latest release tag for ${REPO}. Set PHAROL_VERSION (e.g. PHAROL_VERSION=0.2.1)."
  fi
  printf '%s\n' "$tag"
}

verify_sha256() {
  file="$1"
  expected_name="$2"
  sums_file="$3"

  expected="$(awk -v name="$expected_name" '
    {
      fname = $2
      sub(/^\*/, "", fname)
      if (fname == name) { print tolower($1); exit }
    }
  ' "$sums_file")"

  if [ -z "$expected" ]; then
    err "Checksum entry for ${expected_name} not found in SHA256SUMS.txt."
  fi

  actual=""
  if command -v sha256sum >/dev/null 2>&1; then
    actual="$(sha256sum "$file" | awk '{ print tolower($1) }')"
  elif command -v shasum >/dev/null 2>&1; then
    actual="$(shasum -a 256 "$file" | awk '{ print tolower($1) }')"
  else
    actual="$(node -e '
      const crypto = require("crypto");
      const fs = require("fs");
      const hash = crypto.createHash("sha256");
      hash.update(fs.readFileSync(process.argv[1]));
      process.stdout.write(hash.digest("hex"));
    ' "$file")"
  fi

  if [ "$actual" != "$expected" ]; then
    err "SHA-256 checksum mismatch for ${expected_name}: expected ${expected}, got ${actual}."
  fi
}

TMPDIR_PATH=""
cleanup() {
  if [ -n "$TMPDIR_PATH" ] && [ -d "$TMPDIR_PATH" ]; then
    rm -rf "$TMPDIR_PATH"
  fi
}
trap cleanup EXIT INT TERM

if [ -n "${PHAROL_TARBALL_PATH:-}" ]; then
  if [ ! -f "$PHAROL_TARBALL_PATH" ]; then
    err "PHAROL_TARBALL_PATH does not exist: ${PHAROL_TARBALL_PATH}"
  fi
  TARBALL_FILE="$PHAROL_TARBALL_PATH"
  say "Installing Pharol CLI from local tarball: ${TARBALL_FILE}"
else
  if [ -n "$REQUESTED_VERSION" ]; then
    VER="${REQUESTED_VERSION#v}"
    TAG="v${VER}"
  else
    TAG="$(resolve_latest_tag)"
    VER="${TAG#v}"
  fi

  TARBALL_NAME="leviant-labs-pharol-cli-${VER}.tgz"
  BASE_URL="https://github.com/${REPO}/releases/download/${TAG}"
  TMPDIR_PATH="$(mktemp -d)"
  TARBALL_FILE="${TMPDIR_PATH}/${TARBALL_NAME}"
  SUMS_FILE="${TMPDIR_PATH}/SHA256SUMS.txt"

  say "Downloading Pharol CLI ${TAG} from ${REPO}..."
  download_file "${BASE_URL}/${TARBALL_NAME}" "$TARBALL_FILE"
  download_file "${BASE_URL}/SHA256SUMS.txt" "$SUMS_FILE"
  verify_sha256 "$TARBALL_FILE" "$TARBALL_NAME" "$SUMS_FILE"
  say "Verified SHA-256 checksum for ${TARBALL_NAME}."
fi

mkdir -p "$INSTALL_DIR"
say "Installing into ${INSTALL_DIR}..."
npm install --no-audit --no-fund --omit=dev --prefix "$INSTALL_DIR" "$TARBALL_FILE"

ENTRY_JS="${INSTALL_DIR}/node_modules/@leviant-labs/pharol-cli/dist/cli.js"
BIN_TARGET="${INSTALL_DIR}/node_modules/.bin/pharol"

if [ -f "$ENTRY_JS" ]; then
  chmod +x "$ENTRY_JS"
fi

if [ ! -e "$BIN_TARGET" ]; then
  if [ -f "$ENTRY_JS" ]; then
    BIN_TARGET="$ENTRY_JS"
  else
    err "Installed CLI binary not found under ${INSTALL_DIR}/node_modules."
  fi
fi

mkdir -p "$BIN_DIR"
ln -sf "$BIN_TARGET" "${BIN_DIR}/pharol"

append_path_if_missing() {
  rc_file="$1"
  line="$2"
  if [ -f "$rc_file" ] && grep -F "$BIN_DIR" "$rc_file" >/dev/null 2>&1; then
    return 0
  fi
  printf '\n# Pharol CLI\n%s\n' "$line" >> "$rc_file"
  UPDATED_RCS="${UPDATED_RCS} ${rc_file}"
}

IN_PATH=0
case ":${PATH:-}:" in
  *":${BIN_DIR}:"*) IN_PATH=1 ;;
esac

UPDATED_RCS=""
if [ "$IN_PATH" -eq 0 ] && [ "$NO_MODIFY_PATH" != "1" ]; then
  FOUND_RC=0
  for rc in "$HOME/.zshrc" "$HOME/.bashrc" "$HOME/.profile"; do
    if [ -f "$rc" ]; then
      FOUND_RC=1
      append_path_if_missing "$rc" "export PATH=\"${BIN_DIR}:\$PATH\""
    fi
  done
  if [ "$FOUND_RC" -eq 0 ]; then
    append_path_if_missing "$HOME/.profile" "export PATH=\"${BIN_DIR}:\$PATH\""
  fi
  if [ -d "$HOME/.config/fish" ]; then
    mkdir -p "$HOME/.config/fish"
    append_path_if_missing "$HOME/.config/fish/config.fish" "fish_add_path \"${BIN_DIR}\""
  fi
fi

VERSION_OUT="$("${BIN_DIR}/pharol" --version)"
say ""
say "Pharol CLI ${VERSION_OUT} installed successfully!"
say "Binary: ${BIN_DIR}/pharol"

if [ "$IN_PATH" -eq 0 ] && [ "$NO_MODIFY_PATH" != "1" ]; then
  if [ -n "$UPDATED_RCS" ]; then
    say "Updated PATH in:${UPDATED_RCS}"
  fi
  say "Restart your shell or run this in the current session:"
  say "  export PATH=\"${BIN_DIR}:\$PATH\""
fi

say ""
say "Next steps:"
say "  pharol --help"
say "  pharol plugin install antigravity   # or: claude | opencode | cursor"
