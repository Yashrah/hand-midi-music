# zones/ : a three-zone music room for The NODE

A visitor walks through the room and their whole body plays an ensemble. Movement decides how many notes and
what kind; a hidden scale and pulse decide exactly when and at what pitch. Where they stand decides the
instruments. Every note is one event that is both heard and drawn.

## Run

    python3 -m http.server 8001        # in the repo root, or inside this folder (it needs nothing outside it)
    http://localhost:8001/zones/       # press Start: the stand-in visitor plays the whole arc (78 s, loops)

Keys: `1` physical materials, `2` light only, `3` ink and paint, `4` stark geometry, `H` readout on/off.

| Link | What it is |
|---|---|
| `zones/` | preview: ceiling and both circles on one screen, with sound |
| `zones/?look=cycle` | the same, changing look each time the arc restarts |
| `zones/?panel=ceiling` | the ceiling LED (3840 x 1600; `&ch=1560` for the other figure); this page makes the sound |
| `zones/?panel=circle1&zone=1` | a circular LED belonging to zone 1 (`zone=1|2|3`); silent when a sounding page is open |
| `zones/?panel=circle2&zone=3` | the other circular LED |
| `zones/?role=view&room=X&relay=1` | bodies from a phone running `phone/?role=cam&room=X&relay=1` (not yet tried with a real phone) |

Other parameters: `speakers=2` (force stereo), `flipx=1` / `flipy=1` (which end of the room is the front
speaker pair / which side is left), `len=` `wid=` (room in metres, default 7 x 4), `res=` (drawing
resolution), `sound=0|1`, `camflip=1`. Panels on the same computer follow the sounding page directly; on
other computers add `&relay=1&room=X` to every link.

Test: `node zones/tests/engine.test.mjs` (the demo arc must bring the five roles in, in order, and take them
out in reverse; every pitch must be in the scale).

## The arrangement (all of it is in `config.js`)

Key of D, major pentatonic for every melody note, 92 bpm. The harmony (D, B minor, G, A sus; two bars each)
only moves while the pulse is sounding, so a still visitor hears one unchanging low D.

| Role | Enters when | Zone 1: mallets and plucked | Zone 2: voices and bells | Zone 3: orchestral |
|---|---|---|---|---|
| 1 low held tone | someone is in the room | vibraphone, low D, struck again each bar | organ, low D | double bass, low D |
| 2 ringing notes | a limb moves (one note per stretch of travel) | hands vibraphone, torso marimba, legs harp | hands celesta, torso and legs tubular bells | hands horn, torso cello, legs timpani |
| 3 quiet pulse | 6 s of continued movement | pizzicato strings and a low drum | celesta figure | cello, short bows |
| 4 sustained line | arms wide and moving smoothly | flute | choir | oboe |
| 5 accents | a limb moves suddenly; lands on the next eighth note | rolled harp chord and drum | bells with a choir chord | timpani, horns, cello |

- Legs low, torso middle, hands high: each limb has its own register; hand height picks the note.
- Ringing notes are never cut off: struck and plucked samples play to their own end where they were played,
  so walking on leaves the last zone's notes ringing behind.
- Before the pulse enters, ringing notes fall on a hidden sixteenth-note grid; once it sounds they lock to its eighth notes.
- Stopping: accents and the line need their movement, so they go first; the pulse stops after 2.2 s of
  stillness; the low tone stays.
- Balance: every instrument is first levelled to the same peak loudness measured from its samples, then each
  role gets a fixed offset (`roleDb`: low tone -9, ringing 0, pulse -10, line -5, accents +2 dB). These were
  set by reasoning and measurement, not by ear.
- Hand drums: the soundfont has no congas or frame drums, so `melodic_tom` stands in.
- Speakers: each note is panned to where it was played. Four outputs (FL FR RL RR): along the room's length
  between the front and rear pairs, across it between left and right. Two outputs: the room's length runs left to right.

## Picture

`looks.js` draws nothing but the notes that are sounding. A mark appears at the note's start time on the audio
clock (corrected for the output delay the browser reports), at the limb that played it, and its brightness
follows the loudness of that note's sample, measured when the sample loads. Role sets the kind of mark, zone
sets material and colour. The ceiling shows the room from above; a circle shows the body (the marks sit where
the limbs are) for its own zone, plus the middle zone, which lies between the two circles.

## Not made this weekend

- Instrument samples in `samples/`: FluidR3_GM soundfont by Frank Wen (MIT licence), as MP3s from
  Benjamin Gleitzman's midi-js-soundfonts (https://github.com/gleitz/midi-js-soundfonts).
- The sample loader in `audio.js` is adapted from this repo's `sampler.js`; the four-speaker output follows `stems.js`.
- MQTT.js (loaded only with `&relay=1`) and the public broker broker.emqx.io.
- No generated music or images; `tracks/` is not used.
