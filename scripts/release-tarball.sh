#!/usr/bin/env bash
# Builds the release tarball locally (CI runs the same script on linux-x64):
#   release/yuki-web-vX.Y.Z-<os>-<arch>.tar.gz and .sha256
# Layout: yuki-web-vX.Y.Z/{package.json, server/dist/main.js, public/, node_modules/ (production)}.
# Native modules (better-sqlite3) are built for the machine running this script, so a tarball
# for a Linux server must be built on linux-x64 (the release workflow does that).
set -euo pipefail

cd "$(dirname "$0")/.."
version=$(node -p "require('./package.json').version")
tag="v${version}"
case "$(uname -s)" in
  Linux) os=linux ;;
  Darwin) os=darwin ;;
  *) os=$(uname -s | tr '[:upper:]' '[:lower:]') ;;
esac
case "$(uname -m)" in
  x86_64 | amd64) arch=x64 ;;
  arm64 | aarch64) arch=arm64 ;;
  *) arch=$(uname -m) ;;
esac
name="yuki-web-${tag}"
out="release"
stage="${out}/stage"

if [ "${SKIP_BUILD:-}" != "1" ]; then
  pnpm build
fi
test -f server/dist/main.js || { echo "server/dist/main.js missing: run pnpm build"; exit 1; }
test -f public/index.html || { echo "public/index.html missing: run pnpm build"; exit 1; }

rm -rf "${stage}"
mkdir -p "${stage}/${name}/server"
cp package.json pnpm-lock.yaml README.md CHANGELOG.md "${stage}/${name}/"
cp -R server/dist "${stage}/${name}/server/dist"
cp -R public "${stage}/${name}/public"
printf '%s\n' "${tag}" > "${stage}/${name}/.yuki-web-version"

# Production dependencies only, as a flat node_modules (no symlinks to break in the tarball).
(
  cd "${stage}/${name}"
  pnpm install --prod --frozen-lockfile --config.node-linker=hoisted --ignore-scripts=false
  rm -f pnpm-lock.yaml
)

# Smoke checks: no broken links, the native module loads, the entry point parses.
if find "${stage}/${name}" -xtype l 2>/dev/null | grep -q .; then
  echo "broken symlinks in the staged tree"
  exit 1
fi
(cd "${stage}/${name}" && node -e "const D = require('better-sqlite3'); new D(':memory:').close()")
node --check "${stage}/${name}/server/dist/main.js"

file="${name}-${os}-${arch}.tar.gz"
tar -C "${stage}" -czf "${out}/${file}" "${name}"
(cd "${out}" && { command -v sha256sum >/dev/null && sha256sum "${file}" || shasum -a 256 "${file}"; } > "${file}.sha256")
rm -rf "${stage}"
echo "${out}/${file}"
echo "${out}/${file}.sha256"
