const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  PAIRED_DAMPING_PROTOCOL,
  pairedDampingProtocolForPlatform: dampingProtocolForPlatform,
  vibrationIntervals,
} = require('../.test-build/config/dampingProtocol.js');
const {
  createDampingExample: createExample,
  syntheticDampingSeed,
  importDamping,
} = require('../.test-build/lib/dampingReplay.js');
const { DampingController } = require('../.test-build/lib/dampingController.js');
const { reanalyzeDamping, summarizeDamping } = require('../.test-build/lib/dampingSignal.js');
const { fitPeriodicComponent } = require('../.test-build/lib/pairedSignal.js');
const { buildPairedIOSHapticPattern } = require('../.test-build/lib/iosVibration.js');
const {
  createContinuousVibrationDriver,
} = require('../.test-build/lib/continuousVibrationDriver.js');
const { serializeSession } = require('../.test-build/lib/sessionJson.js');
const { pairedReductionMarks, pairedResultAtTime } = require('../.test-build/lib/dampingChart.js');
const createDampingExample = (config = PAIRED_DAMPING_PROTOCOL) => createExample(config);
const near = (a, b, tolerance = 1e-8) =>
  assert.ok(a !== null && Math.abs(a - b) < tolerance, `${a} != ${b}`);

// The synthetic fixture has ON amplitudes 2.0, 1.8, 1.6, 1.4 and a matched OFF of 0.2.
const demoReduction = [2, 1.8, 1.6, 1.4].map(
  (on) => 100 * (1 - Math.sqrt(on ** 2 - 0.2 ** 2) / Math.sqrt(2 ** 2 - 0.2 ** 2)),
);

test('paired result plots retain zero, negative and missing results without fabricating a continuous curve', () => {
  const s = createDampingExample();
  s.paired.pairs[1].sensors.accelerometer.reduction_pct = -12.5;
  s.paired.pairs[2].sensors.accelerometer.reduction_pct = null;
  const before = JSON.stringify(s);
  const points = pairedReductionMarks(s, 'accelerometer');
  assert.deepEqual(
    points.map(({ startMs, endMs }) => [startMs, endMs]),
    [
      [5000, 7000],
      [12000, 14000],
      [19000, 21000],
      [26000, 28000],
    ],
  );
  near(points[0].value, 0);
  assert.equal(points[1].value, -12.5);
  assert.equal(points[2].value, null);
  near(points[3].value, demoReduction[3]);
  near(pairedReductionMarks(s, 'gyroscope')[2].value, demoReduction[2]);
  assert.equal(pairedResultAtTime(s, 7000).pair_id, 'contact');
  assert.equal(pairedResultAtTime(s, 14000).pair_id, 'low');
  assert.equal(pairedResultAtTime(s, 21000).pair_id, 'medium');
  assert.equal(pairedResultAtTime(s, 31000).pair_id, 'high');
  assert.equal(JSON.stringify(s), before);
});

test('iOS and Android replay marks use each sensor’s saved ON window and final table value', () => {
  for (const platform of ['ios', 'android']) {
    const s = createDampingExample(dampingProtocolForPlatform(platform));
    replace(s, 'accelerometer', 10000, 12000, 0.004);
    s.raw.gyroscope = s.raw.gyroscope.filter(
      (r) => r.t_receive_ms < 19000 || r.t_receive_ms >= 19500,
    );
    const replay = importDamping(JSON.parse(serializeSession(s)));
    for (const sensor of ['accelerometer', 'gyroscope']) {
      const marks = pairedReductionMarks(replay, sensor);
      assert.deepEqual(
        marks,
        replay.paired.pairs.map(({ sensors }) => ({
          startMs: sensors[sensor].on.start_ms,
          endMs: sensors[sensor].on.end_ms,
          value: sensors[sensor].reduction_pct,
        })),
      );
      near(marks[1].value, demoReduction[1]);
      if (sensor === 'gyroscope') assert.equal(marks[2].value, null);
    }
  }
});

