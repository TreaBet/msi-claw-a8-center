#!/usr/bin/env bash
# Derler (gerekirse) ve Decky'nin plugin klasorune kurar.
# CachyOS / Bazzite / SteamOS: Decky varsayilan olarak ~/homebrew altindadir (DECKY_HOME ile degistirilir).
set -e
cd "$(dirname "$0")"
NAME=$(python3 -c 'import json;print(json.load(open("plugin.json"))["name"])')
TARGET="${DECKY_HOME:-$HOME/homebrew}/plugins/$NAME"
[ -d "$(dirname "$TARGET")" ] || { echo "Decky bulunamadi: $(dirname "$TARGET") (DECKY_HOME ayarlayin)"; exit 1; }

if command -v pnpm >/dev/null; then PNPM=pnpm; elif command -v npx >/dev/null; then PNPM="npx --yes pnpm"; else PNPM=""; fi
if [ -n "$PNPM" ]; then
  $PNPM install --frozen-lockfile && $PNPM run build
elif [ ! -f dist/index.js ]; then
  echo "Node/pnpm yok ve dist/ yok. Hazir zip kurun (README) ya da Node kurun."; exit 1
else
  echo "Node/pnpm yok, hazir dist/ kullaniliyor."
fi

sudo mkdir -p "$TARGET/dist"
sudo cp -f plugin.json main.py package.json LICENSE README.md "$TARGET/"
sudo cp -rf defaults/. "$TARGET/"
sudo cp -rf dist/* "$TARGET/dist/"
sudo systemctl restart plugin_loader
echo "$NAME kuruldu, Decky yeniden baslatildi."
