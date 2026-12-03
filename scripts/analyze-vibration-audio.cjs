// Offline acoustic screening. A spectral peak is NOT a confirmed motor fundamental.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');

const HELP = `Usage: npm run analyze:frequency -- AUDIO --off START:END --on START:END [--channel 1] [--out REPORT.json]

Times are seconds from the START OF THE AUDIO, not the app measurement.
Choose quiet motor-OFF and steady motor-ON intervals, each at least 3 seconds.
WAV PCM/float is read directly. On macOS, AIFF/M4A is decoded with afconvert.
Reports acoustic peaks from 40–1000 Hz, not a verified motor frequency.
`;

function readWav(buffer, channel = 1) {
  if (buffer.toString('ascii', 0, 4) !== 'RIFF' || buffer.toString('ascii', 8, 12) !== 'WAVE')
    throw new Error('Expected RIFF/WAVE audio.');
  const declaredEnd = buffer.readUInt32LE(4) + 8;
  if (declaredEnd > buffer.length) throw new Error('Truncated WAV file.');
  let format;
  const chunks = [];
  for (let pos = 12; pos + 8 <= declaredEnd;) {
    const id = buffer.toString('ascii', pos, pos + 4);
    const size = buffer.readUInt32LE(pos + 4);
    const start = pos + 8;
    if (start + size > declaredEnd) throw new Error('Truncated WAV chunk.');
    if (id === 'fmt ') {
      if (size < 16) throw new Error('Invalid WAV format chunk.');
      format = {
        encoding: buffer.readUInt16LE(start),
        channels: buffer.readUInt16LE(start + 2),
        sampleRate: buffer.readUInt32LE(start + 4),
        blockAlign: buffer.readUInt16LE(start + 12),
        bits: buffer.readUInt16LE(start + 14),
      };
      // afconvert can emit WAVE_FORMAT_EXTENSIBLE when preserving channel layouts.
      if (format.encoding === 0xfffe) {
        if (
          size < 40 ||
          buffer.readUInt16LE(start + 16) < 22 ||
          buffer.subarray(start + 28, start + 40).toString('hex') !== '00001000800000aa00389b71' ||
          buffer.readUInt16LE(start + 18) > format.bits
        )
          throw new Error('Unsupported extensible WAV format.');
        format.encoding = buffer.readUInt32LE(start + 24);
      }
    }
    if (id === 'data') chunks.push(buffer.subarray(start, start + size));
    pos = start + size + (size % 2);
  }
  if (!format || !chunks.length) throw new Error('Missing WAV format or samples.');
  const { encoding, channels, sampleRate, blockAlign, bits } = format;
  const bytes = bits / 8;
  if (
    !((encoding === 1 && [16, 24, 32].includes(bits)) || (encoding === 3 && bits === 32)) ||
    !channels ||
    blockAlign !== channels * bytes ||
    sampleRate < 4000 ||
    sampleRate > 192000
  )
    throw new Error('Use PCM 16/24/32-bit or float32 WAV at 4–192 kHz.');
  if (!Number.isInteger(channel) || channel < 1 || channel > channels)
    throw new Error(`Channel must be between 1 and ${channels}.`);
  const data = Buffer.concat(chunks);
  if (data.length % blockAlign) throw new Error('Incomplete WAV sample frame.');
  const samples = new Float64Array(data.length / blockAlign);
  for (let i = 0; i < samples.length; i++) {
    const pos = i * blockAlign + (channel - 1) * bytes;
    const value =
      encoding === 3 ? data.readFloatLE(pos) : data.readIntLE(pos, bytes) / 2 ** (bits - 1);
    if (!Number.isFinite(value)) throw new Error('Non-finite audio sample.');
    samples[i] = value;
  }
  return { samples, sampleRate, channels, channel, bits };
}

function fft(real, imaginary) {
  const n = real.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [real[i], real[j]] = [real[j], real[i]];
  }
  for (let size = 2; size <= n; size *= 2) {
    const angle = (-2 * Math.PI) / size;
    const stepR = Math.cos(angle);
    const stepI = Math.sin(angle);
    for (let start = 0; start < n; start += size) {
      let wr = 1;
      let wi = 0;
      for (let j = 0; j < size / 2; j++) {
        const a = start + j;
        const b = a + size / 2;
        const tr = wr * real[b] - wi * imaginary[b];
        const ti = wr * imaginary[b] + wi * real[b];
        real[b] = real[a] - tr;
        imaginary[b] = imaginary[a] - ti;
        real[a] += tr;
        imaginary[a] += ti;
        [wr, wi] = [wr * stepR - wi * stepI, wr * stepI + wi * stepR];
      }
    }
  }
}

const sumBand = (power, center) =>
  power.slice(Math.max(0, center - 2), center + 3).reduce((sum, v) => sum + v, 0);
