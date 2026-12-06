// Every musical and room choice in one place. Edit, save, reload.
// Pitches are MIDI numbers. Speeds are torso lengths per second (shoulder line to hip line = 1).
export const CONFIG = {
  room: { len: 7, wid: 4 },            // metres (team notes, not confirmed with staff); &len= &wid= override
  ceiling: { w: 3840, h: 1600 },       // NODE website; team notes say 1560: &ch=1560
  circle: { w: 1920, h: 1904 },
  bpm: 92,
  key: 2,                              // D
  scale: [0, 2, 4, 7, 9],              // major pentatonic: every melody note comes from here
  // harmony moves only while the pulse is sounding: one chord per 2 bars
  chords: [
    { root: 2, fifth: 9, third: 6, tones: [2, 6, 9] },     // D
    { root: 11, fifth: 6, third: 2, tones: [11, 2, 6] },   // B minor
    { root: 7, fifth: 2, third: 11, tones: [11, 2, 4] },   // G (melody takes B D E)
    { root: 9, fifth: 4, third: 2, tones: [9, 4, 11] },    // A sus
  ],
  barsPerChord: 2,
  // ---- when each role enters ----
  move: {
    vMin: { hand: 0.5, leg: 0.4, torso: 0.3 },     // slower than this = still
    step: { hand: 0.7, leg: 0.55, torso: 1.1 },    // distance travelled per ringing note
    sudden: { hand: 5, leg: 3.5, torso: 3.2 },     // speed reached within suddenMs = an accent
    suddenMs: 160,
    pulseAfterS: 6,      // moving this long brings the pulse in
    stillS: 2.2,         // still this long takes the pulse out
    wide: 2.0,           // wrists this far apart…
    wideHigh: 0.6,       // …and both at least this high above the hips (shoulders = 1) = wide
    lineAfterS: 1.2, lineOffS: 1.5, lineMaxV: 3.5,
    accentGapS: 0.45,
    maxRingPerStep: 3,
  },
  // target loudness of each role against the ringing notes (dB); instruments are levelled from their samples first
  roleDb: { 1: -9, 2: 0, 3: -10, 4: -5, 5: 2 },
  reverb: { seconds: 2.4, wet: 0.22 },
  master: 0.5,
  // ---- the three zones along the room's length ----
  // ring: [instrument, lowest, highest] per limb. sustain: seconds for bowed/blown notes used as single notes.
  zones: [
    { id: 'mallets', name: 'mallets and plucked strings', hue: 40,
      drone: { inst: 'vibraphone', midi: 50, struck: true, every: 16 },
      ring: { hand: ['vibraphone', 62, 86], torso: ['marimba', 50, 74], leg: ['orchestral_harp', 38, 57] },
      // one entry per eighth note of the bar: [instrument, chord degree, octave base, loudness]
      pulse: [
        [['pizzicato_strings', 'root', 38, .8], ['melodic_tom', 'fix', 43, .55]], [],
        [['pizzicato_strings', 'fifth', 45, .5]], [['melodic_tom', 'fix', 50, .3]],
        [['pizzicato_strings', 'root', 50, .65]], [['melodic_tom', 'fix', 50, .25]],
        [['pizzicato_strings', 'fifth', 45, .5], ['melodic_tom', 'fix', 43, .45]], [['pizzicato_strings', 'third', 50, .4]],
      ],
      line: { inst: 'flute', lo: 67, hi: 86 },
      accent: [['orchestral_harp', 'root', 38, 1], ['orchestral_harp', 'fifth', 50, .8], ['orchestral_harp', 'third', 57, .8], ['orchestral_harp', 'root', 62, .9], ['melodic_tom', 'fix', 41, .9]],
      roll: 0.03 },
    { id: 'voices', name: 'voices and bells', hue: 200,
      drone: { inst: 'church_organ', midi: 38, every: 8, bright: 500 },
      ring: { hand: ['celesta', 72, 96], torso: ['tubular_bells', 57, 76], leg: ['tubular_bells', 45, 57] },
      pulse: [
        [['celesta', 'root', 62, .7]], [['celesta', 'fifth', 62, .4]], [['celesta', 'root', 74, .5]], [['celesta', 'fifth', 62, .4]],
        [['celesta', 'third', 66, .6]], [['celesta', 'fifth', 62, .4]], [['celesta', 'root', 74, .5]], [['celesta', 'fifth', 69, .4]],
      ],
      line: { inst: 'choir_aahs', lo: 60, hi: 79 },
      accent: [['tubular_bells', 'root', 50, 1], ['tubular_bells', 'fifth', 57, .8], ['choir_aahs', 'root', 50, .7, 1.2], ['choir_aahs', 'fifth', 57, .6, 1.2], ['choir_aahs', 'third', 62, .6, 1.2]],
      roll: 0 },
    { id: 'orchestra', name: 'orchestral', hue: 350,
      drone: { inst: 'contrabass', midi: 38, every: 8, bright: 900 },
      ring: { hand: ['french_horn', 57, 74], torso: ['cello', 45, 64], leg: ['timpani', 38, 50] },
      sustain: 0.9,
      pulse: [
        [['cello', 'root', 38, .7, .2]], [], [['cello', 'root', 38, .45, .2]], [['cello', 'fifth', 45, .4, .2]],
        [['cello', 'root', 50, .6, .2]], [], [['cello', 'fifth', 45, .45, .2]], [['cello', 'root', 38, .4, .2]],
      ],
      line: { inst: 'oboe', lo: 62, hi: 84 },
      accent: [['timpani', 'root', 38, 1], ['french_horn', 'root', 50, .8, .7], ['french_horn', 'fifth', 57, .8, .7], ['french_horn', 'third', 62, .7, .7], ['cello', 'root', 38, .8, .6]],
      roll: 0 },
  ],
  // sample range fetched per instrument (every 3rd semitone, the rest pitch-shifted)
  ranges: { vibraphone: [50, 89], marimba: [45, 84], orchestral_harp: [36, 87], pizzicato_strings: [36, 75], flute: [60, 90], melodic_tom: [36, 60],
    choir_aahs: [45, 84], tubular_bells: [45, 84], celesta: [60, 96], church_organ: [36, 63],
    contrabass: [26, 50], cello: [36, 75], timpani: [36, 60], french_horn: [38, 74], oboe: [58, 88] },
  struck: ['vibraphone', 'marimba', 'orchestral_harp', 'pizzicato_strings', 'melodic_tom', 'tubular_bells', 'celesta', 'timpani'],
  family: { vibraphone: 'metal', tubular_bells: 'metal', celesta: 'metal', marimba: 'wood', melodic_tom: 'skin', timpani: 'skin',
    orchestral_harp: 'string', pizzicato_strings: 'string', cello: 'string', contrabass: 'string',
    flute: 'breath', choir_aahs: 'breath', church_organ: 'breath', french_horn: 'breath', oboe: 'breath' },
};
