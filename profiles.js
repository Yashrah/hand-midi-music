// dyn.attack is the lead voice's envelope time constant in seconds: keep it under ~0.03 or a pinch feels late.
// dyn.swell (optional) is the slower attack of the harmony voices underneath.
// Composer / mode profiles. Pure data: pitch material, harmony rule, orchestration, dynamics, visuals.
// Instruments are GM names from FluidR3_GM (see sampler.js). Add your own profile to PROFILES.

// 16 orchestral sections -> MIDI channels 1..16 (one Logic track each)
export const SECTIONS = [
  'violin', 'string_ensemble_1', 'viola', 'cello', 'contrabass', 'flute', 'oboe', 'clarinet',
  'bassoon', 'french_horn', 'trumpet', 'trombone', 'tuba', 'timpani', 'orchestral_harp', 'celesta',
];
export const channelFor = inst => { const i = SECTIONS.indexOf(inst); return i < 0 ? 16 : i + 1; };

const S = {
  pentatonic: [0, 2, 4, 7, 9], major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10], wholeTone: [0, 2, 4, 6, 8, 10], octatonic: [0, 1, 3, 4, 6, 7, 9, 10],
  inScale: [0, 1, 5, 7, 8], hirajoshi: [0, 2, 3, 7, 8], lydian: [0, 2, 4, 6, 7, 9, 11],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11], phrygian: [0, 1, 3, 5, 7, 8, 10], chromatic: [0,1,2,3,4,5,6,7,8,9,10,11],
};

