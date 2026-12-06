# node-hackathon

Hand-tracked live music. Current state: a single-page latency demo.

## Demo (`index.html`)

- A soft colour orb on a white screen; your hands show up as a 3D relief pushing through it.
- Pinch thumb + index to play a note. Each hand is its own voice (left hand is an octave lower).
- Controls per hand: height = pitch, finger openness = brightness, distance to camera = dry vs. spacious,
  tilt = shimmer and vibrato, left/right = pan.
- Tap the screen to play directly, as a touch-latency baseline.
- The top-left readout shows camera fps, inference time, frame age and audio output latency.

### Phone as camera, separate screen

Open the same page on two devices with the same room code:

- Phone: `?role=cam&room=node` — runs the camera and hand tracking, sends the hand landmarks.
- Screen: `?role=view&room=node` — draws the visuals and plays the sound. Any number of screens can join.

The devices talk directly over WebRTC (PeerJS), using PeerJS's public server only to find each other, so
there is no backend to deploy. `&peer=host:port` points both at a self-hosted PeerJS server instead.
Without a `role` the page offers all three modes, including everything on one device (`?role=solo`).

It is one static file (MediaPipe hand tracking + Web Audio + a WebGL shader). The camera needs HTTPS or
`localhost`, so serve it from any HTTPS static host, or locally with `python3 -m http.server`.

## Modes, orchestra and MIDI (branch `yash/midi-out`)

The **Mode** button cycles profiles: **Synth** (the original), then composers from `profiles.js`
(Takemitsu, Dvořák, Pärt, Debussy, Stravinsky), **Techno**, and **Custom**. A profile is plain data:
scales, a harmony rule, which instruments each hand cycles through, dynamics, a "wave" layer and a
colour palette. Orchestral sounds are FluidR3_GM samples streamed from gleitz.github.io (MIT) and
loaded on demand, so the first notes of a new mode can take a few seconds (the HUD shows `loading`).

Gestures (both hands, composer modes):

| Gesture | Does |
|---|---|
| Thumb + index pinch | play; height = pitch, hold and move for legato |
| Thumb + middle pinch | next instrument for that hand |
| Thumb + ring pinch | toggle the harmonizer (chord tones on other sections) |
| Thumb + pinky pinch | octave up / down / normal |
| Fist | cut-off: silence that hand |
| Wave side to side | breath/noise swell, tremolo or bell scatter, depending on the composer |
| Open fingers / distance / tilt / left-right | brightness, dry-wet, shimmer, pan (as before) |

Techno: right hand height rides the filter, right pinch = stab chord, conducting beats set the tempo;
left pinch = bass note, left height = hat density, left fist = drop. Waving either hand builds a riser.

**Out** cycles Synth → MIDI → Both. MIDI goes to the port in the dropdown (macOS: enable the IAC
Driver in Audio MIDI Setup > Window > Show MIDI Studio, then Logic receives it). Channels: Synth mode
right/left/tap = 1/2/3; orchestra = one channel per section in `SECTIONS` order (violin 1 …
celesta 16); techno drums 10, bass 11, stabs 12. Esc or hiding the tab sends all notes off.
Load with `?profile=dvorak&out=both` to start in a mode.

## Whole-body mode (branch `yash/whole-body`)

For people dancing in a room instead of pinching at a laptop. Add `&body=1`, or tap **Tracking: hands** on the start
screen. MediaPipe's pose model tracks up to three bodies and `body.js` turns them into the two "hands" the rest of the
app already plays, so every mode, look and MIDI route works unchanged.

