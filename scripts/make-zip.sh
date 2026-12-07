#!/usr/bin/env bash
# Decky "Zip'ten kur" (Gelistirici ayarlari) icin kurulum paketi uretir: out/<ad>.zip
set -e
cd "$(dirname "$0")/.."
NAME=$(python3 -c 'import json;print(json.load(open("plugin.json"))["name"])')
ZIP=$(echo "$NAME" | tr ' ' '-')
( command -v pnpm >/dev/null && pnpm run build ) || npx --yes pnpm run build
rm -rf out/pkg && mkdir -p "out/pkg/$NAME/dist"
cp plugin.json main.py package.json LICENSE README.md "out/pkg/$NAME/"
cp -r defaults/. "out/pkg/$NAME/"
cp -r dist/* "out/pkg/$NAME/dist/"
( cd out/pkg && python3 -c "import shutil,sys;shutil.make_archive('../'+sys.argv[1],'zip','.')" "$ZIP" )
rm -rf out/pkg; echo "out/$ZIP.zip hazir"