test('31-second pairs use exactly the requested OFF/ON windows and a corrected contact reference', () => {
  const s = createDampingExample();
  assert.equal(s.schema_version, '5.0');
  assert.deepEqual(s.config.vibration_windows, [
    { start_ms: 3000, end_ms: 7000 },
    { start_ms: 10000, end_ms: 14000 },
    { start_ms: 17000, end_ms: 21000 },
    { start_ms: 24000, end_ms: 28000 },
  ]);
  assert.deepEqual(
    s.phases.map((p) => [p.planned_start_ms, p.planned_end_ms, p.motor_on]),
    [
      [0, 3000, false],
      [3000, 7000, true],
      [7000, 10000, false],
      [10000, 14000, true],
      [14000, 17000, false],
      [17000, 21000, true],
      [21000, 24000, false],
      [24000, 28000, true],
      [28000, 31000, false],
    ],
  );
  for (const [sensor, frequency] of [
    ['accelerometer', 35],
    ['gyroscope', 29],
  ]) {
    near(s.paired.references[sensor].frequency_hz, frequency);
    for (const [index, pair] of s.paired.pairs.entries()) {
      const r = pair.sensors[sensor];
      assert.deepEqual(
        [r.off.start_ms, r.off.end_ms, r.on.start_ms, r.on.end_ms],
        [index * 7000 + 1000, index * 7000 + 3000, index * 7000 + 5000, index * 7000 + 7000],
      );
      near(r.reduction_pct, demoReduction[index]);
      near(r.periodic_difference, r.on.periodic_rms - r.off.periodic_rms);
      assert.equal(r.off.sample_ids.length, 200);
      assert.equal(r.on.sample_ids.length, 200);
      assert.equal(r.comparison, 'on_higher');
    }
    assert.deepEqual(
      [s.paired.release[sensor].start_ms, s.paired.release[sensor].end_ms],
      [29000, 31000],
    );
  }
});

function replace(s, sensor, start, end, amplitude, frequency = 35) {
  for (const row of s.raw[sensor])
    if (row.t_receive_ms >= start && row.t_receive_ms < end) {
      row.x =
        Math.SQRT2 * amplitude * Math.sin((2 * Math.PI * frequency * row.t_receive_ms) / 1000);
      row.y = 0;
      row.z = sensor === 'accelerometer' ? 1 : 0.01;
    }
}

test('each pair uses its own same-frequency OFF power and the corrected contact denominator', () => {
  const s = createDampingExample();
  replace(s, 'accelerometer', 1000, 3000, 0.003);
  replace(s, 'accelerometer', 5000, 7000, 0.005);
  replace(s, 'accelerometer', 22000, 24000, 0.004);
  replace(s, 'accelerometer', 26000, 28000, 0.005);
  const { references, pairs } = reanalyzeDamping(s).paired;
  near(references.accelerometer.baseline_periodic_rms, 0.005);
  near(references.accelerometer.baseline_estimated_periodic_rms, 0.004);
  const high = pairs[3].sensors.accelerometer;
  near(high.estimated_periodic_rms, 0.003);
  near(high.periodic_power_difference, 9e-6, 1e-12);
  near(high.reduction_pct, 25);
});

test('zero OFF and small positive power differences remain measurable; negative excess is signed and unresolved', () => {
  for (const off of [0, 0.001399999, 0.003]) {
    const s = createDampingExample();
    replace(s, 'accelerometer', 22000, 24000, off);
    const r = reanalyzeDamping(s).paired.pairs[3].sensors.accelerometer;
    near(r.periodic_difference, 0.0014 - off);
    near(r.periodic_power_difference, 0.0014 ** 2 - off ** 2, 1e-14);
    assert.equal(r.on_off_ratio === null, off === 0);
    if (off > 0.0014) {
      assert.equal(r.estimated_periodic_rms, null);
      assert.equal(r.reduction_pct, null);
      assert.ok(r.reasons.includes('on_power_below_off'));
    } else {
      near(r.estimated_periodic_rms, Math.sqrt(0.0014 ** 2 - off ** 2), 1e-11);
      assert.ok(Number.isFinite(r.reduction_pct));
    }
  }
});

test('equal-power stage returns zero, but equal-power contact cannot be a denominator', () => {
  const s = createDampingExample();
  const rows = s.raw.accelerometer;
  function copyOnToOff(offStart) {
    for (let i = offStart / 10; i < (offStart + 2000) / 10; i++) {
      const on = rows[i + 400];
      Object.assign(rows[i], { x: on.x, y: on.y, z: on.z });
    }
  }
  copyOnToOff(22000);
  let r = reanalyzeDamping(s).paired;
  assert.equal(r.pairs[3].sensors.accelerometer.estimated_periodic_rms, 0);
  assert.equal(r.pairs[3].sensors.accelerometer.reduction_pct, 100);
  copyOnToOff(1000);
  r = reanalyzeDamping(s).paired;
  assert.equal(r.references.accelerometer.baseline_estimated_periodic_rms, 0);
  assert.ok(r.pairs.every((p) => p.sensors.accelerometer.reduction_pct === null));
  assert.ok(r.pairs[1].sensors.accelerometer.estimated_periodic_rms > 0);
  assert.ok(r.pairs[1].sensors.accelerometer.reasons.includes('corrected_reference_unavailable'));
  near(r.pairs[3].sensors.gyroscope.reduction_pct, demoReduction[3]);
});

