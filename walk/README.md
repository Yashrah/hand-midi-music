# walk/ — walk into the orchestra

"I walked around the room and left an orchestra behind me."

Four corners, four instrument families (front-left strings, front-right winds, rear-left brass, rear-right harp),
one per speaker. Walking toward a corner brings that family up. Inside a corner your hand height picks the note
(snapped to the chord of the current bar) and movement makes it sound. When you walk away, the last phrase you
played stays in that corner and loops. A part nobody revisits fades (6 minutes by default).

## Run

    cd walk && python3 -m http.server 8011      # ES modules need a server; opening the file directly will not work
    http://localhost:8011/?role=demo             # sound + stand-in visitor + all three screens in one window

Click once to start the sound. Keys: `F` (or `1`-`4`) speed of the stand-in visitor ×1 ×2 ×4 ×8, `R` restart the arc,
`X` clear all phrases, `H` hide the text. Click the ceiling picture to walk with the mouse; scroll (or `W`/`S`) moves
the hand; `A` gives control back to the stand-in visitor.

## One link per screen

Open the sound page first, then the silent screens **in the same browser** (they listen on a BroadcastChannel):

    ?role=demo&panel=ceiling          the room from above: four pools, the phrase held in each, the visitor's path
    ?role=view&panel=circle1&c1=0,1   the section nearest circle 1 as a figure (corners 0 and 1)
    ?role=view&panel=circle2&c2=3,2   the same for circle 2 (corners 3 and 2)

Corner numbers: 0 front-left, 1 front-right, 2 rear-left, 3 rear-right. A circle shows the corner being played if it
is one of its own, otherwise the loudest of its corners.

| Link option | Meaning | Default |
|---|---|---|
| `role` | `demo` = makes the sound and runs the visitor, `view` = silent screen | `demo` |
| `panel` | `ceiling`, `circle1`, `circle2`, `all` | `all` |
| `c1`, `c2` | corners each circle follows | `0,1` and `3,2` |
| `ceilw`, `ceilh` | ceiling LED pixels | `3840`, `1600` |
| `res` | canvas scale against the real pixel size | `0.5` (`0.33` for `all`) |
| `size` | metres between speakers | `4` |
| `speakers` | `4` or `2` to force; otherwise 4 when the output device offers 4 channels | auto |
| `order` | output channel of each corner | `0,1,2,3` (FL FR RL RR) |
| `fade` | seconds for an unvisited part to fade out | `360` |
| `speed`, `t` | visitor speed and start time in the arc (s) | `1`, `0` |
| `room` | name shared by the sound page and its screens | `node` |
| `label=0`, `hud=0` | hide the caption on the circles / the text readout | shown |

## Sound

- Tempo 80, one loop = 4 bars = 32 eighth notes, one chord per bar (D, Bm, G, A). Every note starts on an eighth
  and is a chord tone of its bar, and a phrase always replays in the bar it was played in, so parts cannot clash.
- With 4 output channels each corner goes to its own channel (discrete, one compressor per channel). With 2,
  left corners go left and right corners right; the rear pair is quieter and duller.
- Samples load from `walk/samples/` (47 files, 1.1 MB, committed) and only fall back to the network when a file is
  missing, so venue Wi-Fi does not matter for the sound. The readout shows how many came from each.

## Files

`index.html` shell, links, keys · `engine.js` clock, key, corner parts, loop recording · `audio.js` samples and
speaker routing · `sim.js` the stand-in visitor's route · `draw.js` the two pictures.

## Credits (not written this weekend)

- Instrument samples: FluidR3_GM soundfont by Frank Wen, as MP3s from
  [gleitz/midi-js-soundfonts](https://github.com/gleitz/midi-js-soundfonts) (MIT). Copies are in `samples/`.
- The load-every-third-semitone-and-pitch-shift scheme and the per-channel compressor layout follow `../sampler.js`
  and `../stems.js` in this repo.
