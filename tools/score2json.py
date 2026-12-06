#!/usr/bin/env python3
"""MusicXML (score-partwise) -> the note file conduct.html plays.
usage: python3 tools/score2json.py planets.musicxml conduct/mars.json [bars]
bars: how many bars to take from the start (the OpenScore file holds the whole suite; Mars is the first 185).
Times are in quarter notes from the start. One entry per sounding note; identical notes of the same
instrument at the same instant are merged (n = how many desks play it)."""
import sys, json, re, xml.etree.ElementTree as ET

DYN = {'pppp': .07, 'ppp': .1, 'pp': .17, 'p': .26, 'mp': .36, 'mf': .48, 'f': .62, 'ff': .78, 'fff': .92, 'ffff': 1.0,
       'sf': .8, 'sfz': .8, 'fz': .8, 'fp': .3, 'sfp': .3}
STEP = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
SECTIONS = ['strings', 'woodwinds', 'brass', 'battery']
# part-name pattern -> (GM soundfont instrument, section)
# part-name pattern -> (instrument, section). How a note is played (tremolo, pizzicato, col legno, staccato)
# stays in its flags; the player picks the samples.
MAP = [(r'snare', 'snare', 3), (r'cymbal', 'cymbal', 3), (r'bass drum', 'bass_drum', 3), (r'tam-?tam', 'tam_tam', 3),
       (r'piccolo', 'piccolo', 1), (r'flute', 'flute', 1), (r'english horn', 'english_horn', 1), (r'oboe', 'oboe', 1),
       (r'clarinet', 'clarinet', 1), (r'bassoon', 'bassoon', 1), (r'horn', 'horns', 2), (r'trumpet', 'trumpets', 2),
       (r'trombone|tenor tuba', 'trombones', 2), (r'tuba', 'tuba', 2), (r'timpani', 'timpani', 3), (r'harp', 'orchestral_harp', 3),
       (r'organ', 'church_organ', 3), (r'contrabass', 'basses', 0), (r'cello', 'cellos', 0), (r'viola', 'violas', 0), (r'violin', 'violins', 0)]