test('larger ON amplitudes retain negative reductions and each level uses its own OFF tremor', () => {
  const s = createDampingExample();
  replace(s, 'accelerometer', 26000, 28000, 0.003);
  replace(s, 'accelerometer', 22000, 24000, 0.004, 2);
  const r = reanalyzeDamping(s).paired;
  near(
    r.pairs[3].sensors.accelerometer.reduction_pct,
    100 * (1 - 3 / Math.sqrt(2 ** 2 - 0.2 ** 2)),
  );
  near(r.pairs[3].sensors.accelerometer.off.ac_rms, 0.004);
  assert.ok(r.pairs[0].sensors.accelerometer.off.ac_rms < 0.001);
  near(r.pairs[3].sensors.gyroscope.reduction_pct, demoReduction[3]);
});

test('the reference rhythm stays fixed when later stages contain a larger different rhythm', () => {
  const s = createDampingExample();
  for (const row of s.raw.accelerometer)
    if (row.t_receive_ms >= 26000 && row.t_receive_ms < 28000)
      row.y += Math.SQRT2 * 0.02 * Math.sin((2 * Math.PI * 20 * row.t_receive_ms) / 1000);
  const r = reanalyzeDamping(s).paired;
  near(r.references.accelerometer.frequency_hz, 35);
  near(r.pairs[3].sensors.accelerometer.on.periodic_rms, 0.0014);
  assert.ok(r.pairs[3].sensors.accelerometer.on.axis_ac_rms[1] > 0.019);
  near(r.pairs[3].sensors.accelerometer.on.axis_periodic_rms[1], 0);
  near(r.pairs[3].sensors.accelerometer.reduction_pct, demoReduction[3]);
});

test('OFF and ON retain device-axis amplitudes separately for each sensor and reproduce the combined RMS', () => {
  const s = createDampingExample();
  for (const sensor of ['accelerometer', 'gyroscope']) {
    const frequency = sensor === 'accelerometer' ? 35 : 29;
    for (const sample of s.raw[sensor]) {
      const t = sample.t_receive_ms;
      if (t < 21000 || t >= 28000) continue;
      const amplitudes = t < 24000 ? [0.006, 0.002, 0] : [0.002, 0, 0.008];
      for (const [i, axis] of ['x', 'y', 'z'].entries()) {
        sample[axis] =
          i + Math.SQRT2 * amplitudes[i] * Math.sin((2 * Math.PI * frequency * t) / 1000 + i);
      }
    }
  }
  const { sensors } = reanalyzeDamping(s).paired.pairs[3];
  for (const r of Object.values(sensors)) {
    for (const [window, expected] of [
      [r.off, [0.006, 0.002, 0]],
      [r.on, [0.002, 0, 0.008]],
    ]) {
      for (const metric of ['ac_rms', 'periodic_rms']) {
        const axes = window['axis_' + metric];
        expected.forEach((value, i) => near(axes[i], value));
        near(Math.hypot(...axes), window[metric]);
      }
    }
  }
});

test('changes during settling and the release record do not enter any paired denominator', () => {
  const s = createDampingExample();
  for (const row of s.raw.accelerometer) {
    const phase = s.phases.find(
      (p) => row.t_receive_ms >= p.planned_start_ms && row.t_receive_ms < p.planned_end_ms,
    );
    if (row.t_receive_ms < phase.planned_end_ms - 2000 || row.t_receive_ms >= 28000)
      row.x += 10 * Math.sin(row.t_receive_ms);
  }
  const r = reanalyzeDamping(s).paired;
  for (const [i, p] of r.pairs.entries())
    near(p.sensors.accelerometer.reduction_pct, demoReduction[i]);
  assert.ok(r.release.accelerometer.ac_rms > 1);
});