const dbRatio = (a, b) => 10 * Math.log10(Math.max(a, 1e-24) / Math.max(b, 1e-24));

function spectrum(audio, range, fftSize, bins) {
  const { samples, sampleRate } = audio;
  const start = Math.ceil(range[0] * sampleRate);
  const end = Math.floor(range[1] * sampleRate);
  const window = Float64Array.from(
    { length: fftSize },
    (_, i) => 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftSize - 1))),
  );
  const scale = 2 / (sampleRate * window.reduce((sum, v) => sum + v * v, 0));
  const frames = [];
  const average = new Float64Array(bins);
  let clipped = 0;
  for (let i = start; i < end; i++) if (Math.abs(samples[i]) >= 0.999) clipped++;
  for (let offset = start; offset + fftSize <= end; offset += fftSize / 2) {
    const real = samples.slice(offset, offset + fftSize);
    const mean = real.reduce((sum, v) => sum + v, 0) / fftSize;
    const imaginary = new Float64Array(fftSize);
    for (let i = 0; i < fftSize; i++) real[i] = (real[i] - mean) * window[i];
    fft(real, imaginary);
    const power = Float64Array.from(
      { length: bins },
      (_, k) => (real[k] ** 2 + imaginary[k] ** 2) * scale,
    );
    for (let k = 0; k < bins; k++) average[k] += power[k];
    frames.push({ start_s: offset / sampleRate, power });
  }
  for (let k = 0; k < bins; k++) average[k] /= frames.length;
  return { average, frames, clipped, sampleCount: end - start };
}

function analyzeAudio(audio, { off, on }) {
  const duration = audio.samples.length / audio.sampleRate;
  for (const range of [off, on]) {
    if (
      !Array.isArray(range) ||
      range.length !== 2 ||
      !range.every(Number.isFinite) ||
      range[0] < 0 ||
      range[1] > duration ||
      range[1] - range[0] < 3
    )
      throw new Error('OFF/ON ranges must each contain at least 3 seconds within the audio.');
  }
  if (Math.max(off[0], on[0]) < Math.min(off[1], on[1]))
    throw new Error('OFF and ON ranges must not overlap.');
  const n = 2 ** Math.ceil(Math.log2(audio.sampleRate));
  const hzPerBin = audio.sampleRate / n;
  const minBin = Math.ceil(40 / hzPerBin);
  const maxBin = Math.floor(1000 / hzPerBin);
  const bins = maxBin + 20;
  const background = spectrum(audio, off, n, bins);
  const active = spectrum(audio, on, n, bins);
  const candidates = [];
  for (let k = minBin; k <= maxBin; k++) {
    const p = active.average;
    if (p[k] <= p[k - 1] || p[k] <= p[k + 1] || p[k] < 1e-16) continue;
    const onBand = sumBand(p, k);
    const offBand = sumBand(background.average, k);
    const rise = dbRatio(onBand, offBand);
    const neighbors = [];
    for (let j = Math.max(1, k - 15); j <= k + 15; j++)
      if (Math.abs(j - k) > 3) neighbors.push(p[j]);
    neighbors.sort((a, b) => a - b);
    const prominence = dbRatio(p[k], neighbors[Math.floor(neighbors.length / 2)]);
    if (rise < 6 || prominence < 10) continue;
    const stable = active.frames.filter(({ power }) => {
      let peak = k - 2;
      for (let j = k - 1; j <= k + 2; j++) if (power[j] > power[peak]) peak = j;
      return (
        peak > k - 2 &&
        peak < k + 2 &&
        dbRatio(sumBand(power, k), offBand) >= 6 &&
        sumBand(power, k) >= onBand * 0.1
      );
    }).length;
    const stability = stable / active.frames.length;
    if (stability < 0.75) continue;
    const left = Math.log(Math.max(p[k - 1], 1e-24));
    const mid = Math.log(p[k]);
    const right = Math.log(Math.max(p[k + 1], 1e-24));
    const adjustment = Math.max(
      -0.5,
      Math.min(0.5, (0.5 * (left - right)) / (left - 2 * mid + right)),
    );
    candidates.push({
      frequency_hz: (k + adjustment) * hzPerBin,
      on_power_fs2: onBand * hzPerBin,
      off_power_fs2: offBand * hzPerBin,
      rise_over_off_db: rise,
      local_prominence_db: prominence,
      stable_window_fraction: stability,
      possible_harmonics_of: [],
    });
  }
  candidates.sort((a, b) => b.on_power_fs2 - a.on_power_fs2);
  const retained = candidates.slice(0, 12);
  for (const peak of retained) {
    for (const lower of retained) {
      const multiple = Math.round(peak.frequency_hz / lower.frequency_hz);
      if (
        multiple >= 2 &&
        multiple <= 8 &&
        Math.abs(peak.frequency_hz - multiple * lower.frequency_hz) <= 2 * hzPerBin
      )
        peak.possible_harmonics_of.push({ frequency_hz: lower.frequency_hz, multiple });
    }
  }
  const clipped = background.clipped + active.clipped;
  return {
    schema_version: 'vibration_audio_frequency_1',
    metric_scope: 'acoustic_frequency_candidates',
    motor_frequency_hz: null,
    motor_fundamental_confirmed: false,
    status: clipped ? 'clipped_audio' : retained.length ? 'acoustic_peaks_found' : 'inconclusive',
    audio: {
      sample_rate_hz: audio.sampleRate,
      channels: audio.channels,
      analyzed_channel: audio.channel,
      duration_s: duration,
    },
    analysis: {
      off_range_s: off,
      on_range_s: on,
      search_range_hz: [40, 1000],
      fft_size: n,
      bin_width_hz: hzPerBin,
      window: 'Hann, mean removed, 50% overlap; average one-sided power spectral density',
      off_windows: background.frames.length,
      on_windows: active.frames.length,
      min_rise_over_off_db: 6,
      min_local_prominence_db: 10,
      min_stable_window_fraction: 0.75,
      clipped_samples_in_selected_ranges: clipped,
    },
    candidates: retained,
    spectrum: Array.from({ length: maxBin - minBin + 1 }, (_, i) => ({
      frequency_hz: (i + minBin) * hzPerBin,
      off_psd_fs2_per_hz: background.average[i + minBin],
      on_psd_fs2_per_hz: active.average[i + minBin],
    })),
    limitations: [
      'Microphone sound is not a calibrated measurement of mechanical vibration or force.',
      'The strongest peak may be a harmonic, table resonance, or unrelated sound; no fundamental is selected.',
      'OFF/ON times are manually selected in audio time and are not synchronized to the app JSON.',
      'Background changes, microphone processing, and clipping can affect the result.',
      'Only 40–1000 Hz is searched. No detected peak does not establish no vibration.',
    ],
  };
}

