#!/usr/bin/env bash
# Rebuild the self-contained deck from src/. Needs curl + internet (fetches React, ReactDOM,
# and Babel standalone from unpkg and inlines them into a single offline-capable HTML file).
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p .libs
curl -sL https://unpkg.com/react@18.3.1/umd/react.production.min.js -o .libs/react.js
curl -sL https://unpkg.com/react-dom@18.3.1/umd/react-dom.production.min.js -o .libs/react-dom.js
curl -sL https://unpkg.com/@babel/standalone@7.26.4/babel.min.js -o .libs/babel.js
OUT=relevnt-networking-copilot.html
{
  echo '<!doctype html><html lang="en"><head><meta charset="utf-8"/>'
  echo '<meta name="viewport" content="width=device-width, initial-scale=1"/>'
  echo '<title>relevnt - networking co-pilot</title>'
  printf '<style>\n'; cat src/app.css; printf '\n</style>\n'
  echo '</head><body><div id="root"></div>'
  printf '<script>\n'; cat .libs/react.js; printf '\n</script>\n'
  printf '<script>\n'; cat .libs/react-dom.js; printf '\n</script>\n'
  printf '<script>\n'; cat .libs/babel.js; printf '\n</script>\n'
  for f in 01-tweaks 02-data 03-engine 04-screens 05-app; do
    printf '<script type="text/babel" data-presets="react">\n'; cat "src/$f.jsx"; printf '\n</script>\n'
  done
  echo '</body></html>'
} > "$OUT"
echo "built $OUT"
