# Hand Music: project doc

NODE "Human in the Loop" hackathon, Dec 4–6 2026. Team repo: `hbeyer1/node-hackathon` (GitHub Pages serves `main`).
This doc covers the `yash/midi-out` branch. Run / test commands are in `AGENTS.md`.

## The idea

A visitor's hands play an orchestra and, in the same gesture, paint an abstract picture of what they played.
Nothing happens without the human: silence leaves an empty canvas, still hands leave a cold fire.
A **mode** decides how it sounds (a composer's language, or techno); a **look** decides how it is painted
(a painter's language). The hands themselves are never shown in the composition looks.

## Target rooms (from NODE's spec sheet and what we were told on site)

| Track | Room | Surfaces | Delivery |
|---|---|---|---|
| 2 Audio-Visual (our submission) | The NODE, about 7 × 4 m | ceiling LED 3840 × 1560; two circular LEDs 1920 × 1904 | one **pre-rendered** piece per surface; 4 speakers in a square, about 4 m apart |
| 3 Interactive | Exhibition 2 | three blended projectors, 8640 × 2160 (4:1) | live |

Track 2 is pre-rendered, so the live app is the instrument we perform on and record from. Not yet confirmed
with staff: file format, frame rate, and whether audio is stereo or 4-channel.

## How it works

```
camera ─ MediaPipe hands ─┬─ gestures.js  pinches, fist, wave, beat, speed
(or phone over WebRTC,    │
 or demo.js fake hands)   ├─ sound   profiles.js → orchestra.js (sampler.js) | techno.js | synth (index.html)
                          │            └─ midi.js → IAC Driver → Logic (optional, per-section channels)
                          └─ picture marks.js (notes + movement → marks) → visuals.js (paint buffer → screen)
```

| File | Role |
|---|---|
| `index.html` | shell: camera loop, pitch mapping, HUD, buttons, networking, the original synth and Orb |
| `gestures.js` | gesture features from 2-D landmarks |
| `play.js` | **play styles**: pinch, open hand, strike, conduct |
| `profiles.js` | **modes** as data: scales, harmony rule, instruments per hand, dynamics, default look |
| `sampler.js` / `orchestra.js` | FluidR3_GM instruments; per-hand player with harmonizer and MIDI mirror |
| `techno.js` | 16-step drum machine, stabs, drop, tempo from conducting |
| `midi.js` | Web MIDI out, note tracking, panic |
| `visuals.js` | **looks** as data + the WebGL paint engine |
| `marks.js` | painters: turn the frame's notes and movement into strokes, discs, rings, blocks |
| `demo.js` | synthetic hands (`?demo=1`) |
| `take.js` | records what the paint engine is fed each frame (`R`); file format and aspect remapping |
| `render.html`, `tools/render.mjs` | repaint a take at a surface's resolution; write H.264 or ProRes with ffmpeg |
| `tests/` | Node tests with stub DOM / MIDI / audio |
| `shadow-room/` | a separate experiment by another session; it imports `TIP` (gestures.js), `demoResult` (demo.js) and `profileById('takemitsu')` (profiles.js), so keep those stable |

## Modes

Synth (original) · Takemitsu · Dvořák · Pärt · Debussy · Stravinsky · Egyptian (maqam, with quarter-tones) · Techno · Custom.
Gestures and channel maps are in `README.md`.

## Play styles (`P`)

| Style | How you play | Good for |
|---|---|---|
| Pinch | thumb + index pinch holds a note; height is pitch | precise melodies |
| Open hand | an open hand sings, a fist is silence | long relaxed lines, no finger work |
| Strike | a downward stroke plays the note at that height; harder is louder; hold still to stop | plucked and percussive sounds, techno stabs |
| Conduct | the music plays itself, one melody step per beat of the right hand; bigger beats are louder; an open left hand brings in the bass, a fist cuts it off; stop beating and it stops | visitors who don't want to "play notes" |

Any style works with any mode and look.

## Looks and where they come from

| Look | Default for | After | What the music does |
|---|---|---|---|
| Weave | Egyptian, Custom | Anni Albers, Gunta Stölzl (Bauhaus weaving) | the piece is woven as it is played: time along the cloth, pitch across it, thread colour by instrument family |
| Fugue | Dvořák | Kupka, *Amorpha, Fugue in Two Colours* (1912); the Delaunays | a note is a disc, its chord the rings around it, a melody the line between discs |
| Field | Pärt | Rothko, Frankenthaler | held notes soak wide soft bands into the ground at their register |
| Script | (pick with Look) | Twombly; Klee's "polyphonic" lines | the path of the playing hand is the line; harmony voices run alongside |
| Kline | (pick with Look) | Franz Kline | the same line with a wide dry brush |
| Signal | Techno | Ryoji Ikeda, Bridget Riley | the drum machine prints a barcode; hands draw traces |
| Fire | Stravinsky (*The Firebird*) | none | movement is fuel: frequent movement raises the temperature, flames grow taller and whiter |
| Stream | Takemitsu | his water and garden pieces | pigment dropped in a current; register, density and waving change the water |
| Watercolour | Debussy | none | pigment drops bleeding on paper |
| Ink, Oil, Veil, Scratch, Shadow, Strobe | (pick with Look) | none | older looks where the hand's shadow is the brush |
| Orb | Synth | the team's original | unchanged |

Why these pairings: Takemitsu wrote pieces after Klee and Redon; Kupka (Czech, like Dvořák) painted fugues;
Klee and Kandinsky treated painting as polyphony; Albers titled a late print series *Orchestra*.

## From a live performance to the Track 2 files

1. Play live. Press `R` to start and `R` to stop. Two files download: `take-HHMMSS.handtake` (the picture) and `.webm` (the sound).
2. Render each surface from the same take, so all three stay in sync with the sound:

```
node tools/render.mjs take.handtake --surface ceiling                 --audio take.webm --out ceiling.mp4
node tools/render.mjs take.handtake --surface circle --window left    --out circle1.mp4
node tools/render.mjs take.handtake --surface circle --window right   --out circle2.mp4
```

The take stores the paint engine's inputs, not pixels, so recording costs nothing live and the render is exact at
any size. On a wider surface the picture is spread out, not stretched: positions move, discs and strokes keep their
shape. `--window left|right` gives each circle one half of the picture. Scrolling looks (Weave, Signal) always use
the whole picture, and show more history on a wider screen. The Orb look cannot be recorded. Measured on the M1 Pro:
about 0.5 s a frame for the ceiling and 0.2 s for a circle, so a 3-minute piece at 30 fps takes roughly 45 + 20 + 20 minutes.

## Status

Working and tested in Node: MIDI out, modes, harmonizer, gestures, quarter-tones. Looks were checked by screenshot
with synthetic hands in headless Chromium. Not yet verified: real-camera feel of each look, frame rate on the
laptop with tracking running, sound quality of the sampled orchestra in a room, Logic end to end.

## Next

1. Tune looks and gesture thresholds with real hands.
2. Confirm with NODE staff: file format, frame rate, stereo or 4-channel sound. Then record the real take.
3. Audio out for the room: 4-channel panning, or stems bounced from Logic.
4. True 3-D from MediaPipe `worldLandmarks` (palm facing, finger curl) with smoothing.
5. Conduct mode: a generated phrase that follows the baton hand's tempo and dynamics.
