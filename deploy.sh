#!/bin/bash
# わんコメのプラグイン/テンプレートフォルダへ反映する
# （わんコメはシンボリックリンクを認識しないため実体コピーが必要）
# 反映後は、わんコメでプラグインを一度オフ→オン（または再起動）すると新しいコードになる
set -eu
SRC="$(cd "$(dirname "$0")" && pwd)"
OC="$HOME/Library/Application Support/onecomme"
PLUGIN="$OC/plugins/youtube-redirect-thanks"
TEMPLATE="$OC/templates/custom/redirect-thanks"

mkdir -p "$PLUGIN" "$TEMPLATE"
rsync -a --delete "$SRC/plugin.js" "$SRC/lib" "$PLUGIN/"
# 鍵と設定はコピーせず、プロジェクト側の secrets/ を指す
mkdir -p "$SRC/secrets"
chmod 700 "$SRC/secrets"
printf '%s\n' "$SRC/secrets" > "$PLUGIN/home.txt"
rsync -a --delete "$SRC/template/" "$TEMPLATE/"
echo "plugin   -> $PLUGIN"
echo "template -> $TEMPLATE"
