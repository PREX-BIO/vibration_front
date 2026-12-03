const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  createDampingExample: createExample,
  importDamping,
} = require('../.test-build/lib/dampingReplay.js');
const {
  LEGACY_DAMPING_PROTOCOL: DAMPING_PROTOCOL,
  BACKGROUND_ANALYSIS_VERSION,
  legacyDampingProtocolForPlatform: dampingProtocolForPlatform,
} = require('../.test-build/config/dampingProtocol.js');
const createDampingExample = (config = DAMPING_PROTOCOL) => createExample(config);
const {
  reanalyzeDamping,
  displayedAcceleration,
  displayedReduction,
  displayedBaseline,
} = require('../.test-build/lib/dampingSignal.js');
const { serializeSession } = require('../.test-build/lib/sessionJson.js');
const { reductionPlotPoints, plotSegments } = require('../.test-build/lib/dampingChart.js');

const near = (actual, expected) =>
  assert.ok(actual !== null && Math.abs(actual - expected) < 1e-9, `${actual} != ${expected}`);
const phase = (s, id) => s.summary.phases.find((p) => p.phase_id === id);
const frame = (s, end) => s.features.find((f) => f.window_end_ms === end);

// Replay compatibility fixtures; background correction is no longer the live default.
const historicalBackgroundConfig = {
  ...DAMPING_PROTOCOL,
  analysis_version: BACKGROUND_ANALYSIS_VERSION,
  background_cv_limit: 0.3,
  background_drift_ratio_limit: 1.5,
};

for (const platform of ['ios', 'android']) {
  test(`${platform}: new measurements use ON contact reference with no background correction or gating`, () => {
    const s = createDampingExample(dampingProtocolForPlatform(platform));
    assert.equal(s.analysis_version, 'accel_ac_rms_2s_continuous_31s_v1');
    assert.equal(s.config.reference_phase_id, 'light_ref');
    assert.equal(s.config.background_cv_limit, undefined);
    assert.equal(s.config.background_drift_ratio_limit, undefined);
    assert.equal(s.background, undefined);
    assert.ok(s.features.every((f) => f.background_corrected === undefined));
    near(displayedBaseline(s), 0.002);
    near(displayedReduction(s, frame(s, 13000)), 40);
    assert.ok(
      reductionPlotPoints(s)
        .filter((p) => p.t >= 8000 && p.t <= 28000)
        .every((p) => p.value !== null),
    );
    const replay = importDamping(JSON.parse(serializeSession(s)));
    assert.equal(replay.background, undefined);
    assert.deepEqual(replay.features, s.features);
  });
}

test('OFF variation and missing OFF samples do not suppress or change the new ON-reference comparison', () => {
  for (const mode of ['changing_off', 'missing_off']) {
    const s = createDampingExample();
    if (mode === 'changing_off') {
      for (const sample of s.raw.accelerometer) {
        if (sample.phase_id === 'off_pre') sample.x *= sample.t_receive_ms < 1000 ? 500 : 20;
        if (sample.phase_id === 'off_post') sample.x *= 200;
      }
    } else {
      s.raw.accelerometer = s.raw.accelerometer.filter(
        (sample) => !sample.phase_id.startsWith('off'),
      );
    }
    const r = reanalyzeDamping(s);
    assert.equal(r.background, undefined);
    near(displayedBaseline(r), 0.002);
    near(displayedReduction(r, frame(r, 13000)), 40);
    near(phase(r, 'pinch_low').accel_reduction_pct.median, 40);
    assert.equal(phase(r, 'pinch_low').accel_reduction_pct.valid, true);
    assert.ok(r.summary.quality_notes.every((note) => !note.includes('background')));
  }
});

