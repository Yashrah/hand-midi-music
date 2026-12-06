#!/bin/sh
# tools/stems.sh <song file> <name> [bpm]  -- split a song into the orchestrator's four stems.
# Runs demucs (htdemucs, cpu), cuts every stem to the same seamless loop, encodes mp3 256k and writes
# tracks/<name>/track.json. Without a bpm the detected tempo is written.
# The loop: silence and any fade-out are dropped, the cut starts on a beat and lasts a whole number of
# 4-bar phrases (at most MAXLEN seconds, default 180), and the audio that follows the cut is crossfaded
# into its first XFADE seconds (default 0.08) so the wrap continues the music. Needs librosa
# (~/.venvs/mrt); without it the stems are encoded uncut.
set -e
SONG=$1; NAME=$2; BPM=$3
[ -z "$SONG" ] || [ -z "$NAME" ] && { echo "usage: tools/stems.sh <song file> <name> [bpm]" >&2; exit 1; }
ROOT=$(cd "$(dirname "$0")/.." && pwd)
OUT="$ROOT/tracks/$NAME"
PY="${LOOP_PYTHON:-$HOME/.venvs/mrt/bin/python}"
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT
"$HOME/.venvs/demucs/bin/demucs" -n htdemucs -d cpu -o "$TMP" "$SONG"
BASE=$(basename "$SONG"); BASE="${BASE%.*}"
SEP="$TMP/htdemucs/$BASE"
mkdir -p "$OUT"
if "$PY" -c 'import librosa, soundfile' 2>/dev/null; then
  DETECTED=$("$PY" - "$SONG" "$SEP" "${BPM:-0}" "${MAXLEN:-180}" "${XFADE:-0.08}" <<'EOF'
import sys, numpy as np, librosa, soundfile as sf
song, sep, bpm, maxlen, xf = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4]), float(sys.argv[5])
y, sr = librosa.load(song, sr=22050, mono=True)
# usable span: not silent, and not the fade-out (1 s RMS more than 12 dB under the song's median)
rms = librosa.feature.rms(y=y, frame_length=sr, hop_length=sr // 4)[0]
t = np.arange(len(rms)) * 0.25
ok = np.flatnonzero(rms > np.median(rms) * 10 ** (-12 / 20))
lo, hi = max(0.0, t[ok[0]] - 0.5), min(len(y) / sr, t[ok[-1]] + 0.5)
kw = {'start_bpm': bpm} if bpm else {}
tempo, beats = librosa.beat.beat_track(y=y, sr=sr, units='time', **kw)
tempo = float(np.atleast_1d(tempo)[0])
beats = beats[(beats >= lo) & (beats <= hi - xf)]
n = (len(beats) - 1) // 16 * 16          # whole 4-bar phrases
while n > 16 and beats[n] - beats[0] > maxlen: n -= 16
if n < 16: sys.exit('stems.sh: fewer than 16 beats found, cannot place a loop')
# of the possible starts keep the cut whose two ends sound most alike (chroma + level), so the wrap is quiet
chroma = librosa.feature.chroma_stft(y=y, sr=sr, hop_length=512)
def near(tt):
    i = int(tt * sr / 512); return chroma[:, i:i + int(2 * sr / 512)].mean(axis=1)
best, score = 0, -1
for i in range(0, len(beats) - n):
    a, b = near(beats[i]), near(beats[i + n])
    s = float(a @ b / (np.linalg.norm(a) * np.linalg.norm(b) + 1e-9)) - 0.002 * i
    if s > score: best, score = i, s
start, end = float(beats[best]), float(beats[best + n])
for stem in ('other', 'vocals', 'bass', 'drums'):
    d, r = sf.read(f'{sep}/{stem}.wav', always_2d=True)
    a, b, k = int(start * r), int(end * r), int(xf * r)
    k = min(k, len(d) - b)
    cut = d[a:b].copy()
    w = np.linspace(0, 1, k)[:, None]
    cut[:k] = d[b:b + k] * np.cos(w * np.pi / 2) + cut[:k] * np.sin(w * np.pi / 2)
    sf.write(f'{sep}/{stem}.wav', cut, r)
print(f'loop {start:.3f}-{end:.3f} s = {end - start:.2f} s, {n} beats, {tempo:.1f} bpm detected', file=sys.stderr)
print(round(n * 60 / (end - start)))
EOF
)
  BPM=${BPM:-$DETECTED}
else
  echo "stems.sh: no librosa in $PY, stems left uncut (loop point not cleaned)" >&2
fi
BPM=${BPM:-124}
for pair in "other:synths" "vocals:vocals" "bass:bass" "drums:drums"; do
  src=${pair%%:*}; dst=${pair##*:}
  ffmpeg -y -loglevel error -i "$SEP/$src.wav" -c:a libmp3lame -b:a 256k "$OUT/$dst.mp3"
  vol=$(ffmpeg -hide_banner -i "$OUT/$dst.mp3" -af volumedetect -f null - 2>&1 | sed -n 's/.*mean_volume: \(.*\) dB/\1/p')
  echo "$dst: mean $vol dB"
  [ "${vol%.*}" -le -40 ] && echo "stems.sh: WARNING $dst is near silent" >&2
done
cat > "$OUT/track.json" <<EOF
{ "name": "$NAME", "bpm": $BPM, "stems": [
  {"id":"synths","file":"synths.mp3","bearing":0,"hue":45},
  {"id":"vocals","file":"vocals.mp3","bearing":90,"hue":200},
  {"id":"bass","file":"bass.mp3","bearing":180,"hue":285},
  {"id":"drums","file":"drums.mp3","bearing":270,"hue":15} ] }
EOF
echo "wrote $OUT"
