#!/usr/bin/env python3
# Builds this folder from VSCO-2 Community Edition (CC0, github.com/sgossner/VSCO-2-CE): real instrument
# recordings, cut to 7 s, mono, leading silence removed. VSCO's octave labels are an octave low for every
# set but the harp (checked by measuring A-labelled files), so each set carries an octave offset. Needs ffmpeg, numpy, and a clone at /tmp/vsco (tree only).
import subprocess, math, re, json, os, urllib.parse, urllib.request, numpy as np
BASE = 'https://raw.githubusercontent.com/sgossner/VSCO-2-CE/master/'
FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
SETS = {  # name: (folder in VSCO, filename filter, lowest and highest pitch to keep)
    'violins': ('Strings/Violin Section/susVib/', '_v2', 52, 86, 12),
    'flute': ('Woodwinds/Flute/susvib/', '_1.wav', 64, 96, 12),
    'horn': ('Brass/F Horn/sus/', '_v2_1', 40, 77, 12),
    'harp': ('Strings/Harp/', '_mf', 45, 90, 0),
    'cellos': ('Strings/Cello Section/susvib/', '_v3_1', 33, 43, 12),
}
tree = subprocess.run(['git', '-C', '/tmp/vsco', 'ls-tree', '-r', '--name-only', 'HEAD'], capture_output=True, text=True).stdout.splitlines()
def pcm(f, ss, t, sr=22050):
    raw = subprocess.run(['ffmpeg', '-loglevel', 'error', '-ss', str(ss), '-t', str(t), '-i', f, '-ac', '1', '-ar', str(sr), '-f', 'f32le', '-'], capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32)
def pitch(f, ss):
    x = pcm(f, ss, 0.5); x = x - x.mean(); ac = np.correlate(x, x, 'full')[len(x) - 1:]
    lo, hi = int(22050 / 2500), int(22050 / 40); thr = 0.8 * ac[lo:hi].max(); i = lo
    while i < hi and not (ac[i] > thr and ac[i] >= ac[i - 1] and ac[i] >= ac[i + 1]): i += 1
    return 69 + 12 * math.log2(22050 / i / 440)
index = {}
NOTE = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
for name, (folder, filt, lo, hi, off) in SETS.items():
    os.makedirs(name, exist_ok=True); index[name] = []
    files = [p for p in tree if p.startswith(folder) and p.endswith('.wav')]
    for p in sorted(files, key=lambda p: filt not in p):  # preferred take first, any take where it is missing
        lab = re.search(r'_([A-G])(#?)(\d)[_.]', p)
        if not lab: continue
        src = '/tmp/vsco-dl/' + p.replace('/', '_'); os.makedirs('/tmp/vsco-dl', exist_ok=True)
        if not os.path.exists(src): urllib.request.urlretrieve(BASE + urllib.parse.quote(p), src)
        x = pcm(src, 0, 20); peak = np.abs(x).max(); start = max(0, np.argmax(np.abs(x) > peak * 0.03) / 22050 - 0.005)
        mi = NOTE[lab[1]] + (1 if lab[2] else 0) + 12 * (int(lab[3]) + 1) + off; m = pitch(src, start + (0.15 if name == 'harp' else 0.8))
        if mi < lo or mi > hi or mi in index[name]: continue
        out = f'{name}/{FLAT[mi % 12]}{mi // 12 - 1}.mp3'
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-ss', f'{start:.3f}', '-t', '7', '-i', src, '-ac', '1', '-ar', '44100',
                        '-af', f'volume={0.7 / peak:.3f},afade=t=out:st=6:d=1', '-b:a', '80k', out], check=True)
        index[name].append(mi); print(name, p.split('/')[-1], '->', out, f'measured {m:.2f}')
    index[name].sort()
json.dump(index, open('index.json', 'w'))