def main(src, dst, bars_max=None):
    root = ET.parse(src).getroot()
    names = {sp.get('id'): sp.findtext('part-name') for sp in root.find('part-list').findall('score-part')}
    insts, notes, bars, tempo, parts_out = [], {}, [], [], []
    def inst(n):
        if n not in insts: insts.append(n)
        return insts.index(n)
    for pi, part in enumerate(root.findall('part')):
        name = names[part.get('id')]
        gm, sec = next(((g, s) for pat, g, s in MAP if re.search(pat, name, re.I)), ('violins', 0))
        parts_out.append(name)
        div, trans, t0, blen = 480, 0, 0.0, 5.0
        dyn, mode = .3, ''
        marks, wedges, raw, open_ties = [(-1.0, dyn)], [], [], {}
        wedge_on = None
        for m in part.findall('measure')[:bars_max]:
            cur = last = 0.0
            for el in m:
                if el.tag == 'attributes':
                    if el.find('divisions') is not None: div = int(el.findtext('divisions'))
                    if el.find('time') is not None: blen = int(el.findtext('time/beats')) * 4 / int(el.findtext('time/beat-type'))
                    tr = el.find('transpose')
                    if tr is not None: trans = int(tr.findtext('chromatic') or 0) + 12 * int(tr.findtext('octave-change') or 0)
                elif el.tag == 'backup': cur -= int(el.findtext('duration')) / div
                elif el.tag == 'forward': cur += int(el.findtext('duration')) / div
                elif el.tag == 'direction':
                    off = int(el.findtext('offset') or 0) / div
                    at = t0 + cur + off
                    for d in el.iter('dynamics'):
                        for x in d:
                            if x.tag in DYN: dyn = DYN[x.tag]; marks.append((at, dyn))
                    for w in el.iter('wedge'):
                        ty = w.get('type')
                        if ty in ('crescendo', 'diminuendo'): wedge_on = (at, ty)
                        elif ty == 'stop' and wedge_on: wedges.append((wedge_on[0], at, wedge_on[1])); wedge_on = None
                    for w in el.iter('words'):
                        s = (w.text or '').lower()
                        if 'col legno' in s: mode = 'legno'
                        elif 'pizz' in s: mode = 'pizz'
                        elif 'natural' in s or 'arco' in s: mode = ''
                    snd = el.find('sound')
                    if pi == 0 and snd is not None and snd.get('tempo'): tempo.append([round(at, 4), round(float(snd.get('tempo')), 2)])
                elif el.tag == 'note':
                    if el.find('grace') is not None or el.find('cue') is not None: continue
                    d = int(el.findtext('duration') or 0) / div
                    chord = el.find('chord') is not None
                    on = last if chord else cur
                    if not chord: last = cur; cur += d
                    p = el.find('pitch')
                    if el.find('rest') is not None or el.get('print-object') == 'no' or (p is None and el.find('unpitched') is None): continue
                    midi = 0 if p is None else 12 * (int(p.findtext('octave')) + 1) + STEP[p.findtext('step')] + int(float(p.findtext('alter') or 0)) + trans
                    ties = {t.get('type') for t in el.findall('tie')}
                    fl = 0
                    for a in el.iter('articulations'):
                        for x in a: fl |= {'staccato': 1, 'staccatissimo': 1, 'accent': 2, 'strong-accent': 2, 'tenuto': 16}.get(x.tag, 0)
                    if any(True for _ in el.iter('tremolo')) or any(True for _ in el.iter('trill-mark')): fl |= 4
                    if mode == 'legno': fl |= 8
                    if mode == 'pizz': fl |= 32
                    key = (midi, el.findtext('voice'), el.findtext('staff'))
                    if 'stop' in ties and key in open_ties:
                        n = open_ties.pop(key); n[1] = t0 + on + d - n[0]
                        if 'start' in ties: open_ties[key] = n
                        continue
                    n = [t0 + on, d, midi, fl]
                    raw.append(n)
                    if 'start' in ties: open_ties[key] = n
            if pi == 0: bars.append(round(t0, 4))
            t0 += blen
        if pi == 0: total = t0
        marks.sort()
        def level(t):
            lv = marks[0][1]; nxt = None
            for i, (mt, mv) in enumerate(marks):
                if mt <= t + 1e-6: lv = mv
                else: nxt = (mt, mv); break
            for a, b, ty in wedges:
                if a <= t <= b and b > a:
                    # a hairpin runs to the next marking; with none, it moves one dynamic step
                    tgt = nxt[1] if nxt and nxt[0] <= b + 1.01 and (nxt[1] > lv) == (ty == 'crescendo') else lv * (1.3 if ty == 'crescendo' else 0.75)
                    return lv + (tgt - lv) * (t - a) / (b - a)
            return lv
        for on, d, midi, fl in raw:
            k = (inst(gm), round(on * 480), midi, 1 if fl & 4 else 2 if fl & 40 else 0)   # tremolo and plucked notes stay apart
            v = min(1.0, level(on) * (1.15 if fl & 2 else 1))
            if k in notes:
                n = notes[k]; n[1] = max(n[1], d); n[5] = max(n[5], v); n[6] |= fl; n[7] += 1
            else: notes[k] = [round(on, 4), round(d, 4), midi, k[0], sec, v, fl, 1]
    out = sorted(notes.values(), key=lambda n: (n[0], n[2]))
    for n in out: n[1] = round(n[1], 4); n[5] = round(n[5], 3)
    tempo.sort()
    data = {'title': 'Mars, the Bringer of War', 'composer': 'Gustav Holst',
            'source': root.findtext('identification/source'), 'rights': root.findtext('identification/rights'),
            'sections': SECTIONS, 'instruments': insts, 'parts': parts_out, 'bars': bars, 'beats': total, 'tempo': tempo,
            'fields': ['beat', 'dur', 'midi', 'inst', 'section', 'level', 'flags', 'n'], 'flags': {'staccato': 1, 'accent': 2, 'tremolo': 4, 'col legno': 8, 'tenuto': 16, 'pizzicato': 32}, 'notes': out}
    json.dump(data, open(dst, 'w'), separators=(',', ':'))
    print(len(out), 'notes', len(bars), 'bars', total, 'beats', insts, tempo)

if __name__ == '__main__': main(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else None)
