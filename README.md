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
