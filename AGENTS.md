# node-hackathon: working notes

Static site, no build step. `index.html` is the shell; logic lives in ES modules next to it.

- Run: `python3 -m http.server 8001`, open `http://localhost:8001/?role=solo` (camera needs localhost or HTTPS).
- Test: `node tests/smoke.test.mjs && node tests/gestures.test.mjs` (stub DOM / Web MIDI / Web Audio; no browser).
- No camera: add `&demo=1` for synthetic hands. Jump to a state with `&profile=dvorak&look=oil&out=both`.
- Keys: `M` mode, `L` look, `H` hide UI, `Esc` all notes off.

Where things go (each is data-first, so most changes are one entry in one file):

| To change | Edit |
|---|---|
| A composer / mode (scales, harmony, instruments, default look) | `profiles.js` → `PROFILES` |
| A visual look (paint behaviour, colours, ground) | `visuals.js` → `LOOKS` |
| How notes and movement become marks | `marks.js` → `painters` |
| Gesture thresholds | `gestures.js` constants at the top |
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

