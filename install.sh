#!/usr/bin/env sh
# Install the arthurcode CLI.
#
#   curl -fsSL https://raw.githubusercontent.com/<owner>/<repo>/main/install.sh | sh
#
# Downloads the release tarball built for this platform, unpacks it, and links
# the binary onto PATH. No package manager involved — the tarball carries its own
# dependency tree, including OpenTUI's platform-native library.
#
# Bun is required to *run* arthurcode: the entry point is `#!/usr/bin/env bun` and
# the program uses Bun's runtime APIs. This script checks for it and says so
# rather than leaving a binary that fails cryptically later.
#
# Overridable:
#   ARTHURCODE_REPO     owner/repo to download releases from
#   ARTHURCODE_VERSION  release tag (default: latest)
#   ARTHURCODE_HOME     where to unpack       (default: ~/.local/share/arthurcode)
#   ARTHURCODE_BIN_DIR  where to link         (default: ~/.local/bin)
set -eu

REPO="${ARTHURCODE_REPO:-luckyarthur/ArthurCode}"
VERSION="${ARTHURCODE_VERSION:-latest}"
HOME_DIR="${ARTHURCODE_HOME:-${XDG_DATA_HOME:-$HOME/.local/share}/arthurcode}"
BIN_DIR="${ARTHURCODE_BIN_DIR:-$HOME/.local/bin}"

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
asset="arthurcode-$os-$arch.tgz"

if [ "$VERSION" = latest ]; then
  url="https://github.com/$REPO/releases/latest/download/$asset"
else
  url="https://github.com/$REPO/releases/download/$VERSION/$asset"
fi

command -v curl >/dev/null 2>&1 || die "curl is required"

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

printf 'downloading %s\n' "$asset"
# Public repos serve release assets straight from the URL. A private repo does
# not — the download 404s for anyone unauthenticated — so fall back to the gh
# CLI, which carries the user's credentials. That keeps one installer working
# for both cases instead of silently failing on a private repo.
if ! curl -fsSL "$url" -o "$tmp/$asset" 2>/dev/null; then
  if command -v gh >/dev/null 2>&1; then
    printf 'public download failed; retrying with gh (private repo?)\n'
    # `gh release download` with no tag takes the latest release.
    if [ "$VERSION" = latest ]; then
      gh release download --repo "$REPO" --pattern "$asset" --dir "$tmp" --clobber \
        || die "gh could not fetch $asset from $REPO.
Run 'gh auth login', or check that a release with that asset exists."
    else
      gh release download "$VERSION" --repo "$REPO" --pattern "$asset" --dir "$tmp" --clobber \
        || die "gh could not fetch $asset ($VERSION) from $REPO."
    fi
  else
    die "download failed: $url
If $REPO is private, install the GitHub CLI and run 'gh auth login'.
Otherwise there may be no release for $os-$arch yet — or set ARTHURCODE_REPO."
  fi
fi

tar -xzf "$tmp/$asset" -C "$tmp" || die "could not unpack $asset"
[ -f "$tmp/arthurcode/index.js" ] || die "unexpected archive layout"

# Replace any previous install rather than merging into it, so a removed file
# from an older version can't linger.
rm -rf "$HOME_DIR"
mkdir -p "$(dirname "$HOME_DIR")"
mv "$tmp/arthurcode" "$HOME_DIR"
chmod +x "$HOME_DIR/index.js"

mkdir -p "$BIN_DIR"
ln -sf "$HOME_DIR/index.js" "$BIN_DIR/arthurcode"

printf 'installed to %s\n' "$HOME_DIR"
printf 'linked %s/arthurcode\n' "$BIN_DIR"

if ! command -v bun >/dev/null 2>&1; then
  printf '\narthurcode needs Bun to run, and it was not found on PATH.\n'
  printf 'Install it with:  curl -fsSL https://bun.sh/install | bash\n'
fi

case ":$PATH:" in
  *":$BIN_DIR:"*) printf '\nRun: arthurcode\n' ;;
  *) printf '\n%s is not on your PATH. Add it:\n  export PATH="%s:$PATH"\n' "$BIN_DIR" "$BIN_DIR" ;;
esac
