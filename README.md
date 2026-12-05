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