test('partial/live records cannot read future ON samples and completed pairs survive cancellation', () => {
  const s = createDampingExample();
  s.session.status = 'recording';
  s.session.actual_duration_ms = 6500;
  let r = summarizeDamping(s, []).paired;
  assert.equal(r.references.accelerometer.status, 'pending');
  assert.equal(r.pairs[0].sensors.accelerometer.on.axis_ac_rms, null);
  assert.equal(r.pairs[0].sensors.accelerometer.off.axis_periodic_rms, null);
  assert.ok(r.pairs[0].sensors.accelerometer.off.axis_ac_rms);
  assert.equal(r.pairs[0].sensors.accelerometer.reduction_pct, null);
  s.session.actual_duration_ms = 14000;
  r = summarizeDamping(s, []).paired;
  near(r.pairs[1].sensors.accelerometer.reduction_pct, demoReduction[1]);
  assert.equal(r.pairs[2].sensors.accelerometer.comparison, 'pending');
  s.session.status = 'aborted';
  s.session.actual_duration_ms = 15500;
  r = reanalyzeDamping(s).paired;
  near(r.pairs[1].sensors.accelerometer.reduction_pct, demoReduction[1]);
  assert.equal(r.pairs[2].sensors.accelerometer.reduction_pct, null);
  assert.ok(r.pairs[2].sensors.accelerometer.reasons.includes('incomplete_window'));
});

test('a missing OFF invalidates only the affected estimate and retains the measured ON', () => {
  const s = createDampingExample();
  s.raw.accelerometer = s.raw.accelerometer.filter(
    (r) => !(r.t_receive_ms >= 22200 && r.t_receive_ms < 22700),
  );
  const r = reanalyzeDamping(s).paired;
  assert.equal(r.pairs[3].sensors.accelerometer.off.status, 'invalid');
  assert.equal(r.pairs[3].sensors.accelerometer.off.axis_ac_rms, null);
  assert.equal(r.pairs[3].sensors.accelerometer.off.axis_periodic_rms, null);
  assert.equal(r.pairs[3].sensors.accelerometer.periodic_difference, null);
  assert.equal(r.pairs[3].sensors.accelerometer.reduction_pct, null);
  assert.equal(r.pairs[3].sensors.accelerometer.estimated_periodic_rms, null);
  near(r.pairs[3].sensors.accelerometer.on.periodic_rms, 0.0014);
  near(r.pairs[2].sensors.accelerometer.reduction_pct, demoReduction[2]);
  near(r.pairs[3].sensors.gyroscope.reduction_pct, demoReduction[3]);
});

test('zero reference produces no invented frequency, infinity or reduction', () => {
  const s = createDampingExample();
  replace(s, 'accelerometer', 5000, 7000, 0);
  const r = reanalyzeDamping(s).paired;
  assert.equal(r.references.accelerometer.frequency_hz, null);
  assert.ok(r.pairs.every((p) => p.sensors.accelerometer.reduction_pct === null));
  near(r.pairs[3].sensors.gyroscope.reduction_pct, demoReduction[3]);
});

test('periodic fitting recovers amplitude from irregular native times and removes axis DC offsets', () => {
  const samples = Array.from({ length: 200 }, (_, i) => {
    const t = i / 100 + 0.0005 * Math.sin(i);
    return {
      x: 2 + Math.SQRT2 * 0.003 * Math.sin(2 * Math.PI * 17 * t),
      y: -3,
      z: 1,
      sensor_timestamp_s: 9000 + t,
    };
  });
  const fit = fitPeriodicComponent(samples, 17);
  const mean = samples.reduce((a, s) => a + s.x, 0) / samples.length;
  const rms = Math.sqrt(samples.reduce((a, s) => a + (s.x - mean) ** 2, 0) / samples.length);
  near(fit.periodic_rms, rms, 1e-10);
  assert.ok(fit.residual_rms < 1e-10);
});

