# node-hackathon: working notes

Static site, no build step. `index.html` is the shell; logic lives in ES modules next to it.

- Run: `python3 -m http.server 8001`, open `http://localhost:8001/?role=solo` (camera needs localhost or HTTPS).
- Test: `node tests/smoke.test.mjs && node tests/gestures.test.mjs && node tests/take.test.mjs` (stubs; no browser).
- No camera: add `&demo=1` for synthetic hands. Jump to a state with `&profile=dvorak&look=oil&out=both`.
- Keys: `M` mode, `P` play style, `L` look, `H` hide UI, `R` record a take, `Esc` all notes off.
- Render a take: `node tools/render.mjs take.handtake --surface ceiling` (once: `cd tools && npm install && npx playwright install chromium`; needs ffmpeg).
- Live feel comes first: a lead voice's `dyn.attack` stays under ~0.03 s, and nothing heavy goes in `processResults` or `frame`.

Where things go (each is data-first, so most changes are one entry in one file):

| To change | Edit |
|---|---|
| A composer / mode (scales, harmony, instruments, default look) | `profiles.js` → `PROFILES` |
| A visual look (paint behaviour, colours, ground) | `visuals.js` → `LOOKS` |
| How notes and movement become marks | `marks.js` → `painters` |
| Take file layout (must match in recorder and renderer) | `take.js` → `O`, `FRAME` |
| Gesture thresholds | `gestures.js` constants at the top |
| How a hand starts and stops notes (pinch, open hand, strike, conduct) | `play.js` |
| MIDI channels / CC mapping | `midi.js` (`MIDI_CHANNELS`, `CC_MAP`), `profiles.js` (`SECTIONS`) |

Overview, art references and roadmap: `PROJECT.md`.

Other sessions work in this folder too (`shadow-room/` is not ours). Stage files by name, never `git add -A`,
and keep the exports it imports stable: `TIP`, `demoResult`, `profileById`.

Git: `main` is what GitHub Pages serves. Work on a branch, one idea per commit (a look, a mode, a fix),
so any experiment can be reverted on its own. Web MIDI needs Chrome, Edge or Firefox (not Safari).

Whole-body mode (`&body=1`, README has the details): `body.js` holds the tracking logic and every threshold (`BODY`);
it is pure, with no DOM, so `node tests/body.test.mjs` covers it. `bodycam.js` is the browser side: camera choice,
pose model, viewfinder. Without a camera: `?role=solo&body=1&demo=1`.
`groove.js` is the beat that movement earns (`FEEL`: tempo and patterns per mode); `node tests/groove.test.mjs`.

## Orchestrator

A second page, `orchestrator.html`: one conductor steers a self-playing stem track. `?role=solo|cam|view`,
`&surface=ceiling|circle1|circle2`, `&demo=1` (no camera), `&take=<url>`, `&room=`, `&audio=`, `&track=`,
`&rot=&mirror=&res=&peer=`. Try `http://localhost:8001/orchestrator.html?role=solo&demo=1`.
- `orient.js` — pose → facing/arms (`ORIENT` thresholds; `figure3d`/`demoFigure` are the synthetic conductor).
- `orchestrate.js` — features → per-stem level/brightness (`CONDUCT` thresholds; soft takeover, drop-vs-fade, tutti).
- `stems.js` — `loadTrack` (builtin render or `tracks/<name>/`) and `StemMixer` (stereo/quad panning).
- `roomview.js` — one WebGL shader for all surfaces; strictly clock-free (time is an argument) so takes render offline.
- `orchestrator.js` — the shell: hub clock, BroadcastChannel + PeerJS transport (`orchestra-<room>-hub`), HUD, take recording.
Tests: `node tests/orient.test.mjs && node tests/orchestrate.test.mjs`; headless check `node tools/orch-check.mjs`.


## Conduct Mars

A third page, `conduct.html`: a visitor conducts Holst's Mars, played live from `conduct/mars.json` through
samples in `conduct/sf/`. `?demo=1` (scripted conductor), `?mouse=1`, `&look=1..4`, `&panel=ceiling|circle1|circle2`,
`&role=view`. README section "Conduct Mars" has the rest.
- `conduct/gesture.js` — pose → beat, gesture size, sharpness (`GEST` thresholds; pure, `node tests/conduct.test.mjs`).
- `conduct/player.js` — playhead that only moves while conducted, tempo, the waiting rhythm, speakers (`PLAY`, `SECTIONS`).
- `conduct/looks.js` — the four looks on a 2D canvas; every mark is one sounding note.