| The dancer | What it does |
|---|---|
| Moves a raised hand | plays; stopping, or dropping the hand, lets the note ring out. There is no pinch |
| Hand height on their own body | pitch: hip = lowest note, just above the head = highest, at any distance from the camera |
| Arms wide / pulled in | brighter / darker |
| Sharp downward stroke | strikes the note again |
| Steps closer or farther | changes instrument (far, middle, near = 1st, 2nd, 3rd entry of that voice's list in `profiles.js`) and makes it drier / more spacious |
| Full turn | a run up the scale |

One person plays both voices, one per arm. With two or more people in view, the two who move most get a voice each.
Looks that draw the hand (Orb, Ink, Shadow, …) draw the dancer's upper body instead; the composition looks put their
marks where the dancer's hand is.

**Camera.** Body mode asks for the rear camera. The **Camera** button (or `C`) steps through the cameras the device has
and remembers the choice; it works in hand mode too. Three ways to point a camera at the room:

- Phone as camera, laptop as screen: `?role=cam&body=1&room=node` on the phone (the page must be served over HTTPS),
  `?role=view&room=node` on the screen.
- iPhone as the Mac's camera (Continuity Camera): `?role=solo&body=1` on the Mac at `localhost`, then pick the iPhone
  with **Camera**. No HTTPS and no network link.
- Any webcam: `?role=solo&body=1`.

Put the camera where the screen is, facing the dancers (`&mirror=0` if it has to sit behind them). A body is picked up
once it fills about a third of the picture height, so one camera covers a patch a few metres deep, and the dancers
need light on them. The viewfinder in the corner shows each body's zone and size: stand on your floor marks, read the
sizes, and pass the two boundaries as `&zones=0.47,0.62` (far→middle, middle→near). Other options: `&people=3`,
`&model=lite|full|heavy`, `&camera=rear|front|<part of a camera's name>`. With no camera at all,
`?role=solo&body=1&demo=1` plays two synthetic dancers.

Every threshold is in `BODY` at the top of `body.js`. Tests: `node tests/body.test.mjs`.

## Groove (same branch)

Rhythm for the modes that have no beat of their own. **Groove** (or `G`, or `&groove=0|1|2`) steps through
off → beat → beat + lock. It comes on by itself in body mode.

- **beat**: percussion that follows how much the room moves. Nobody moving is silence, a little movement brings a low
  drum on the bar, more fills in the mode's pattern, and a sharp stroke is an accent at once. Each mode has its own
  tempo and pattern in `FEEL` at the top of `groove.js` (Egyptian plays maqsum, Takemitsu one drum a bar), and a mode
  can carry its own `groove: {...}` in `profiles.js`. Tempo leans towards the dancers' bounce when it is steady.
- **beat + lock** (body mode): a dancer's pitch changes only on eighth notes, so a sweep of the arm lands in time.

Techno keeps its own drum machine and ignores the groove. Drums mirror to MIDI channel 10 (36 low, 37 mid, 70 shaker,
47 accent) when Out includes MIDI. Tests: `node tests/groove.test.mjs`.


## Orchestrator (branch `yash/orchestrator`)

A separate page (`orchestrator.html`): the room plays a track by itself, split into stems that sit at
compass bearings around one conductor in the middle. Facing a stem selects it; the arms then set its
volume and brightness, and the room's ceiling and circle LEDs draw the mix around them.

| The conductor | What it does |
|---|---|
| Turns to face a stem | selects it (nearest bearing wins, with hysteresis) |
| Raises or lowers the arms | the selected stem's volume follows — but only once the arms meet or cross its current level, so it never jumps |
| Turns away | the level stays: bring stems in one at a time and they hold |
| Arms wide or pulled in | brighter / darker, while the level is held |
| Arms at the sides | hands off: nothing moves, you can walk |
| Quick arm drop | keeps the level where it was (a slow lowering fades the stem out instead) |
| Both arms held overhead | tutti: every stem swells to full |

Open `orchestrator.html` (served over HTTP like the main page; camera needs localhost or HTTPS):

- `?role=solo` — camera, mix, surface view and sound on one device. Add `&demo=1` for a scripted conductor
  instead of a camera (starts by itself), `&audio=0` to mute.
- `?role=cam` — the hub only: camera, HUD compass, packet broadcast. `&demo=1` works here too.
- `?role=view&surface=ceiling` — a surface page for the LED room; also `circle1` / `circle2`. Views start
  without a tap, listen on BroadcastChannel (same machine) and PeerJS (`orchestra-<room>-hub`, `&peer=host:port`
  for a self-hosted server). `&audio=1` gives them sound. `&room=`, `&track=`, `&rot=`, `&mirror=`, `&res=`
  tune the surface; `&model=lite|full|heavy` picks the pose model; `&camera=` picks a camera.

**The team's phone as the camera** (what the team already tested in the NODE room): open the team page on
the phone, `https://hbeyer1.github.io/node-hackathon/?role=cam&room=<room>` (rear ultra-wide camera by
default), and on the laptop `orchestrator.html?role=solo&phone=front&room=<room>`. The phone runs MoveNet and
sends 13 body keypoints over PeerJS, exactly as it does for the team's screen; `phoneWorld` in `orient.js`
rebuilds the facing direction from them (shoulder width for how far round, the nose and the shoulders' order
for front or back, the direction of the turn to carry it through "back to the phone"). A second phone at
the back wall (`?role=cam&cam=back` on the phone, `&phone=front,back` here) starts 180° round and fuses
like the cameras below. `&phoneroom=` if the phone uses a different room code. Use a room code of your own
so the team's screen and this page don't fight over the same phone name. Press `F` once while facing front.
Limits: one phone cannot tell a stand-still facing 150° from 210° (its back is a mirror image), so it
relies on the direction of the turn; a back phone removes that.

More cameras are optional: `&cams=<part>[,<part>…]` opens every camera whose label contains each part
(`&cams=S3` picks up all four YoloCams; `&camera=` / `&camera2=` are the same list of one or two) and
fuses their facing estimates, so the reading stays good when the conductor stands side-on to one lens.
Put them about 90° apart — one per wall or corner — each seeing the whole body, and press `F` once while
facing front; the angle between the cameras calibrates itself. `&demo=1&cams=demo,demo,demo,demo` runs
the path without hardware. With three or more cameras the `lite` pose model is used unless `&model=` says
otherwise, and inference is round-robin inside a per-frame budget.

Keys on the hub: `F` calibration ("this direction is front now", saved per room), `C` next camera,
`R` record/stop a take (downloads `take-HHMMSS.conduct.json`), `H` hide the HUD, `0`/`1` mute/open everything.

### Tracks

`?track=builtin` is the default four-stem loop (lead / pad / bass / drums at bearings 0/90/180/270).
Make a track from any song:

    tools/stems.sh song.mp3 mytrack 140        # demucs + ffmpeg -> tracks/mytrack/

then `?track=mytrack`. Stems map synths/vocals/bass/drums to bearings 0/90/180/270 with their own hues;
`stems.js` decodes them, computes per-stem RMS envelopes at 60 Hz (the room views pulse with them) and
pans them — stereo, or constant-power quad when the audio output has 4 channels.

### Takes and offline rendering

`R` on the hub records every published packet; the file replays on any view with `&take=<url>`, no hub
needed. A view with no hub for 4 s falls back to `takes/default.conduct.json` if it exists, until a hub
appears. Render a take to video at each surface's native resolution:

    node tools/orch-render.mjs take.conduct.json --surface ceiling            # 3840x1560
    node tools/orch-render.mjs take.conduct.json --surface circle1 --seconds 10
    node tools/orch-render.mjs take.conduct.json --surface circle2 --channels 4   # quad WAV+MP4

Not yet verified: a real camera and real PeerJS links between machines have only been exercised in
headless Chromium, and the 4-channel output path has only been rendered offline, not heard on the room's
speaker square.

Tests: `node tests/orient.test.mjs && node tests/orchestrate.test.mjs`; headless end-to-end:
`node tools/orch-check.mjs` (`--net` adds the PeerJS path).

## Conduct Mars (`conduct.html`)

A visitor conducts a real orchestral piece: Holst's "Mars, the Bringer of War", played live from the score
through sampled instruments. The piece does not play by itself. With nobody moving it holds on the 5/4
rhythm, very quietly, on the bass note of the bar it stopped in; it moves forward only while someone beats.

| The conductor | What changes |
|---|---|
| Beats with the arms | the piece advances; stop and it comes to rest and waits, then takes the bar again |
| Beats faster or slower | tempo, 0.55x to 1.4x of the written tempo, eased over about 0.7 s |
| Makes larger gestures | loudness and brightness of the whole orchestra |
| Moves sharply or smoothly | note length and attack (staccato and tenuto marks in the score are kept) |
| Turns to a corner and raises or lowers the arms | that section's level (strings front left, woodwinds front right, brass rear right, percussion/harps/organ rear left) |
| Holds both arms overhead | every section to full |

Fixed: the notes, the orchestration and the written dynamics the gestures scale.

    python3 -m http.server 8001
    http://localhost:8001/conduct.html?demo=1        scripted conductor (waits, hesitant start, build, stop)
    http://localhost:8001/conduct.html?mouse=1       the mouse is the baton: up/down beats, left/right turns
    http://localhost:8001/conduct.html               camera (MediaPipe pose, needs a network for the model)

- `&panel=ceiling|circle1|circle2` one room surface full-window (default: a preview of all three);
  `&role=view&panel=...` a silent surface that follows the hub page on the same machine (BroadcastChannel).
  `&ceilh=1560` ceiling height in pixels (default 1600), `&res=1` native resolution, `&rot=`, `&mirror=1`.
- `&look=1..4` or keys `1`-`4`: materials, light, ink, geometry. Arrow keys jump four bars, `Home` restarts,
  `F` sets "this is front", `H` hides the text. `&bar=` start bar, `&audio=0`, `&speakers=2` forces stereo.
- Sound: one section per speaker (FL FR RL RR) when the output has four channels, otherwise stereo.
- Files: `conduct/gesture.js` (beat, size, sharpness from pose; the demo conductor), `conduct/player.js`
  (playhead, tempo, the waiting rhythm, samples, speakers), `conduct/looks.js` (the four looks),
  `conduct/mars.json` (the notes), `conduct/sf/` and `conduct/vsco/` (samples). Test: `node tests/conduct.test.mjs`.
- `&samples=fluid` plays everything pitched through FluidR3_GM (no snare, cymbal, bass drum or tam-tam), to
  compare with the default: VSCO-2 CE for strings, brass and percussion, FluidR3_GM for the rest.
- Rebuild the notes from the OpenScore MusicXML of the whole suite (Mars is its first 185 bars):
  `python3 tools/score2json.py planets.musicxml conduct/mars.json 185`, then `python3 tools/fetch-soundfont.py`
  (FluidR3 notes into `conduct/sf/`) and `python3 tools/build-samples.py /path/to/VSCO-2-CE` (`conduct/vsco/`).

Credits: Gustav Holst, "Mars, the Bringer of War" from The Planets (composed 1914-16, published 1921).
Score: OpenScore edition transcribed by Frank Luna, Mark Pearse and Douglas Robb, marked CC0
(https://musescore.com/openscore/scores/5271023), taken from the COMREF dataset's copy of that file.
Samples: VSCO-2 Community Edition by Versilian Studios (Sam Gossner, Simon Dalzell), CC0,
https://github.com/sgossner/VSCO-2-CE (strings, brass, snare, bass drum, cymbal, tam-tam); FluidR3_GM by
Frank Wen (MIT) via https://github.com/gleitz/midi-js-soundfonts (woodwinds, timpani, harps, organ).
