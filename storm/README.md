# storm/ — the room makes a thunderstorm

Every person the camera finds is a cloud on the ceiling. Moving feeds it; standing still lets it thin out and the
sky clear. Clouds that come close merge. Enough updraft and cloud water builds charge, and lightning jumps inside
a cloud or between two.

Static page, no build step: `python3 -m http.server 8001`, then

- Ceiling (the sky, makes the sound): `http://localhost:8001/storm/?demo=4&panel=ceiling&size=3840x1600`
- Circles: `…/storm/?demo=4&panel=circle1` and `…&panel=circle2` (silent; they follow the ceiling's lightning when
  they run in the same browser on the same computer)
- With the phone tracker instead of the demo: start `phone/?role=cam&room=node&relay=1` on the phone and open
  `storm/?room=node&relay=1&panel=ceiling`. **Only the relay route is implemented, not the direct (PeerJS) link.**

| Option | Default | Meaning |
|---|---|---|
| `demo` | `2` when there is no `relay` | 0–6 simulated people |
| `act` | `mix` | `stand`, `walk`, `wave`, or `mix` (each person changes every 8 s) |
| `panel` | `ceiling` | `ceiling`, `circle1`, `circle2` |
| `view` | ceiling `sky`, circles `window` | `sky`, `window` (the land outside with the room's storm seen from the side), `own` (close view of one person's cloud), `radar` (rain rate, charge, wind grid), `ground` (the wet ground under the rain) |
| `face` | circle1 `90`, circle2 `270` | which way a `window` looks out, in degrees: 0 = along the room away from the phone, 90 and 270 = the two long walls. A guess until the panels' real places are known |
| `size` | the window | drawing size in pixels, e.g. `3840x1600` or `3840x1560` (the two sources disagree) |
| `res` | `1`, lowered by itself under 45 fps | share of that size actually drawn |
| `grid` | `384x160` | simulation grid |
| `len`, `wid`, `front` | `8`, `4`, `0,2` | room in metres and the phone's place, as in `phone/` |
| `spin` | `0.03` | how fast the storm's bands cross the sky: bands that pass a point per second at full storm; `0` holds them still |
| `km` | `3` | how many km of sky the room's long side stands for; sets how long thunder takes |
| `spk` | `4` | side of the speaker square in metres (assumed centred in the room, channels FL, FR, RL, RR, front = the phone's wall) |
| `flipx`, `flipy` | off | mirror the picture if the screen is mounted the other way round |
| `relay`, `room` | – | as in `phone/` |
| `cams` | `front` | name of the one phone to listen to (only the first name is used; two cameras are not combined yet) |
| `sound=0`, `ui=0` | – | no sound; no readout |

Keys: `0`–`6` people, `Q` stand, `W` walk, `E` wave, `R` mix, `V` view, `H` hide the readout.

## What is simulated, and how honestly

The model is one horizontal layer of air seen from below, not a 3-D atmosphere. Numbers are in grid cells and
tuned by eye; nothing here is calibrated against real storms.

| Part | Status |
|---|---|
| Horizontal wind | **Physical model**: incompressible flow on a grid, semi-Lagrangian advection and Jacobi pressure projection (Stam, *Stable Fluids*, 1999). |
| Inflow and outflow | **Simplified**: with one layer there is no vertical axis, so the updraft `w` is a number per cell. The projection makes the wind converge under rising air and spread out under sinking air (mass balance). This is what pulls two clouds together and what makes the gust front under rain. |
| Buoyancy | **Simplified**: `w` grows with warmth, is held back by the weight of cloud and rain, and rising air cools against a stable background. |
| Condensation, latent heat | **Simplified**: vapour above a saturation value condenses and warms the air; cloud in dry air evaporates. The saturation value drops where air rises (stand-in for cooling by ascent); there is no real temperature or pressure. |
| Rain | **Simplified** (Kessler-style): cloud water above a threshold turns to rain, rain collects cloud, falls out, cools the air and drags it down. |
| Sideways spread of cloud where air rises | **Invented** to stand in for outflow at the top of the cloud, which one layer cannot carry. |
| Charge | **Invented layout, physical idea**: charging rate ∝ updraft × cloud water. The core keeps the negative charge and the positive is put in a ring around it. Real storms separate charge vertically. |
| Lightning | **Physical model on an invented field**: potential from the charge (Poisson equation); when the field passes a threshold a channel grows by the dielectric breakdown model (Niemeyer, Pietronero, Wiesmann 1984), then neutralises the charge along it. All strikes are in-cloud or cloud-to-cloud; there are no ground strikes. |
| Drawing | Not physical: cloud water → brightness and darkness, noise for texture. |
| The rolling storm (bands) | **Invented, drawing only**: at full storm the ceiling is the underside of a storm much bigger than the room, as someone looking up would see it: long, gently curved, broken bands cross it (the storm's middle is off beyond a corner), each with a darker leading edge (after shelf and roll clouds) and a torn, lumpy underside behind it. The bands move slowly outward across the sky. The simulation has no rotation and no bands; it only decides how far the storm has come and where the middle of the cloud is. |
| Clear → cumulus → rolling storm → clear | **Invented, drawing only**: one number (`STAGE` in `main.js`) follows the simulated cloud and rain with a lag (12 s up, 18 s down). Low: each person's cumulus in a blue sky. Rising: stretches of band appear near the clouds and the sky greys. Full: bands cover the sky. It runs back the same way when people stop. |

People (`people.js`): a person is warmth and moisture at their floor position; walking speed and wrist speed set
how much (`PEOPLE`). Arm movement adds wind and turbulence. Nothing special-cases two people: their clouds merge
through the inflow.

## Events for sound

`main.js` sends events as a `storm` event on `window` and on `new BroadcastChannel('storm-<room>')`:

```js
new BroadcastChannel('storm-node').onmessage = e => e.data
// { type: 'lightning', t, x, y, u, v, energy, kind, lengthM, thunderDelayS: [s per speaker] }
//     x, y in room metres; u, v 0..1; energy 0..1; kind 'inside a cloud' | 'between clouds'
// { type: 'state', t, intensity, people, regions: { cols: 4, rows: 2, rain: [8], wind: [8] }, speakers: [{ rain, wind }] }
//     10 times a second; rain and wind 0..1 (scaled by eye)
```

`audio.js` is a placeholder (noise for rain and wind, a noise burst for thunder), one chain and one compressor per
speaker, thunder delayed per speaker by its distance from the strike at the `km` scale. Stereo when the output
has fewer than 4 channels.

## Files

`sim.js` GPU simulation and drawing (`P` = every constant) · `lightning.js` channel growth (`L`) · `people.js`
demo crowd and tracker · `audio.js` · `main.js` the page. Test: `node tests/storm.test.mjs`.

## How the sky is drawn (not simulated)

The simulation gives one cloud-water value per cell. The sky view turns that into a thickness of cloud overhead and
shades it with one rule from real clouds: light comes through thin cloud (bright) and is blocked by thick cloud (dark base).
Everything finer than a cell is drawn noise, not physics: the rounded heaps of young cumulus, the billows of the storm base,
and the grey deck that fills the gaps between people's clouds as the storm matures. Rain is drawn as a pale curtain that hides the base.
A shelf cloud at the outflow edge is not drawn yet.

The `window` view (the circles' default) is scenery, drawn the same way: a field, a wooded ridge and far hills are invented.
The sky in it is the simulated cloud layer seen at a slant from just beyond the opposite wall, so a cloud over someone standing
towards that panel's wall shows towards the horizon in that window. Grey rain shafts are the simulated rain added up along each line of sight,
drops streak the glass when it rains where the viewer stands, and each strike the ceiling makes is drawn from the cloud base to the ground
in the direction it happened. The cloud base height, eye height and the shape of the bolt in this view are invented.
