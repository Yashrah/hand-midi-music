#!/usr/bin/env python3
"""Download the FluidR3_GM notes conduct.html needs into conduct/sf/ so the page works without a network.
Every 3rd semitone across each instrument's range in the note file. usage: python3 tools/fetch-soundfont.py"""
import json, os, urllib.request, concurrent.futures as cf
BASE = 'https://gleitz.github.io/midi-js-soundfonts/FluidR3_GM'
FLAT = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
d = json.load(open('conduct/mars.json'))
# score instrument -> FluidR3_GM instruments that can play it (the string articulations are separate GM instruments)
GM = {'violins': ['string_ensemble_1', 'tremolo_strings', 'pizzicato_strings'], 'violas': ['string_ensemble_1', 'tremolo_strings', 'pizzicato_strings'],
      'cellos': ['cello', 'tremolo_strings', 'pizzicato_strings'], 'basses': ['contrabass', 'pizzicato_strings'], 'horns': ['french_horn'],
      'trumpets': ['trumpet'], 'trombones': ['trombone'], 'tuba': ['tuba'], 'snare': [], 'cymbal': [], 'bass_drum': [], 'tam_tam': []}
jobs, manifest, span = [], {}, {}
for k, name in enumerate(d['instruments']):
    ms = [n[2] for n in d['notes'] if n[3] == k]
    for gm in GM.get(name, [name]):
        lo, hi = span.get(gm, (999, 0)); span[gm] = (min(lo, min(ms)), max(hi, max(ms)))
for gm, (lo, hi) in span.items():
    keys = list(range(max(21, lo - 1), min(108, hi + 1) + 1, 3))
    manifest[gm] = keys
    for m in keys: jobs.append((gm, m))
def get(j):
    name, m = j
    fn = f'{FLAT[m % 12]}{m // 12 - 1}.mp3'
    out = f'conduct/sf/{name}/{fn}'
    os.makedirs(os.path.dirname(out), exist_ok=True)
    if not os.path.exists(out): urllib.request.urlretrieve(f'{BASE}/{name}-mp3/{fn}', out)
    return os.path.getsize(out)
with cf.ThreadPoolExecutor(12) as ex: sizes = list(ex.map(get, jobs))
json.dump(manifest, open('conduct/sf/manifest.json', 'w'), separators=(',', ':'))
print(len(jobs), 'files', round(sum(sizes) / 1e6, 1), 'MB')
