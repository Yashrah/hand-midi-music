#!/usr/bin/env python3
"""Build conduct/vsco/ from a checkout of VSCO-2 CE (https://github.com/sgossner/VSCO-2-CE, CC0): the string,
brass and percussion samples conduct.html plays. Only the notes Mars needs, two loudness layers, mono mp3.
Sustained samples are cut to a few seconds with a crossfaded loop so a held note can last as long as the score says.
usage: python3 tools/build-samples.py /path/to/VSCO-2-CE     (needs ffmpeg and numpy)"""
import sys, os, re, json, subprocess, numpy as np

SR = 44100
NOTE = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
# instrument -> (folder, {articulation: subfolder}). VSCO's file names are an octave below the sounding pitch.
PITCHED = {
    'violins': ('Strings/Violin Section', {'sus': 'susVib', 'short': 'Spic', 'pizz': 'Pizz', 'trem': 'Trem'}),
    'violas': ('Strings/Viola Section', {'sus': 'susvib', 'short': 'spic', 'pizz': 'pizz', 'trem': 'trem'}),
    'cellos': ('Strings/Cello Section', {'sus': 'susvib', 'short': 'spic', 'pizz': 'pizzT', 'trem': 'trem'}),
    'basses': ('Strings/Solo Contrabass', {'sus': 'SusVib', 'short': 'Spic', 'pizz': 'Pizz', 'trem': 'Trem'}),
    'horns': ('Brass/F Horn', {'sus': 'sus', 'short': 'stac'}),
    'trumpets': ('Brass/Trumpet', {'sus': 'sus', 'short': 'stac'}),
    'trombones': ('Brass/Tenor Trombone', {'sus': 'sus', 'short': 'stac'}),
    'tuba': ('Brass/Tuba', {'sus': 'sus', 'short': 'stac'}),
}
# unpitched: instrument -> {articulation: [files, soft to loud]}
UNPITCHED = {
    'snare': {'hit': ['Snare2-HitSN_v1_rr1_Sum', 'Snare2-HitSN_v5_rr1_Sum', 'Snare2-HitSN_v9_rr1_Sum'], 'roll': ['Snare2-rollSN_v1_rr1_Sum', 'Snare2-rollSN_v5_rr1_Sum']},
    'bass_drum': {'hit': ['BDrumNewhit_v2_rr1_Sum', 'BDrumNewhit_v5_rr1_Sum', 'BDrumNewhit_v7_rr1_Sum']},
    'cymbal': {'hit': ['susCymb1-hit_pp_rr1', 'susCymb1-hit_mp_rr1', 'susCymb1-hit_f_rr1', 'susCymb1-hit_fff_rr1']},
    'tam_tam': {'hit': ['gongHit_p', 'gongHit_mf', 'gongHit_f', 'gongHit_fff']},
}
RING = {'snare': 1.5, 'bass_drum': 4, 'cymbal': 7, 'tam_tam': 9}     # s kept of a hit

def decode(path):
    return np.frombuffer(subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', str(SR), '-f', 'f32le', '-'], capture_output=True, check=True).stdout, dtype=np.float32).copy()
def encode(x, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-c:a', 'libmp3lame', '-b:a', '96k', path], input=x.astype(np.float32).tobytes(), check=True)
def trim(x):                                   # drop the silence before the note, keep 5 ms of lead-in
    env = np.abs(x); on = np.argmax(env > env.max() * 0.03)
    return x[max(0, on - int(0.005 * SR)):]
def fade_out(x, sec):
    n = min(len(x), int(sec * SR)); x[-n:] *= np.linspace(1, 0, n) ** 2; return x
def rms(x): return float(np.sqrt(np.mean(x * x)) + 1e-9)
def sustained(x):
    """Head, then a loop [a, b] whose end is crossfaded into what came before its start. Returns (audio, a, b) in s."""
    x = trim(x)
    a, xf = int(1.0 * SR), int(0.6 * SR)
    usable = len(x) - int(0.8 * SR)             # stay clear of the player's own release at the end of the recording
    b = min(usable, int(4.2 * SR))
    if b - a < int(1.2 * SR):                   # too short to loop: play it once
        x = fade_out(x[:int(4 * SR)], 0.1); return x * (0.1 / rms(x)), 0, 0
    y = x[:b].copy()
    t = np.linspace(0, np.pi / 2, xf)
    y[b - xf:b] = x[b - xf:b] * np.cos(t) + x[a - xf:a] * np.sin(t)
    y = np.concatenate([y, y[a:a + int(0.15 * SR)]])          # past the loop end the file repeats its start, so a decoder offset cannot click
    return y * (0.1 / rms(y[a:b])), a / SR, b / SR
def short(x, keep=1.6):
    x = fade_out(trim(x)[:int(keep * SR)], 0.08)
    return x * (0.7 / (np.abs(x).max() + 1e-9))

def main(root, out='conduct/vsco', score='conduct/mars.json'):
    d = json.load(open(score)); man = {}; total = 0
    for inst, (folder, arts) in PITCHED.items():
        k = d['instruments'].index(inst); ms = [n[2] for n in d['notes'] if n[3] == k]
        lo, hi = min(ms) - 3, max(ms) + 3
        man[inst] = {}
        for art, sub in arts.items():
            files = {}
            for f in sorted(os.listdir(os.path.join(root, folder, sub))):
                m = re.search(r'_([A-G])(#?)(-?\d)_v(\d)(?:_r+(\d)|_(\d))?', f)
                if not m or not f.endswith('.wav') or (m.group(5) or m.group(6) or '1') != '1': continue
                midi = NOTE[m.group(1)] + (1 if m.group(2) else 0) + 12 * (int(m.group(3)) + 2)
                if lo <= midi <= hi: files.setdefault(midi, {})[int(m.group(4))] = f
            rows = []
            for midi, layers in sorted(files.items()):
                vs = sorted(layers); pick = [vs[0]] if len(vs) == 1 or art in ('pizz', 'trem') else [vs[0], vs[-1]]
                for l, v in enumerate(pick):
                    x = decode(os.path.join(root, folder, sub, layers[v]))
                    if art in ('sus', 'trem'): y, a, b = sustained(x)
                    else: y, a, b = short(x, 2.5 if art == 'pizz' else 1.6), 0, 0
                    name = f'{inst}/{art}_{midi}_{l}.mp3'; encode(y, os.path.join(out, name)); total += os.path.getsize(os.path.join(out, name))
                    rows.append([midi, l, round(a, 4), round(b, 4)])
            man[inst][art] = rows
            print(inst, art, len(rows), 'files, notes', sorted(files)[0] if files else None, '-', sorted(files)[-1] if files else None)
    for inst, arts in UNPITCHED.items():
        man[inst] = {}
        for art, names in arts.items():
            rows = []
            for l, n in enumerate(names):
                x = decode(os.path.join(root, 'Percussion', n + '.wav'))
                if art == 'roll': y, a, b = sustained(x)
                else: y, a, b = short(x, RING[inst]), 0, 0
                if art == 'hit': y = fade_out(y, RING[inst] * 0.4)
                name = f'{inst}/{art}_0_{l}.mp3'; encode(y, os.path.join(out, name)); total += os.path.getsize(os.path.join(out, name))
                rows.append([0, l, round(a, 4), round(b, 4)])
            man[inst][art] = rows
            print(inst, art, len(rows), 'files')
    json.dump(man, open(os.path.join(out, 'manifest.json'), 'w'), separators=(',', ':'))
    print(round(total / 1e6, 1), 'MB')

if __name__ == '__main__': main(sys.argv[1])