test('paired JSON retains raw data and recalculates every derived field; malformed schedules are rejected', () => {
  for (const platform of ['ios', 'android']) {
    const s = createDampingExample(dampingProtocolForPlatform(platform));
    const saved = JSON.parse(serializeSession(s));
    saved.paired.references.accelerometer.frequency_hz = 1;
    // Paired JSON exported before per-axis window summaries were added.
    for (const pair of saved.paired.pairs)
      for (const sensor of Object.values(pair.sensors))
        for (const window of [sensor.off, sensor.on]) {
          delete window.axis_ac_rms;
          delete window.axis_periodic_rms;
        }
    const replay = importDamping(saved);
    assert.deepEqual(replay.raw, s.raw);
    assert.deepEqual(replay.paired, s.paired);
    const reordered = structuredClone(saved);
    reordered.config.periodic_analysis = Object.fromEntries(
      Object.entries(reordered.config.periodic_analysis).reverse(),
    );
    reordered.config.vibration_windows = reordered.config.vibration_windows.map((w) => ({
      end_ms: w.end_ms,
      start_ms: w.start_ms,
    }));
    assert.deepEqual(importDamping(reordered).paired, s.paired);
    for (const mutate of [
      (x) => {
        x.config.vibration_windows[1].start_ms = 11000;
      },
      (x) => {
        x.config.periodic_analysis.comparison_policy = 'ratio_threshold';
      },
      (x) => {
        x.phases[2].motor_on = true;
      },
      (x) => {
        x.config.analysis_version = 'accel_ac_rms_2s_continuous_31s_v1';
      },
    ]) {
      const changed = structuredClone(saved);
      mutate(changed);
      assert.throws(() => importDamping(changed));
    }
  }
});

test('saved paired v1 records replay their original ON-only reductions on both platforms', () => {
  for (const platform of ['android', 'ios']) {
    const config = dampingProtocolForPlatform(platform);
    config.analysis_version = 'paired_off_on_fixed_frequency_31s_v1';
    config.periodic_analysis = {
      ...config.periodic_analysis,
      comparison_policy: 'report_signed_change',
    };
    const old = createDampingExample(config);
    const replay = importDamping(JSON.parse(serializeSession(old)));
    assert.deepEqual(replay.paired, old.paired);
    near(replay.paired.pairs[3].sensors.accelerometer.reduction_pct, 30);
    assert.equal(replay.paired.pairs[3].sensors.accelerometer.estimated_periodic_rms, undefined);
  }
});

function rig(platform, preference = 'standard', enabled = true, transformReceipt = (r) => r) {
  let now = 0,
    start = 3000,
    done = false,
    receipt = null;
  const timers = new Set(),
    listeners = { accelerometer: new Set(), gyroscope: new Set() },
    haptics = new Set(),
    calls = [],
    finished = [];
  const controller = new DampingController(
    {
      now: () => now,
      utcNow: () => new Date(now).toISOString(),
      every: (cb) => {
        timers.add(cb);
        return () => timers.delete(cb);
      },
      subscribe: (sensor, cb) => {
        listeners[sensor].add(cb);
        return () => listeners[sensor].delete(cb);
      },
      vibrate: (pattern, repeat) => calls.push({ type: 'start', at: now - start, pattern, repeat }),
      cancelVibration: () => calls.push({ type: 'stop', at: now - start }),
      subscribeHaptics: (cb) => {
        haptics.add(cb);
        return () => haptics.delete(cb);
      },
      scheduleHaptics: (r) => {
        calls.push({ type: 'schedule', request: r });
        assert.equal(r.paired, true);
        assert.equal(r.intensity, 1);
        assert.equal(r.sharpness, null);
        receipt = {
          playback_id: r.playback_id,
          native_request_ms: now + 900000,
          native_response_ms: now + 900000,
          native_scheduled_start_ms: now + 900000 + r.delay_ms,
          native_scheduled_end_ms: now + 900000 + r.delay_ms + 25000,
          ios_pattern: buildPairedIOSHapticPattern(),
        };
        receipt = transformReceipt(receipt);
        return receipt;
      },
      onUpdate: () => {},
      onFinish: (s) => finished.push(s),
    },
    dampingProtocolForPlatform(platform),
  );
  const seed = syntheticDampingSeed();
  controller.start(seed, preference, preference, enabled);
  const advance = (end) => {
    for (let time = now + 10; time <= end; time += 10) {
      now = time;
      for (const sensor of ['accelerometer', 'gyroscope'])
        for (const cb of listeners[sensor])
          cb({
            x: 0.002 * Math.sin((2 * Math.PI * 35 * time) / 1000),
            y: 0,
            z: 1,
            timestamp: 4000 + time / 1000,
          });
      if (receipt && !done && now + 900000 >= receipt.native_scheduled_end_ms) {
        done = true;
        for (const cb of haptics)
          cb({
            type: 'completed',
            playback_id: seed.id,
            native_event_ms: receipt.native_scheduled_end_ms,
            detail: null,
          });
      }
      if (time % 100 === 0) for (const cb of [...timers]) cb();
    }
  };
  return { controller, advance, calls, finished, timers, listeners, haptics };
}
for (const platform of ['ios', 'android'])
  for (const preference of ['standard', 'waveform_once']) {
    test(`${platform} ${preference} completes four identical 4s ON pulses, preserves OFF gaps, and round-trips`, () => {
      const r = rig(platform, preference);
      r.advance(34000);
      const s = r.finished[0];
      assert.equal(s.session.status, 'completed');
      assert.equal(s.session.actual_duration_ms, 31000);
      assert.deepEqual(vibrationIntervals(s), [
        { on: 3000, off: 7000 },
        { on: 10000, off: 14000 },
        { on: 17000, off: 21000 },
        { on: 24000, off: 28000 },
      ]);
      assert.equal(s.vibration.duration_ms, 16000);
      if (platform === 'android') {
        assert.deepEqual(
          r.calls.filter((c) => c.type === 'start').map((c) => [c.at, c.pattern, c.repeat]),
          [3000, 10000, 17000, 24000].map((at) => [
            at,
            preference === 'standard' ? 4000 : [0, 4000],
            false,
          ]),
        );
        assert.deepEqual(
          r.calls.filter((c) => c.type === 'stop').map((c) => c.at),
          [7000, 14000, 21000, 28000],
        );
      } else assert.equal(r.calls.filter((c) => c.type === 'schedule').length, 1);
      assert.equal(r.timers.size, 0);
      assert.equal(r.haptics.size, 0);
      const imported = importDamping(JSON.parse(serializeSession(s)));
      assert.deepEqual(imported.paired, s.paired);
    });
    test(`${platform} ${preference} all-OFF control issues no vibration commands`, () => {
      const r = rig(platform, preference, false);
      r.advance(34000);
      assert.deepEqual(r.calls, []);
      const s = r.finished[0];
      assert.equal(s.session.status, 'completed');
      assert.equal(s.vibration.api, 'none');
      for (const pair of s.paired.pairs)
        for (const result of Object.values(pair.sensors)) {
          assert.equal(result.estimated_periodic_rms, null);
          assert.equal(result.reduction_pct, null);
        }
      assert.equal(importDamping(JSON.parse(serializeSession(s))).config.vibration_enabled, false);
    });
  }
