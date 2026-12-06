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
`X` clear all phrases, `T` one harp note per speaker in turn (FL, FR, RL, RR) to check the wiring, `H` hide the text. Click the ceiling picture to walk with the mouse; scroll (or `W`/`S`) moves
the hand; `A` gives control back to the stand-in visitor.

## With a camera (a real visitor)

Open `phone/` on the phone as before with `&relay=1`, then the sound page with `role=live` and the same `room=`:

    phone:  …/phone/?role=cam&room=node&relay=1
    sound:  …/walk/?role=live&room=node

One phone gives across-the-room from where the person is in the picture and depth from how tall their torso looks.
The readout shows that torso size: stand next to the phone and put the number in `&near=`, stand at the far wall and
put it in `&far=`. `&mirror=1` swaps left and right, `&flipdepth=1` swaps near and far, `&cam=` is the phone's name
(`front` by default). Hand height and movement use the same measures as `phone/config.js` (`pitch`, `move`).

## One link per screen

Open the sound page first, then the silent screens. In the same browser they need nothing more. On other computers
add `&relay=1` to the sound page and to every screen (state then travels over the public MQTT relays `phone/` uses):

    ?role=demo&panel=ceiling          the room from above: four pools, the phrase held in each, the visitor's path
    ?role=view&panel=circle1&c1=0,1   the section nearest circle 1 as a figure (corners 0 and 1)
    ?role=view&panel=circle2&c2=3,2   the same for circle 2 (corners 3 and 2)

Corner numbers: 0 front-left, 1 front-right, 2 rear-left, 3 rear-right. A circle shows the corner being played if it
is one of its own, otherwise the loudest of its corners.

| Link option | Meaning | Default |
|---|---|---|
| `role` | `demo` = sound + stand-in visitor, `live` = sound + phone camera, `view` = silent screen | `demo` |
| `relay` | `1` = also use the MQTT relays (always on for `live`); or a `wss://` address | off |
| `near`, `far`, `mirror`, `flipdepth`, `cam` | camera placement, see above | `0.3`, `0.1`, off, off, `front` |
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
- `quadcheck.html` renders the 4-speaker routing offline and prints which channel each corner reaches.
- Samples load from `walk/samples/` (47 files, 1.1 MB, committed) and only fall back to the network when a file is
  missing, so venue Wi-Fi does not matter for the sound. The readout shows how many came from each.

### Second sound set: `&sound=real`

Recordings of real instruments (violin section, flute, French horn, harp, cello section) from VSCO-2 Community
Edition, 7 s per note, played from their own attack and never looped, plus a small generated room reverb on each
corner (`&reverb=0..1`, default 0.3 with this set, 0 without). 44 files, 3 MB, in `samples-real/`, local only.
`samples-real/build.py` is how they were cut. The default stays FluidR3_GM until someone has compared them by ear.

## Files

`index.html` shell, links, keys · `engine.js` clock, key, corner parts, loop recording · `audio.js` samples and
speaker routing · `net.js` relay and camera reading · `sim.js` the stand-in visitor's route · `draw.js` the two pictures.

## Credits (not written this weekend)

- `samples-real/`: VSCO-2 Community Edition by Versilian Studios (Sam Gossner), CC0, from
  github.com/sgossner/VSCO-2-CE, cut and converted to MP3 by `samples-real/build.py`.
- Instrument samples: FluidR3_GM soundfont by Frank Wen, as MP3s from
  [gleitz/midi-js-soundfonts](https://github.com/gleitz/midi-js-soundfonts) (MIT). Copies are in `samples/`.
- MQTT.js 5.17.0 from unpkg (MIT), loaded only when the relay is used; public relays broker.emqx.io and broker.hivemq.com.
- The camera page is `../phone/` (the team build); `walk/` only reads the keypoints it sends.
- The load-every-third-semitone-and-pitch-shift scheme and the per-channel compressor layout follow `../sampler.js`
  and `../stems.js` in this repo.

## duet.html: two people, one at each circle

A second idea on the same sound and screen code. `duet.html?role=demo` runs two stand-in players. A gesture leaves
its side as a note and crosses the ceiling; two gestures sent together meet and tie a knot (a held chord the room
keeps repeating). At full closeness there is a 4-bar storm, every tie is cut, one of the two fades and a new
colour and instrument arrives. Mouse: left half of the window moves the left person, right half the right.
`K` starts the storm, `X` clears, `A` gives both back to the stand-ins. `panel=`, `role=view`, `relay=1`,
`speakers=`, `order=` work as on the main page. `role=live` listens for two `phone/` cameras named `left` and
`right` (`camL=`, `camR=`); that path has not been run. Run on one machine with scripted input: mouse takeover, `K`, and the three `role=view` panel pages in separate tabs.
