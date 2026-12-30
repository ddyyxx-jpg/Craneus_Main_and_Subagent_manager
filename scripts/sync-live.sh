#!/usr/bin/env bash
# Sync this bundle into the running web profile as the "live" alias package.
#
# Why the alias: the DSH web process that was running when this plugin was first
# installed had already cached a failing ESM import for the package name
# "dsh-api-hub". Node's ESM cache cannot be invalidated from in-process reloads,
# so the working runtime bundle is installed under the distinct name
# "dsh-api-hub-live". A freshly started DSH resolves the canonical name fine.
set -euo pipefail
SRC="$(cd "$(dirname "$0")/.." && pwd)"
PROFILE="${DSH_PROFILE_DIR:-$HOME/.dsh/profiles/web}"
BUNDLES="$PROFILE/bundles"
CANON="$BUNDLES/dsh-api-hub"
LIVE="$BUNDLES/dsh-api-hub-live"
mkdir -p "$BUNDLES"
rsync -a --delete --exclude node_modules --exclude '*.tgz' --exclude .dsh-module-fallback "$SRC/" "$CANON/"
rm -rf "$LIVE"
cp -a "$CANON" "$LIVE"
python3 - "$LIVE" <<'PY'
import json, pathlib, sys
dst = pathlib.Path(sys.argv[1])
pkg = json.loads((dst / 'package.json').read_text())
pkg['name'] = 'dsh-api-hub-live'
(dst / 'package.json').write_text(json.dumps(pkg, ensure_ascii=False, indent=2) + '\n')
client = (dst / 'client.js').read_text()
client = client.replace("  id: 'dsh-api-hub',", "  id: 'dsh-api-hub-live',")
client = client.replace("    const PKG = 'dsh-api-hub'", "    const PKG = 'dsh-api-hub-live'")
(dst / 'client.js').write_text(client)
host = (dst / 'index.js').read_text()
host = host.replace("const PKG = 'dsh-api-hub'", "const PKG = 'dsh-api-hub-live'")
host = host.replace("export const name = 'api-hub'", "export const name = 'api-hub-live'")
(dst / 'index.js').write_text(host)
patch = (dst / 'cordis.patch.yml').read_text()
patch = patch.replace('    - id: api-hub\n', '    - id: api-hub-live\n').replace("name: 'dsh-api-hub'", "name: 'dsh-api-hub-live'")
(dst / 'cordis.patch.yml').write_text(patch)
PY
echo "synced $SRC -> $CANON and $LIVE"
