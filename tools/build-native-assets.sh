#!/usr/bin/env bash
set -euo pipefail

# Pass the installed Terser executable explicitly, or use the pinned npm package.
# Match upstream's class-name contract (native models depend on constructor names).
repo_root=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
asset_dir="$repo_root/apps/nextsnapmail/app/snappymail/v/2.38.2/static/js"
build() {
    local options=(--compress ecma=2020,drop_console=true --mangle --keep-classnames --format comments=false)
    if [[ -n "$terser" ]]; then
        node "$terser" "$asset_dir/$1.js" "${options[@]}" --output "$asset_dir/min/$1.min.js"
    else
        npx --yes --package terser@5.44.0 terser "$asset_dir/$1.js" "${options[@]}" --output "$asset_dir/min/$1.min.js"
    fi
    node --check "$asset_dir/min/$1.min.js"
}
terser=${1:-}
# boot.min.js is printed inside the page, so it needs no compressed copy.
build boot
build app
gzip -n -9 -c "$asset_dir/min/app.min.js" > "$asset_dir/min/app.min.js.gz"
brotli --force --quality=11 --output="$asset_dir/min/app.min.js.br" "$asset_dir/min/app.min.js"