export const PROFILES = [
  {
    id: 'takemitsu', look: 'stream', name: 'Takemitsu', kind: 'orchestra',
    blurb: 'Rain, gardens, silence. Quartal clusters, muted colours, nothing hurried.',
    scales: [{ name: 'Octatonic', steps: S.octatonic }, { name: 'Whole tone', steps: S.wholeTone }, { name: 'In (Japanese)', steps: S.inScale }],
    base: 50, octaves: 3, root: 2,
    hands: { Right: ['flute', 'celesta', 'violin', 'orchestral_harp'], Left: ['string_ensemble_1', 'cello', 'clarinet', 'french_horn'] },
    harmony: 'quartal', harmonySections: ['string_ensemble_1', 'orchestral_harp'],
    dyn: { level: 0.45, attack: 0.03, swell: 0.3, release: 2.2, harmonyLevel: 0.35 },
    wave: { kind: 'breath' },       // wavy hand -> airy filtered noise
    visual: { hues: [200, 150], sat: 0.35, light: 0.6, speed: 0.15, stroke: 0.9, grain: 0.6, bg: [0.06, 0.07, 0.09] },
  },
  {
    id: 'dvorak', look: 'fugue', name: 'Dvořák', kind: 'orchestra',
    blurb: 'Bohemian warmth. Triads in thirds and sixths, horns and cellos underneath.',
    scales: [{ name: 'Pentatonic', steps: S.pentatonic }, { name: 'Major', steps: S.major }, { name: 'Minor', steps: S.minor }],
    base: 48, octaves: 3, root: 0,
    hands: { Right: ['violin', 'oboe', 'flute', 'trumpet'], Left: ['cello', 'french_horn', 'viola', 'bassoon'] },
    harmony: 'triadic', harmonySections: ['string_ensemble_1', 'french_horn', 'contrabass'],
    dyn: { level: 0.7, attack: 0.015, release: 0.8, harmonyLevel: 0.5 },
    wave: { kind: 'tremolo' },      // wavy hand -> tremolo strings
    visual: { hues: [28, 350], sat: 0.8, light: 0.55, speed: 0.6, stroke: 0.5, grain: 0.3, bg: [0.10, 0.06, 0.05] },
  },
  {
    id: 'part', look: 'field', name: 'Pärt', kind: 'orchestra',
    blurb: 'Tintinnabuli: every melody note is shadowed by a bell tone from the tonic triad.',
    scales: [{ name: 'Aeolian', steps: S.minor }, { name: 'Dorian', steps: S.dorian }],
    base: 45, octaves: 3, root: 9,
    hands: { Right: ['violin', 'celesta', 'flute'], Left: ['cello', 'string_ensemble_1', 'viola'] },
    harmony: 'tintinnabuli', harmonySections: ['celesta', 'string_ensemble_1'],
    dyn: { level: 0.55, attack: 0.02, swell: 0.12, release: 3.0, harmonyLevel: 0.45 },
    wave: { kind: 'bells' },
    visual: { hues: [210, 40], sat: 0.12, light: 0.8, speed: 0.08, stroke: 0.2, grain: 0.15, bg: [0.93, 0.93, 0.95] },
  },
  {
    id: 'debussy', look: 'watercolor', name: 'Debussy', kind: 'orchestra',
    blurb: 'Parallel ninths, whole-tone haze, harp and flute.',
    scales: [{ name: 'Whole tone', steps: S.wholeTone }, { name: 'Lydian', steps: S.lydian }, { name: 'Pentatonic', steps: S.pentatonic }],
    base: 52, octaves: 3, root: 4,
    hands: { Right: ['flute', 'orchestral_harp', 'oboe', 'celesta'], Left: ['string_ensemble_1', 'clarinet', 'french_horn', 'cello'] },
    harmony: 'parallel9', harmonySections: ['orchestral_harp', 'string_ensemble_1'],
    dyn: { level: 0.5, attack: 0.025, swell: 0.18, release: 1.6, harmonyLevel: 0.4 },
    wave: { kind: 'breath' },
    visual: { hues: [185, 280], sat: 0.5, light: 0.62, speed: 0.3, stroke: 0.75, grain: 0.4, bg: [0.05, 0.08, 0.11] },
  },
  {
    id: 'stravinsky', look: 'fire', name: 'Stravinsky', kind: 'orchestra',
    blurb: 'Rite-era bite: polychords, bassoon on top, timpani when you punch.',
    scales: [{ name: 'Octatonic', steps: S.octatonic }, { name: 'Phrygian', steps: S.phrygian }, { name: 'Harmonic minor', steps: S.harmonicMinor }],
    base: 45, octaves: 3, root: 9,
    hands: { Right: ['bassoon', 'trumpet', 'clarinet', 'violin'], Left: ['contrabass', 'trombone', 'french_horn', 'timpani'] },
    harmony: 'polychord', harmonySections: ['french_horn', 'string_ensemble_1', 'tuba'],
    dyn: { level: 0.8, attack: 0.005, release: 0.3, harmonyLevel: 0.6 },
    wave: { kind: 'tremolo' },
    visual: { hues: [10, 50], sat: 0.95, light: 0.5, speed: 1.2, stroke: 0.35, grain: 0.7, bg: [0.08, 0.03, 0.02] },
  },
  {
    // Arabic maqamat as played in Egypt. Bayati and Rast use quarter-tones (the .5 steps); the browser instruments play them
    // exactly, MIDI out rounds them to the nearest key. No chords: a drone on the tonic and fifth, as a takht would.
    id: 'egypt', look: 'weave', name: 'Egyptian', kind: 'orchestra',
    blurb: 'Maqam: Hijaz, Bayati, Rast. Oud and ney over a drone; wave your hand for an oud tremolo.',
    scales: [{ name: 'Hijaz', steps: [0, 1, 4, 5, 7, 8, 10] }, { name: 'Bayati', steps: [0, 1.5, 3, 5, 7, 8, 10] },
             { name: 'Rast', steps: [0, 2, 3.5, 5, 7, 9, 10.5] }, { name: 'Hijaz Kar', steps: [0, 1, 4, 5, 7, 8, 11] },
             { name: 'Suspended', steps: [0, 2, 5, 7, 10] }],
    base: 50, octaves: 2, root: 2,
    hands: { Right: ['acoustic_guitar_nylon', 'pan_flute', 'shanai', 'dulcimer'], Left: ['cello', 'acoustic_guitar_nylon', 'contrabass', 'dulcimer'] }, // oud, ney, mizmar, qanun
    harmony: 'drone', harmonySections: ['string_ensemble_1', 'cello'],
    dyn: { level: 0.75, attack: 0.01, release: 0.9, harmonyLevel: 0.3 },
    wave: { kind: 'tremolo' },
    visual: { hues: [38, 200], sat: 0.8, light: 0.55, speed: 0.5, stroke: 0.5, grain: 0.5, bg: [0.10, 0.07, 0.03] },
  },
  {
    id: 'techno', look: 'signal', name: 'Techno', kind: 'techno',
    blurb: 'DJ hands. Height rides the filter, waving builds a riser, a fist drops it, beats set the tempo.',
    scales: [{ name: 'Minor', steps: S.minor }, { name: 'Phrygian', steps: S.phrygian }],
    base: 33, octaves: 2, root: 9, bpm: 128,
    hands: { Right: ['stab'], Left: ['bass'] },
    harmony: 'none', harmonySections: [],
    dyn: { level: 0.8, attack: 0.005, release: 0.2, harmonyLevel: 0 },
    wave: { kind: 'riser' },
    visual: { hues: [300, 180], sat: 1, light: 0.55, speed: 2.0, stroke: 0.1, grain: 0.8, bg: [0.0, 0.0, 0.02] },
  },
  {
    id: 'custom', look: 'weave', name: 'Custom', kind: 'orchestra',
    blurb: 'Yours. Edit this entry in profiles.js (or pass ?profile=<json>).',
    scales: [{ name: 'Major', steps: S.major }, { name: 'Chromatic', steps: S.chromatic }],
    base: 48, octaves: 3, root: 0,
    hands: { Right: SECTIONS.slice(0, 8), Left: SECTIONS.slice(8) },
    harmony: 'triadic', harmonySections: ['string_ensemble_1'],
    dyn: { level: 0.6, attack: 0.02, release: 1.0, harmonyLevel: 0.4 },
    wave: { kind: 'breath' },
    visual: { hues: [120, 60], sat: 0.6, light: 0.6, speed: 0.5, stroke: 0.5, grain: 0.5, bg: [0.05, 0.05, 0.05] },
  },
];

