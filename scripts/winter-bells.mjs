import { writeFile } from 'node:fs/promises';

// An original, short music-box loop. Note numbers are MIDI pitches.
const melody = [
  [0, 76], [1, 79], [2, 84], [3.5, 83], [4.5, 79], [5.5, 76], [7, 74],
  [8, 77], [9, 81], [10, 84], [11.5, 86], [12.5, 84], [13.5, 81], [15, 79],
  [16, 76], [17, 79], [18, 83], [19.5, 81], [20.5, 79], [21.5, 74], [23, 72],
  [24, 77], [25, 76], [26, 74], [27.5, 72], [28.5, 67], [30, 72],
];
const harmony = [[48, 55, 64], [53, 60, 65], [45, 52, 64], [55, 62, 65]];
const rate = 24000;
const beat = .53;
const samples = new Float32Array(Math.round(rate * beat * 32));

function note(at, midi, volume, decay) {
  const frequency = 440 * 2 ** ((midi - 69) / 12);
  const start = Math.round(at * beat * rate);
  const duration = Math.round(decay * rate * 5);
  for (let index = 0; index < duration; index++) {
    const time = index / rate;
    const phase = time * frequency * Math.PI * 2;
    const envelope = Math.min(1, time * 250) * Math.exp(-time / decay);
    const bell = Math.sin(phase) + .25 * Math.sin(phase * 2.007) * Math.exp(-time * 3)
      + .14 * Math.sin(phase * 3.985) * Math.exp(-time * 9);
    samples[(index + start) % samples.length] += bell * envelope * volume;
  }
}

for (const [at, pitch] of melody) {
  note(at, pitch, .15, .36);
  note(at + .43, pitch, .025, .41);
}
for (const [bar, chord] of harmony.entries()) {
  for (const [index, pitch] of [...chord, chord[1]].entries()) note(bar * 8 + index * 2, pitch, .12, .58);
}

const wav = Buffer.alloc(44 + samples.length * 2);
wav.write('RIFF');
wav.writeUInt32LE(wav.length - 8, 4);
wav.write('WAVEfmt ', 8);
wav.writeUInt32LE(16, 16);
wav.writeUInt16LE(1, 20);
wav.writeUInt16LE(1, 22);
wav.writeUInt32LE(rate, 24);
wav.writeUInt32LE(rate * 2, 28);
wav.writeUInt16LE(2, 32);
wav.writeUInt16LE(16, 34);
wav.write('data', 36);
wav.writeUInt32LE(samples.length * 2, 40);
for (let index = 0; index < samples.length; index++) wav.writeInt16LE(Math.round(samples[index] * 32767), 44 + index * 2);
await writeFile(new URL('../public/assets/winter-bells.wav', import.meta.url), wav);
