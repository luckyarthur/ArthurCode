#!/usr/bin/env bash
# Package the built CLI into a self-contained release tarball.
#
# The tarball carries the bundle plus the OpenTUI packages it deliberately does
# NOT bundle — including the platform-native sidecar — so the installed copy
# needs no package manager and no network. That sidecar is per-platform, so each
# tarball is too: the name carries os-arch and install.sh picks the match.
#
# Bun is still required to *run* the result (the wrapper is `#!/usr/bin/env bun`
# and the bundle calls Bun.file/serve/write). Only `bun build --compile` would
# remove that, at ~69 MB per platform.
#
# Usage: scripts/package-cli-release.sh [output-dir]
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CLI_DIR="$ROOT/apps/cli"
OUT_DIR="${1:-$ROOT/release}"

# Map uname to the suffix @opentui publishes its sidecars under.
case "$(uname -s)" in
  Darwin) OS=darwin ;;
  Linux)  OS=linux ;;
  *) echo "unsupported OS: $(uname -s)" >&2; exit 1 ;;
esac
case "$(uname -m)" in
  arm64|aarch64) ARCH=arm64 ;;
  x86_64|amd64)  ARCH=x64 ;;
  *) echo "unsupported architecture: $(uname -m)" >&2; exit 1 ;;
esac
PLATFORM="$OS-$ARCH"
SIDECAR="@opentui/core-$PLATFORM"

echo "packaging for $PLATFORM"

# Always build fresh, so a release can't ship a stale bundle. This also bakes in
# SERVER_URL from the root .env (see apps/cli/scripts/build.ts).
(cd "$ROOT" && bun run build:cli)

STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT
APP="$STAGE/arthurcode"
mkdir -p "$APP"

cp "$CLI_DIR/dist/index.js" "$CLI_DIR/dist/index.bundle.js" "$CLI_DIR/dist/package.json" "$APP/"
chmod +x "$APP/index.js"

# Materialise the dependency tree with a real install rather than hand-copying
# packages. The closure is deeper than it looks — @opentui/react pulls
# react-reconciler and needs react, @opentui/core pulls yoga-layout, marked and
# others — and picking packages by hand silently ships a broken tree. Installing
# from the generated manifest also fetches the right $SIDECAR automatically,
# because it is an optionalDependency of @opentui/core.
#
# Outside the repo, so the workspace's isolated linker doesn't apply and every
# entry lands as a real directory (a tarball of symlinks would not survive).
(cd "$APP" && bun install --no-save)
rm -rf "$APP/bun.lock" "$APP/bun.lockb"

if [ ! -d "$APP/node_modules/$SIDECAR" ]; then
  echo "expected $SIDECAR in the install tree — wrong platform?" >&2
  exit 1
fi

mkdir -p "$OUT_DIR"
TARBALL="$OUT_DIR/arthurcode-$PLATFORM.tgz"
tar -czf "$TARBALL" -C "$STAGE" arthurcode

echo "wrote $TARBALL ($(du -h "$TARBALL" | cut -f1))"