function main(args) {
  if (!args.length || args.includes('--help')) {
    console.log(HELP);
    return;
  }
  const input = path.resolve(args[0]);
  const options = {};
  for (let i = 1; i < args.length; i += 2) {
    const key = args[i];
    if (!['--off', '--on', '--channel', '--out'].includes(key) || !args[i + 1] || key in options)
      throw new Error(`Invalid argument: ${key}\n${HELP}`);
    options[key] = args[i + 1];
  }
  const original = fs.readFileSync(input);
  let temp;
  try {
    let buffer = original;
    if (original.toString('ascii', 0, 4) !== 'RIFF') {
      if (process.platform !== 'darwin') throw new Error('Convert the audio to PCM WAV first.');
      temp = fs.mkdtempSync(path.join(os.tmpdir(), 'vibration-audio-'));
      const wav = path.join(temp, 'decoded.wav');
      const result = spawnSync('/usr/bin/afconvert', ['-f', 'WAVE', '-d', 'LEF32', input, wav], {
        encoding: 'utf8',
        timeout: 60000,
      });
      if (result.status !== 0)
        throw new Error(`Audio decode failed: ${result.stderr || result.error}`);
      buffer = fs.readFileSync(wav);
    }
    const audio = readWav(buffer, Number(options['--channel'] ?? 1));
    const report = analyzeAudio(audio, {
      off: options['--off']?.split(':').map(Number),
      on: options['--on']?.split(':').map(Number),
    });
    report.audio.source_file = path.basename(input);
    report.audio.source_sha256 = crypto.createHash('sha256').update(original).digest('hex');
    const output = path.resolve(options['--out'] ?? `${input}.frequency.json`);
    fs.writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`, { flag: 'wx' });
    console.log(`음향 주파수 후보 · 모터 기본 주파수 확정 아님 · ${report.status}`);
    for (const peak of report.candidates)
      console.log(
        `${peak.frequency_hz.toFixed(2)} Hz · OFF 대비 +${peak.rise_over_off_db.toFixed(1)} dB · 안정 구간 ${(peak.stable_window_fraction * 100).toFixed(0)}%`,
      );
    if (!report.candidates.length) console.log('뚜렷하게 지속되는 ON/OFF 차이를 찾지 못했습니다.');
    if (report.status === 'clipped_audio')
      console.log('오디오가 클리핑되었습니다. 입력 레벨을 낮춰 다시 녹음하세요.');
    console.log(`분석 JSON: ${output}`);
  } finally {
    if (temp) fs.rmSync(temp, { recursive: true, force: true });
  }
}

module.exports = { readWav, analyzeAudio };
if (require.main === module) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
