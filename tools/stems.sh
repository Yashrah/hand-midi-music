#!/bin/sh
# tools/stems.sh <song file> <name> [bpm]  -- split a song into the orchestrator's four stems.
# Runs demucs (htdemucs, cpu), encodes each stem to mp3 256k, writes tracks/<name>/track.json.
set -e
SONG=$1; NAME=$2; BPM=${3:-124}
[ -z "$SONG" ] || [ -z "$NAME" ] && { echo "usage: tools/stems.sh <song file> <name> [bpm]" >&2; exit 1; }
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT="$ROOT/tracks/$NAME"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
"$HOME/.venvs/demucs/bin/demucs" -n htdemucs -d cpu -o "$TMP" "$SONG"
BASE=$(basename "$SONG"); BASE="${BASE%.*}"
SEP="$TMP/htdemucs/$BASE"
mkdir -p "$OUT"
for pair in "other:synths" "vocals:vocals" "bass:bass" "drums:drums"; do
  src=${pair%%:*}; dst=${pair##*:}
  ffmpeg -y -loglevel error -i "$SEP/$src.wav" -c:a libmp3lame -b:a 256k "$OUT/$dst.mp3"
done
cat > "$OUT/track.json" <<EOF
{ "name": "$NAME", "bpm": $BPM, "stems": [
  {"id":"synths","file":"synths.mp3","bearing":0,"hue":45},
  {"id":"vocals","file":"vocals.mp3","bearing":90,"hue":200},
  {"id":"bass","file":"bass.mp3","bearing":180,"hue":285},
  {"id":"drums","file":"drums.mp3","bearing":270,"hue":15} ] }
EOF
echo "wrote $OUT"