test('stopping a paired measurement cancels the active output and prevents later pulses', () => {
  for (const platform of ['ios', 'android']) {
    const r = rig(platform);
    r.advance(15000);
    r.controller.stop('aborted', 'app_state:background');
    const count = r.calls.length;
    r.advance(34000);
    assert.equal(r.calls.length, count);
    assert.equal(r.finished[0].session.status, 'aborted');
    assert.equal(r.timers.size, 0);
    assert.equal(importDamping(JSON.parse(serializeSession(r.finished[0]))).schema_version, '5.0');
  }
});
test('a rejected native pattern or duration aborts playback but preserves an importable record', () => {
  for (const transform of [
    (r) => ({ ...r, ios_pattern: undefined }),
    (r) => ({ ...r, native_scheduled_end_ms: r.native_scheduled_end_ms + 1000 }),
  ]) {
    const r = rig('ios', 'standard', true, transform);
    r.advance(4000);
    const s = r.finished[0];
    assert.equal(s.session.status, 'aborted');
    assert.equal(s.vibration.start_succeeded, false);
    assert.equal(s.vibration.native_receipt, null);
    assert.equal(r.timers.size, 0);
    assert.equal(r.haptics.size, 0);
    assert.ok(r.calls.some((c) => c.type === 'stop'));
    assert.equal(importDamping(JSON.parse(serializeSession(s))).schema_version, '5.0');
  }
});
test('driver dispatches paired iOS patterns through one native schedule and rejects old modules', () => {
  const calls = [];
  const native = {
    apiVersion: 5,
    isSupported: () => true,
    prepare: () => {},
    schedulePaired: (...args) => {
      calls.push(args);
      return { playback_id: args[0] };
    },
  };
  const request = {
    playback_id: 'pair',
    delay_ms: 3000,
    duration_ms: 25000,
    intensity: 1,
    sharpness: null,
    paired: true,
  };
  const driver = createContinuousVibrationDriver('ios', {}, native);
  driver.schedule(request);
  assert.deepEqual(calls, [['pair', 3000, 1, null]]);
  assert.throws(
    () =>
      createContinuousVibrationDriver('ios', {}, { ...native, apiVersion: 4 }).schedule(request),
    /다시 빌드/,
  );
});
