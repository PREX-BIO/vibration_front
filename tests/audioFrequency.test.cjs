const assert = require('node:assert/strict');
const { test } = require('node:test');
const { analyzeAudio, readWav } = require('../scripts/analyze-vibration-audio.cjs');

const sine = (hz, t, amplitude) => amplitude * Math.sin(2 * Math.PI * hz * t);
function recording(signal, sampleRate = 8192) {
  return {
    samples: Float64Array.from({ length: sampleRate * 9 }, (_, i) => signal(i / sampleRate)),
    sampleRate,
    channels: 1,
    channel: 1,
  };
}
const ranges = { off: [0, 3], on: [4, 9] };

test('audio: finds an ON tone at 44.1 kHz and rejects unchanged background hum', () => {
  const report = analyzeAudio(
    recording((t) => sine(60, t, 0.1) + (t >= 4 ? sine(155.35, t, 0.05) : 0), 44100),
    ranges,
  );
  assert.equal(report.status, 'acoustic_peaks_found');
  assert.ok(Math.abs(report.candidates[0].frequency_hz - 155.35) < 0.1);
  assert.ok(report.candidates.every((p) => Math.abs(p.frequency_hz - 60) > 2));
  assert.ok(Math.abs(report.candidates[0].on_power_fs2 - 0.05 ** 2 / 2) < 0.00001);
  assert.equal(report.motor_frequency_hz, null);
  assert.equal(report.motor_fundamental_confirmed, false);
});

test('audio: a stronger second harmonic is not called the motor fundamental', () => {
  const report = analyzeAudio(
    recording((t) => (t >= 4 ? sine(155, t, 0.01) + sine(310, t, 0.1) : 0)),
    ranges,
  );
  assert.ok(Math.abs(report.candidates[0].frequency_hz - 310) < 0.1);
  const relation = report.candidates[0].possible_harmonics_of;
  assert.ok(relation.some((r) => r.multiple === 2 && Math.abs(r.frequency_hz - 155) < 0.1));
  assert.equal(report.motor_frequency_hz, null);
});

test('audio: silence and a tone present equally in OFF/ON are inconclusive', () => {
  for (const signal of [() => 0, (t) => sine(155.35, t, 0.1)]) {
    const report = analyzeAudio(recording(signal), ranges);
    assert.equal(report.status, 'inconclusive');
    assert.deepEqual(report.candidates, []);
  }
});

test('audio: a brief sound is excluded by the persistent-window requirement', () => {
  const report = analyzeAudio(
    recording((t) => (t >= 6 && t < 6.4 ? sine(155, t, 0.1) : 0)),
    ranges,
  );
  assert.deepEqual(report.candidates, []);
});

test('audio: clipped recording is flagged instead of presented as a clean measurement', () => {
  const report = analyzeAudio(
    recording((t) => (t >= 4 ? Math.max(-1, Math.min(1, sine(155, t, 2))) : 0)),
    ranges,
  );
  assert.equal(report.status, 'clipped_audio');
  assert.ok(report.analysis.clipped_samples_in_selected_ranges > 0);
});

test('audio: invalid, overlapping, and short ranges cannot produce a result', () => {
  const audio = recording(() => 0);
  for (const off of [[-1, 3], [0, 2], [0, 10], [0, NaN], [4, 7], undefined])
    assert.throws(() => analyzeAudio(audio, { off, on: [4, 9] }));
});

test('audio: PCM stereo channel selection preserves samples and rejects truncated WAV', () => {
  const wav = Buffer.alloc(44 + 8);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(2, 22);
  wav.writeUInt32LE(48000, 24);
  wav.writeUInt32LE(192000, 28);
  wav.writeUInt16LE(4, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(8, 40);
  wav.writeInt16LE(16384, 44);
  wav.writeInt16LE(-8192, 46);
  wav.writeInt16LE(-16384, 48);
  wav.writeInt16LE(8192, 50);
  assert.deepEqual(Array.from(readWav(wav, 1).samples), [0.5, -0.5]);
  assert.deepEqual(Array.from(readWav(wav, 2).samples), [-0.25, 0.25]);
  assert.throws(() => readWav(wav, 3));
  assert.throws(() => readWav(wav.subarray(0, wav.length - 1)));
});

test('audio: decodes extensible float WAV emitted by afconvert and rejects unknown subformats', () => {
  const wav = Buffer.alloc(76);
  wav.write('RIFF', 0);
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(40, 16);
  wav.writeUInt16LE(0xfffe, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(44100, 24);
  wav.writeUInt32LE(176400, 28);
  wav.writeUInt16LE(4, 32);
  wav.writeUInt16LE(32, 34);
  wav.writeUInt16LE(22, 36);
  wav.writeUInt16LE(32, 38);
  Buffer.from('0300000000001000800000aa00389b71', 'hex').copy(wav, 44);
  wav.write('data', 60);
  wav.writeUInt32LE(8, 64);
  wav.writeFloatLE(0.125, 68);
  wav.writeFloatLE(-0.25, 72);
  assert.deepEqual(Array.from(readWav(wav).samples), [0.125, -0.25]);
  wav[44] = 8;
  assert.throws(() => readWav(wav));
});
