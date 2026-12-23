import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';

const SAMPLE_RATE = 44100;
const OUT_DIR = resolve(import.meta.dir, '../public/audio');
mkdirSync(OUT_DIR, { recursive: true });

function writeStereoWav(
  filePath: string,
  left: Float32Array,
  right: Float32Array,
): Promise<number> {
  const numSamples = left.length;
  const dataBytes = numSamples * 4; // 16-bit stereo = 4 bytes/sample
  const buf = Buffer.alloc(44 + dataBytes);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // PCM chunk size
  buf.writeUInt16LE(1, 20); // PCM format
  buf.writeUInt16LE(2, 22); // stereo
  buf.writeUInt32LE(SAMPLE_RATE, 24);
  buf.writeUInt32LE(SAMPLE_RATE * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);

  for (let i = 0; i < numSamples; i++) {
    const l = Math.max(-1, Math.min(1, left[i] ?? 0));
    const r = Math.max(-1, Math.min(1, right[i] ?? 0));
    buf.writeInt16LE(Math.round(l * 32767), 44 + i * 4);
    buf.writeInt16LE(Math.round(r * 32767), 44 + i * 4 + 2);
  }

  return Bun.write(filePath, buf);
}

function midiToHz(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

// Deterministic PRNG for clean repeatable noise
function makeRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

// 1. Warm modern tech ambient pulse bed (64 seconds, 116 BPM, Dm9 -> Bbmaj7 -> Fmaj9 -> Csus2)
async function generateMusicBed(): Promise<void> {
  const durationSec = 112;
  const total = SAMPLE_RATE * durationSec;
  const left = new Float32Array(total);
  const right = new Float32Array(total);

  const bpm = 116;
  const beatSec = 60 / bpm;
  const barSec = beatSec * 4;

  // Rich cinematic tech chord progression (D minor -> Bb major -> F major -> C add9)
  const chords = [
    { bass: 38, notes: [50, 57, 60, 64, 69] }, // Dm9
    { bass: 34, notes: [46, 53, 57, 62, 65] }, // Bbmaj7
    { bass: 41, notes: [53, 60, 64, 67, 72] }, // Fmaj9
    { bass: 36, notes: [48, 55, 62, 64, 67] }, // Cadd9
  ];

  const rng = makeRng(1337);
  let lpNoise = 0;

  for (let i = 0; i < total; i++) {
    const t = i / SAMPLE_RATE;
    const barIdx = Math.floor(t / barSec) % chords.length;
    const barPos = (t % barSec) / barSec;
    const beatPos = (t % beatSec) / beatSec;
    const eighthPos = (t % (beatSec / 2)) / (beatSec / 2);
    const chord = chords[barIdx]!;

    // Smooth crossfade envelope at bar boundaries so chords never click
    const barEnv = Math.min(1, barPos / 0.04) * Math.min(1, (1 - barPos) / 0.04);

    // Warm sub-bass with soft sidechain pulse on every quarter-note beat
    const sidechain = 0.45 + 0.55 * Math.min(1, beatPos * 2.4);
    const bassHz = midiToHz(chord.bass);
    const bass =
      (Math.sin(2 * Math.PI * bassHz * t) * 0.78 + Math.sin(2 * Math.PI * bassHz * 2 * t) * 0.18) *
      sidechain *
      barEnv *
      0.34;

    // Wide stereo warm synth pad (slight L/R detune for cinematic width)
    let padL = 0;
    let padR = 0;
    for (let n = 0; n < chord.notes.length; n++) {
      const hz = midiToHz(chord.notes[n]!);
      const breath = 0.72 + 0.28 * Math.sin(2 * Math.PI * 0.22 * t + n * 1.1);
      padL += Math.sin(2 * Math.PI * (hz * 0.9985) * t + n) * breath;
      padR += Math.sin(2 * Math.PI * (hz * 1.0015) * t + n * 1.3) * breath;
    }
    padL = (padL / chord.notes.length) * barEnv * 0.22;
    padR = (padR / chord.notes.length) * barEnv * 0.22;

    // Subtle 8th-note plucked arpeggio shimmer (adds crisp forward momentum)
    const arpIdx = Math.floor(t / (beatSec / 2)) % chord.notes.length;
    const arpHz = midiToHz(chord.notes[arpIdx]! + 12);
    const arpEnv = Math.exp(-eighthPos * 8.5);
    const arp = Math.sin(2 * Math.PI * arpHz * t) * arpEnv * 0.065;

    // Deep muted kick pulse on beats 1 and 3
    const beatInBar = Math.floor((t % barSec) / beatSec);
    let kick = 0;
    if ((beatInBar === 0 || beatInBar === 2) && beatPos < 0.22) {
      const kt = beatPos * beatSec;
      const kickFreq = 115 * Math.exp(-kt * 28) + 42;
      kick = Math.sin(2 * Math.PI * kickFreq * kt) * Math.exp(-kt * 16) * 0.22;
    }

    // Ultra-subtle crisp filtered hi-hat tick on off-beats
    const white = rng() * 2 - 1;
    lpNoise = lpNoise * 0.7 + white * 0.3;
    const hpNoise = white - lpNoise;
    const hatEnv = Math.exp(-eighthPos * 38) * (Math.floor(t / (beatSec / 2)) % 2 === 1 ? 1 : 0.35);
    const hat = hpNoise * hatEnv * 0.032;

    // Fade in first 0.8s, fade out last 2.0s
    const fadeIn = Math.min(1, t / 0.8);
    const fadeOut = Math.min(1, (durationSec - t) / 2.0);
    const master = 0.42 * fadeIn * fadeOut;

    left[i] = (bass + padL + arp * 0.85 + kick + hat * 0.8) * master;
    right[i] = (bass + padR + arp * 1.15 + kick + hat * 1.1) * master;
  }

  await writeStereoWav(join(OUT_DIR, 'music-bed.wav'), left, right);
}

// 2. Smooth futuristic transition whoosh (0.55s)
async function generateWhoosh(): Promise<void> {
  const dur = 0.55;
  const total = Math.floor(SAMPLE_RATE * dur);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const rng = makeRng(42);
  let lp = 0;

  for (let i = 0; i < total; i++) {
    const u = i / total;
    const env = Math.sin(Math.PI * u) ** 1.6;
    const cutoff = 0.04 + 0.35 * Math.sin(Math.PI * u);
    const n = rng() * 2 - 1;
    lp = lp + cutoff * (n - lp);
    const tone = Math.sin(2 * Math.PI * (180 + 520 * u) * (i / SAMPLE_RATE)) * 0.18;
    const val = (lp * 0.85 + tone) * env * 0.42;
    left[i] = val * (1 - u * 0.25);
    right[i] = val * (0.75 + u * 0.25);
  }
  await writeStereoWav(join(OUT_DIR, 'sfx-whoosh.wav'), left, right);
}

// 3. Shield impact + crystalline emerald shimmer (0.85s)
async function generateShieldHit(): Promise<void> {
  const dur = 0.85;
  const total = Math.floor(SAMPLE_RATE * dur);
  const left = new Float32Array(total);
  const right = new Float32Array(total);

  for (let i = 0; i < total; i++) {
    const t = i / SAMPLE_RATE;
    const subFreq = 140 * Math.exp(-t * 14) + 46;
    const sub = Math.sin(2 * Math.PI * subFreq * t) * Math.exp(-t * 6.5) * 0.6;
    const shimmer =
      (Math.sin(2 * Math.PI * 587.33 * t) +
        Math.sin(2 * Math.PI * 880 * t) * 0.7 +
        Math.sin(2 * Math.PI * 1174.66 * t) * 0.45) *
      Math.exp(-t * 5.2) *
      0.22;
    const env = Math.min(1, t / 0.008);
    left[i] = (sub + shimmer * 0.95) * env * 0.65;
    right[i] = (sub + shimmer * 1.05) * env * 0.65;
  }
  await writeStereoWav(join(OUT_DIR, 'sfx-shield.wav'), left, right);
}

// 4. Crisp positive UI chime (0.55s)
async function generateChime(): Promise<void> {
  const dur = 0.55;
  const total = Math.floor(SAMPLE_RATE * dur);
  const left = new Float32Array(total);
  const right = new Float32Array(total);

  const notes = [
    { start: 0.0, hz: 587.33 }, // D5
    { start: 0.07, hz: 880.0 }, // A5
    { start: 0.14, hz: 1174.66 }, // D6
  ];

  for (let i = 0; i < total; i++) {
    const t = i / SAMPLE_RATE;
    let sig = 0;
    for (const note of notes) {
      if (t >= note.start) {
        const dt = t - note.start;
        sig += Math.sin(2 * Math.PI * note.hz * dt) * Math.exp(-dt * 9) * 0.3;
      }
    }
    left[i] = sig * 0.75;
    right[i] = sig * 0.85;
  }
  await writeStereoWav(join(OUT_DIR, 'sfx-chime.wav'), left, right);
}

// 5. Urgent security alert + authoritative firewall block slam (0.7s)
async function generateBlockSlam(): Promise<void> {
  const dur = 0.7;
  const total = Math.floor(SAMPLE_RATE * dur);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const rng = makeRng(999);

  for (let i = 0; i < total; i++) {
    const t = i / SAMPLE_RATE;
    const bass =
      Math.sin(2 * Math.PI * (95 * Math.exp(-t * 18) + 38) * t) * Math.exp(-t * 7.5) * 0.75;
    const click = (rng() * 2 - 1) * Math.exp(-t * 65) * 0.5;
    const lockTone =
      (Math.sin(2 * Math.PI * 330 * t) + Math.sin(2 * Math.PI * 660 * t) * 0.5) *
      Math.exp(-t * 12) *
      0.25;
    const val = (bass + click + lockTone) * 0.7;
    left[i] = val;
    right[i] = val;
  }
  await writeStereoWav(join(OUT_DIR, 'sfx-block.wav'), left, right);
}

// 6. Uplifting wide launch chord swell (1.4s)
async function generateFinale(): Promise<void> {
  const dur = 1.4;
  const total = Math.floor(SAMPLE_RATE * dur);
  const left = new Float32Array(total);
  const right = new Float32Array(total);
  const chordHz = [293.66, 440.0, 554.37, 659.25, 880.0]; // D major 9 triumphant finish

  for (let i = 0; i < total; i++) {
    const t = i / SAMPLE_RATE;
    const env = Math.min(1, t / 0.08) * Math.exp(-Math.max(0, t - 0.15) * 2.3);
    let l = 0;
    let r = 0;
    for (let k = 0; k < chordHz.length; k++) {
      const hz = chordHz[k]!;
      l += Math.sin(2 * Math.PI * hz * 0.998 * t + k) * 0.22;
      r += Math.sin(2 * Math.PI * hz * 1.002 * t + k * 1.4) * 0.22;
    }
    left[i] = l * env * 0.55;
    right[i] = r * env * 0.55;
  }
  await writeStereoWav(join(OUT_DIR, 'sfx-finale.wav'), left, right);
}

await Promise.all([
  generateMusicBed(),
  generateWhoosh(),
  generateShieldHit(),
  generateChime(),
  generateBlockSlam(),
  generateFinale(),
]);

console.log('✓ Generated studio music bed + 5 precision SFX in apps/demo-video/public/audio/');
