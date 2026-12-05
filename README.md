# node-hackathon

Hand-tracked live music. Current state: a single-page latency demo.

## Demo (`index.html`)

- A soft colour orb on a white screen; your hands show up as a 3D relief pushing through it.
- Pinch thumb + index to play a note. Each hand is its own voice (left hand is an octave lower).
- Controls per hand: height = pitch, finger openness = brightness, distance to camera = dry vs. spacious,
  tilt = shimmer and vibrato, left/right = pan.
- Tap the screen to play directly, as a touch-latency baseline.
- The top-left readout shows camera fps, inference time, frame age and audio output latency.

It is one static file (MediaPipe hand tracking + Web Audio + a WebGL shader). The camera needs HTTPS or
`localhost`, so serve it from any HTTPS static host, or locally with `python3 -m http.server`.
