#!/usr/bin/env sh
# Install the lightcode CLI.
#
#   curl -fsSL https://raw.githubusercontent.com/<owner>/<repo>/main/install.sh | sh
#
# Downloads the release tarball built for this platform, unpacks it, and links
# the binary onto PATH. No package manager involved — the tarball carries its own
# dependency tree, including OpenTUI's platform-native library.
#
# Bun is required to *run* lightcode: the entry point is `#!/usr/bin/env bun` and
# the program uses Bun's runtime APIs. This script checks for it and says so
# rather than leaving a binary that fails cryptically later.
#
# Overridable:
#   LIGHTCODE_REPO     owner/repo to download releases from
#   LIGHTCODE_VERSION  release tag (default: latest)
#   LIGHTCODE_HOME     where to unpack       (default: ~/.local/share/lightcode)
#   LIGHTCODE_BIN_DIR  where to link         (default: ~/.local/bin)
set -eu

REPO="${LIGHTCODE_REPO:-arthur/lightcode}"
VERSION="${LIGHTCODE_VERSION:-latest}"
HOME_DIR="${LIGHTCODE_HOME:-${XDG_DATA_HOME:-$HOME/.local/share}/lightcode}"
BIN_DIR="${LIGHTCODE_BIN_DIR:-$HOME/.local/bin}"

die() { printf 'error: %s\n' "$1" >&2; exit 1; }

case "$(uname -s)" in
  Darwin) os=darwin ;;
  Linux)  os=linux ;;
  *) die "unsupported OS: $(uname -s). Install from source instead: https://github.com/$REPO" ;;
esac
case "$(uname -m)" in
  arm64|aarch64) arch=arm64 ;;
  x86_64|amd64)  arch=x64 ;;
  *) die "unsupported architecture: $(uname -m)" ;;
esac
asset="lightcode-$os-$arch.tgz"

if [ "$VERSION" = latest ]; then
  url="https://github.com/$REPO/releases/latest/download/$asset"
else
  url="https://github.com/$REPO/releases/download/$VERSION/$asset"
fi

command -v curl >/dev/null 2>&1 || die "curl is required"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

printf 'downloading %s\n' "$asset"
curl -fsSL "$url" -o "$tmp/$asset" \
  || die "download failed: $url
No release for $os-$arch yet, or the repo is wrong — set LIGHTCODE_REPO."

tar -xzf "$tmp/$asset" -C "$tmp" || die "could not unpack $asset"
[ -f "$tmp/lightcode/index.js" ] || die "unexpected archive layout"

# Replace any previous install rather than merging into it, so a removed file
# from an older version can't linger.
rm -rf "$HOME_DIR"
mkdir -p "$(dirname "$HOME_DIR")"
mv "$tmp/lightcode" "$HOME_DIR"
chmod +x "$HOME_DIR/index.js"

mkdir -p "$BIN_DIR"
ln -sf "$HOME_DIR/index.js" "$BIN_DIR/lightcode"

printf 'installed to %s\n' "$HOME_DIR"
printf 'linked %s/lightcode\n' "$BIN_DIR"

if ! command -v bun >/dev/null 2>&1; then
  printf '\nlightcode needs Bun to run, and it was not found on PATH.\n'
  printf 'Install it with:  curl -fsSL https://bun.sh/install | bash\n'
fi

case ":$PATH:" in
  *":$BIN_DIR:"*) printf '\nRun: lightcode\n' ;;
  *) printf '\n%s is not on your PATH. Add it:\n  export PATH="%s:$PATH"\n' "$BIN_DIR" "$BIN_DIR" ;;
esac