// Independent ground truth: orthogonal 10 Hz signal + 13 Hz background, integer cycles
// within every 2 s window. Signal and background RMS are known before analysis.
function measurement(noise = 0.003, signal = 0.004) {
  const s = createDampingExample(historicalBackgroundConfig);
  for (const v of s.raw.accelerometer) {
    const amplitude = v.phase_id.startsWith('off')
      ? 0
      : v.phase_id === 'pinch_low'
        ? signal / 2
        : v.phase_id === 'pinch_medium'
          ? signal * 1.5
          : v.phase_id === 'pinch_higher'
            ? 0
            : signal;
    v.x = Math.SQRT2 * amplitude * Math.sin((2 * Math.PI * 10 * v.t_receive_ms) / 1000);
    v.y = Math.SQRT2 * noise * Math.sin((2 * Math.PI * 13 * v.t_receive_ms) / 1000);
    v.z = 1;
  }
  return reanalyzeDamping(s);
}

test('known additive background is removed in power, including from the reference, without changing raw data', () => {
  const s = measurement();
  const before = structuredClone(s.raw);
  near(s.background.accel_ac_rms_g, 0.003);
  near(s.background.power_g2, 0.003 ** 2);
  near(s.baseline.accel_ac_rms_g, 0.005);
  near(s.background.reference_corrected_rms_g, 0.004);
  near(phase(s, 'pinch_low').background_corrected_accel_ac_rms_g.median, 0.002);
  near(phase(s, 'pinch_low').background_corrected_reduction_pct.median, 50);
  near(phase(s, 'pinch_medium').background_corrected_reduction_pct.median, -50);
  assert.equal(s.background.comparison_status, 'valid');
  assert.deepEqual(reanalyzeDamping(s).raw, before);
  near(displayedBaseline(s), 0.004);
  near(displayedAcceleration(s, frame(s, 13000)), 0.002);
  near(displayedReduction(s, frame(s, 13000)), 50);
});

test('background-level values and OFF do not produce attenuation; transitions retain a separate estimate', () => {
  const s = measurement();
  const f = frame(s, 23000).background_corrected;
  assert.equal(f.status, 'within_background');
  assert.equal(f.reduction_pct, null);
  assert.ok(f.reduction_reasons.includes('within_background'));
  for (const end of [3000, 31000]) assert.equal(displayedReduction(s, frame(s, end)), null);
  assert.equal(frame(s, 9000).background_corrected.reduction_pct, null);
  // Half of this window has 4 mg, half 2 mg of known signal; average powers, not RMS amplitudes.
  near(
    displayedReduction(s, frame(s, 9000)),
    100 * (1 - Math.sqrt((0.004 ** 2 + 0.002 ** 2) / 2) / 0.004),
  );
  assert.ok(frame(s, 9000).background_corrected.accel_ac_rms_g > 0);
});

test('all 201 calculable windows from 8 to 28 s stay visible while stable summaries still use 11 windows', () => {
  const s = createDampingExample(historicalBackgroundConfig);
  const before = structuredClone(s.raw);
  const frames = s.features.filter((f) => f.window_end_ms >= 8000 && f.window_end_ms <= 28000);
  assert.equal(frames.length, 201);
  assert.ok(frames.every((f) => displayedReduction(s, f) !== null));
  for (const id of ['pinch_low', 'pinch_medium', 'pinch_higher', 'light_recovery']) {
    const summary = phase(s, id).background_corrected_reduction_pct;
    assert.equal(summary.valid_frames, 11);
    assert.equal(summary.expected_frames, 11);
  }
  const points = reductionPlotPoints(s).filter((p) => p.t >= 8000 && p.t <= 28000);
  assert.equal(points.filter((p) => p.value === null).length, 0);
  const segments = plotSegments(
    points,
    (v) => v,
    (v) => v,
    100,
  );
  assert.ok(segments.some((segment) => segment.context === 'phase_transition'));
  assert.deepEqual(reanalyzeDamping(s).raw, before);
});

