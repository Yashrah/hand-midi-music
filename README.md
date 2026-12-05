# node-hackathon

Hand-tracked live music. Current state: a single-page latency demo.

## Demo (`index.html`)

- Pinch thumb + index to play a note; raise or lower the hand to change it.
- Each hand is its own voice (left hand is an octave lower).
- Tap the screen to play directly, as a touch-latency baseline.
- The top-left readout shows camera fps, inference time, frame age and audio output latency.

It is one static file (MediaPipe hand tracking + Web Audio + canvas). The camera needs HTTPS or
`localhost`, so serve it from any HTTPS static host, or locally with `python3 -m http.server`.