export const profileById = id => PROFILES.find(p => p.id === id);

// ---- harmonizers: melody midi note m -> extra notes [{ note, level }], using the scale pitch set ----
const inScale = (m, pcs) => pcs.includes(((m % 12) + 12) % 12);
// nearest scale tone at or below m, skipping `degrees` scale steps downward
function stepDown(m, pcs, degrees) {
  let n = m, left = degrees;
  while (left > 0 && n > 0) { n--; if (inScale(n, pcs)) left--; }
  return n;
}
function nearestOf(m, pcsAllowed, dir) { // nearest pitch at/above (dir=1) or below (dir=-1) whose pitch class is allowed
  for (let n = m + dir; Math.abs(n - m) <= 12; n += dir) if (inScale(n, pcsAllowed)) return n;
  return m;
}
export function harmonize(rule, m, scaleSteps, root) {
  const pcs = scaleSteps.map(s => (s + root) % 12);
  const triad = [root % 12, (root + (pcs.includes((root + 3) % 12) ? 3 : 4)) % 12, (root + 7) % 12];
  switch (rule) {
    case 'quartal':      return [{ note: m - 5, level: 0.8 }, { note: m - 10, level: 0.7 }, { note: m + 2, level: 0.35 }];
    case 'triadic':      return [{ note: stepDown(m, pcs, 2), level: 0.8 }, { note: stepDown(m, pcs, 4), level: 0.7 }, { note: stepDown(m, pcs, 7), level: 0.6 }];
    case 'tintinnabuli': return [{ note: nearestOf(m, triad, 1), level: 0.7 }, { note: nearestOf(m, triad, -1) - 12, level: 0.5 }];
    case 'parallel9':    return [{ note: m - 4, level: 0.7 }, { note: m - 7, level: 0.6 }, { note: m - 10, level: 0.6 }, { note: m - 14, level: 0.7 }];
    case 'polychord':    return [{ note: m - 3, level: 0.8 }, { note: m - 7, level: 0.7 }, { note: m - 13, level: 0.9 }, { note: m - 17, level: 0.7 }]; // minor triad over a major triad a semitone off
    case 'drone': { // the tonic below the melody, and its fifth
      let r = m - ((((m - root) % 12) + 12) % 12); if (m - r < 5) r -= 12;
      return [{ note: r, level: 0.8 }, { note: r - 5, level: 0.6 }];
    }
    default:             return [];
  }
}