test('real sensor gaps still interrupt the estimate and graph; later valid windows recover', () => {
  const s = measurement();
  s.raw.accelerometer = s.raw.accelerometer.filter(
    (v) => v.t_receive_ms < 14500 || v.t_receive_ms >= 14800,
  );
  const r = reanalyzeDamping(s);
  const points = reductionPlotPoints(r);
  near(points.find((p) => p.t === 13000).value, 50);
  assert.equal(points.find((p) => p.t === 15000).value, null);
  assert.equal(frame(r, 15000).background_corrected.status, 'sensor_invalid');
  near(points.find((p) => p.t === 17000).value, -50);
});

test('signed negative excess power is preserved while RMS is bounded at zero', () => {
  const s = measurement();
  s.raw.accelerometer.forEach((v) => {
    if (v.phase_id === 'pinch_higher') v.y *= 0.5;
  });
  const f = frame(reanalyzeDamping(s), 23000).background_corrected;
  assert.ok(f.excess_power_g2 < 0);
  assert.equal(f.accel_ac_rms_g, 0);
  assert.equal(f.reduction_pct, null);
});

test('missing initial OFF data does not silently fall back to uncorrected A or D', () => {
  const s = measurement();
  s.raw.accelerometer = s.raw.accelerometer.filter((v) => v.t_receive_ms >= 3000);
  const r = reanalyzeDamping(s);
  assert.equal(r.background.valid, false);
  assert.equal(displayedAcceleration(r, frame(r, 13000)), null);
  assert.equal(displayedReduction(r, frame(r, 13000)), null);
  assert.ok(frame(r, 13000).accel.ac_rms_g > 0);
  assert.ok(frame(r, 13000).gyro.valid);
});

test('unstable initial OFF is detected in non-overlapping blocks despite overlapping main windows', () => {
  const s = measurement();
  s.raw.accelerometer.forEach((v) => {
    if (v.t_receive_ms >= 500 && v.t_receive_ms < 1000) v.y *= 10;
  });
  const r = reanalyzeDamping(s);
  assert.ok(r.background.stability_cv > 0.3);
  assert.equal(r.background.valid, false);
  assert.ok(r.background.reasons.includes('background_unstable'));
  assert.equal(displayedReduction(r, frame(r, 13000)), null);
});

test('reference indistinguishable from OFF background cannot become an attenuation denominator', () => {
  const s = measurement(0.003, 0);
  assert.equal(s.background.valid, true);
  assert.equal(s.background.reference_valid, false);
  assert.ok(s.background.reference_reasons.includes('reference_within_background'));
  assert.ok(s.features.every((f) => f.background_corrected.reduction_pct === null));
});

test('zero background is supported without division by zero or fabricated infinity', () => {
  const s = measurement(0);
  assert.equal(s.background.accel_ac_rms_g, 0);
  assert.equal(s.background.post_to_pre_rms_ratio, null);
  assert.equal(s.background.comparison_status, 'valid');
  near(phase(s, 'pinch_low').background_corrected_reduction_pct.median, 50);
  assert.doesNotMatch(serializeSession(s), /NaN|Infinity/);
});

test('increased or decreased final OFF background invalidates comparison while retaining numerical estimates', () => {
  for (const factor of [4, 0.25]) {
    const s = measurement();
    s.raw.accelerometer.forEach((v) => {
      if (v.phase_id === 'off_post') v.y *= factor;
    });
    const r = reanalyzeDamping(s);
    near(r.background.post_to_pre_rms_ratio, factor);
    assert.equal(r.background.comparison_status, 'invalid');
    assert.ok(r.background.comparison_reasons.includes('background_changed'));
    assert.equal(phase(r, 'pinch_low').background_corrected_reduction_pct.median, null);
    near(phase(r, 'pinch_low').background_corrected_accel_ac_rms_g.median, 0.002);
    near(displayedReduction(r, frame(r, 13000)), 50);
    assert.equal(frame(r, 13000).background_corrected.reduction_pct, null);
    assert.equal(reductionPlotPoints(r).find((p) => p.t === 13000).context, 'phase_transition');
    assert.ok(frame(r, 13000).accel.reduction_pct !== null);
  }
});

test('final OFF gaps and timing faults prevent final confirmation', () => {
  const missing = measurement();
  missing.raw.accelerometer = missing.raw.accelerometer.filter((v) => v.t_receive_ms < 28000);
  const r = reanalyzeDamping(missing);
  assert.ok(r.background.comparison_reasons.includes('post_background_unavailable'));
  assert.equal(r.background.comparison_status, 'invalid');
  const timing = measurement();
  timing.events.push({ type: 'timing_mismatch', actual_ms: 8500 });
  const t = reanalyzeDamping(timing);
  assert.ok(t.background.comparison_reasons.includes('timing_mismatch'));
  near(displayedReduction(t, frame(t, 13000)), 50);
  assert.equal(frame(t, 13000).background_corrected.reduction_pct, null);
});

function snapshot(source, end) {
  const s = structuredClone(source);
  s.session.status = 'recording';
  s.session.actual_duration_ms = end;
  s.raw.accelerometer = s.raw.accelerometer.filter((v) => v.t_receive_ms < end);
  s.raw.gyroscope = s.raw.gyroscope.filter((v) => v.t_receive_ms < end);
  for (const p of s.phases) {
    p.completed = p.planned_end_ms <= end;
    if (p.planned_start_ms > end) p.actual_start_ms = null;
    if (!p.completed) p.actual_end_ms = null;
  }
  return reanalyzeDamping(s);
}

test('live analysis waits for background and reference, remains provisional until post-OFF, and never uses future samples', () => {
  const s = measurement();
  for (const end of [0, 2000, 2500]) {
    const r = snapshot(s, end);
    assert.equal(r.background.valid, false);
    assert.equal(r.background.comparison_status, 'pending');
  }
  const pre = snapshot(s, 3000);
  assert.equal(pre.background.valid, true);
  assert.equal(pre.background.available_at_ms, 3000);
  assert.deepEqual(pre.background.frame_ids, [5, 6, 7, 8, 9, 10]);
  assert.equal(pre.background.reference_valid, false);
  const during = snapshot(s, 13000);
  assert.equal(during.background.comparison_status, 'provisional');
  near(displayedReduction(during, frame(during, 13000)), 50);
  assert.equal(during.background.post_off_rms_g, null);
  near(during.background.power_g2, s.background.power_g2);
  during.session.status = 'aborted';
  const stopped = reanalyzeDamping(during);
  assert.equal(stopped.background.comparison_status, 'invalid');
  near(displayedReduction(stopped, frame(stopped, 13000)), 50);
  assert.equal(frame(stopped, 13000).background_corrected.reduction_pct, null);
});

test('export/import recalculates background fields from raw and ignores stale derived values', () => {
  const s = measurement();
  const saved = JSON.parse(serializeSession(s));
  saved.background.power_g2 = 999;
  saved.features[100].background_corrected.accel_ac_rms_g = 999;
  saved.features[100].background_corrected.estimated_reduction_pct = 999;
  const replay = importDamping(saved);
  assert.deepEqual(replay.background, s.background);
  assert.deepEqual(replay.features, s.features);
  assert.deepEqual(replay.summary, s.summary);
  assert.deepEqual(replay.raw, JSON.parse(serializeSession(s)).raw);
});

test('historical v1 stays uncorrected; malformed v2 background settings are rejected', () => {
  const old = createDampingExample({
    ...DAMPING_PROTOCOL,
    analysis_version: 'accel_ac_rms_2s_continuous_31s_v1',
  });
  const replay = importDamping(JSON.parse(serializeSession(old)));
  assert.equal(replay.background, undefined);
  assert.deepEqual(replay.features, old.features);
  near(displayedReduction(replay, frame(replay, 13000)), 40);
  assert.equal(measurement().analysis_version, BACKGROUND_ANALYSIS_VERSION);
  for (const [key, value] of [
    ['background_cv_limit', null],
    ['background_drift_ratio_limit', 1],
    ['off_pre_phase_id', 'bad'],
  ]) {
    const bad = measurement();
    bad.config[key] = value;
    assert.throws(() => importDamping(bad));
  }
});
