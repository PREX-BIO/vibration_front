const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  LEGACY_DAMPING_PROTOCOL: DAMPING_PROTOCOL,
  legacyDampingProtocolForPlatform: dampingProtocolForPlatform,
} = require('../.test-build/config/dampingProtocol.js');
const { DampingController } = require('../.test-build/lib/dampingController.js');
const { buildIOSHapticPattern } = require('../.test-build/lib/iosVibration.js');
const {
  createDampingExample: createExample,
  syntheticDampingSeed,
  importDamping,
} = require('../.test-build/lib/dampingReplay.js');
const createDampingExample = (config = DAMPING_PROTOCOL) => createExample(config);
const {
  analyzeDampingWindow,
  vectorStats,
  reductionPct,
  reanalyzeDamping,
  summarizeDamping,
  sensorWindow,
  quantile,
  phaseAtActual,
} = require('../.test-build/lib/dampingSignal.js');
const {
  gripPhaseBands,
  gripWindowLabel,
  motionAxisPoints,
  nearestFrame,
  plotSegments,
} = require('../.test-build/lib/dampingChart.js');
const { serializeSession, sessionFilename } = require('../.test-build/lib/sessionJson.js');
const { createReplay } = require('../.test-build/lib/replay.js');
const near = (a, b) => assert.ok(a !== null && Math.abs(a - b) < 1e-9, `${a} != ${b}`);
const phase = (s, id) => s.summary.phases.find((p) => p.phase_id === id);

function rig(overrides = {}, seed = syntheticDampingSeed(), config = DAMPING_PROTOCOL) {
  let now = 0;
  const timers = new Set(),
    listeners = { accelerometer: new Set(), gyroscope: new Set() };
  const hapticListeners = new Set();
  let scheduled = null,
    completionSent = false;
  const log = [],
    hapticRequests = [],
    finished = [],
    snapshots = [];
  const controller = new DampingController(
    {
      now: () => now,
      utcNow: () => new Date(now).toISOString(),
      every: (callback) => {
        timers.add(callback);
        return () => {
          log.push('timer_clear');
          timers.delete(callback);
        };
      },
      subscribe: (sensor, callback, interval) => {
        assert.equal(interval, 10);
        listeners[sensor].add(callback);
        log.push(`subscribe:${sensor}`);
        return () => {
          log.push(`unsubscribe:${sensor}`);
          listeners[sensor].delete(callback);
        };
      },
      vibrate: (pattern, repeat) => log.push({ pattern, repeat, now }),
      cancelVibration: () => log.push('cancel'),
      subscribeHaptics: (callback) => {
        hapticListeners.add(callback);
        return () => hapticListeners.delete(callback);
      },
      scheduleHaptics: (request) => {
        hapticRequests.push(structuredClone(request));
        completionSent = false;
        assert.equal(request.intensity, 1.0);
        assert.equal(request.sharpness, null);
        log.push({
          pattern: request.duration_ms,
          repeat: false,
          now,
          delay_ms: request.delay_ms,
          kind: 'schedule',
        });
        scheduled = {
          playback_id: request.playback_id,
          native_request_ms: 900000 + now,
          native_response_ms: 900000 + now,
          native_scheduled_start_ms: 900000 + now + request.delay_ms,
          native_scheduled_end_ms: 900000 + now + request.delay_ms + request.duration_ms,
          ios_pattern: buildIOSHapticPattern(
            request.playback_mode ?? 'standard',
            request.duration_ms,
          ),
        };
        return scheduled;
      },
      onUpdate: (s) => snapshots.push(s),
      onFinish: (s) => finished.push(s),
      ...overrides,
    },
    config,
  );
  const tick = (time) => {
    now = time;
    if (scheduled && !completionSent && now + 900000 >= scheduled.native_scheduled_end_ms) {
      completionSent = true;
      for (const cb of hapticListeners)
        cb({
          playback_id: scheduled.playback_id,
          type: 'completed',
          native_event_ms: scheduled.native_scheduled_end_ms,
          detail: null,
        });
    }
    [...timers].forEach((cb) => cb());
  };
  const sample = (time, sensor = 'accelerometer', patch = {}) => {
    now = time;
    [...listeners[sensor]].forEach((cb) =>
      cb({
        x: sensor === 'accelerometer' ? 0.002 * Math.sin((2 * Math.PI * time) / 100) : 0,
        y: 0,
        z: sensor === 'accelerometer' ? 1 : 0.1,
        timestamp: (sensor === 'accelerometer' ? 4000 : 8000) + time / 1000,
        ...patch,
      }),
    );
  };
  const native = (type, time, patch = {}) => {
    now = time;
    for (const cb of [...hapticListeners])
      cb({
        playback_id: scheduled?.playback_id,
        type,
        native_event_ms: 900000 + time,
        detail: null,
        ...patch,
      });
  };
  return {
    controller,
    seed,
    tick,
    sample,
    native,
    hapticListeners,
    hapticRequests,
    log,
    finished,
    snapshots,
    timers,
    listeners,
  };
}

for (const platform of ['ios', 'android']) {
  for (const preference of ['standard', 'waveform_once']) {
    test(`${platform} motor-off control collects both sensors and compares phases without any haptic calls (${preference})`, () => {
      const nativeCalls = [];
      const forbidden = () => {
        nativeCalls.push('called');
        throw new Error('Haptics unavailable');
      };
      const r = rig(
        {
          vibrate: forbidden,
          cancelVibration: forbidden,
          scheduleHaptics: forbidden,
          subscribeHaptics: forbidden,
        },
        syntheticDampingSeed(),
        dampingProtocolForPlatform(platform),
      );
      r.controller.start(r.seed, preference, preference, false);
      r.tick(3000);
      for (let time = 3000; time <= 34000; time += 10) {
        r.sample(time);
        r.sample(time, 'gyroscope');
        if (time % 100 === 0) r.tick(time);
      }
      const s = r.finished[0];
      assert.equal(s.session.status, 'completed');
      assert.equal(s.session.actual_duration_ms, 31000);
      assert.equal(s.config.vibration_enabled, false);
      assert.equal(s.vibration.api, 'none');
      assert.equal(s.vibration.duration_ms, 0);
      assert.equal(s.vibration.duration_s, 0);
      assert.equal(s.vibration.start_request_ms, null);
      assert.equal(s.vibration.stop_request_ms, null);
      assert.equal(s.vibration.start_succeeded, null);
      assert.equal(s.vibration.stop_succeeded, null);
      assert.equal(s.vibration.ios_pattern, undefined);
      assert.equal(s.vibration.android_waveform, undefined);
      assert.equal(s.vibration.native_receipt, null);
      assert.deepEqual(s.vibration.native_events, []);
      assert.deepEqual(nativeCalls, []);
      assert.equal(s.events.filter((e) => e.type === 'vibration_disabled').length, 1);
      assert.equal(s.raw.accelerometer.length, 3101);
      assert.equal(s.raw.gyroscope.length, 3101);
      assert.equal(s.features.length, 291);
      assert.ok(
        s.features.every((f) => f.accel.valid && f.gyro.valid && f.context === 'motor_off'),
      );
      assert.equal(s.baseline.valid, true);
      near(s.baseline.accel_ac_rms_g, 0.002 / Math.sqrt(2));
      assert.ok(s.summary.phases.every((p) => p.accel_reduction_pct.valid));
      assert.ok(s.features.every((f) => Math.abs(f.accel.reduction_pct) < 1e-9));
      assert.ok(!s.summary.quality_notes.includes('weak_motor_response'));
      assert.equal(s.background, undefined);
      const saved = JSON.parse(serializeSession(s));
      const replay = importDamping(saved);
      assert.equal(replay.config.vibration_enabled, false);
      assert.deepEqual(replay.vibration, saved.vibration);
      assert.deepEqual(replay.raw, saved.raw);
      assert.deepEqual(replay.features, saved.features);
      assert.deepEqual(replay.summary, saved.summary);
      assert.equal(r.timers.size, 0);
      assert.equal(r.listeners.accelerometer.size, 0);
      assert.equal(r.listeners.gyroscope.size, 0);
    });
  }

  test(`${platform} control runs switch OFF / ON / OFF without leaking a playback setting`, () => {
    const r = rig({}, syntheticDampingSeed(), dampingProtocolForPlatform(platform));
    for (const [cycle, enabled] of [false, true, false].entries()) {
      const base = cycle * 34000;
      r.controller.start({ ...r.seed, id: `toggle-${cycle}` }, 'standard', 'standard', enabled);
      for (let time = base + 100; time <= base + 34000; time += 100) r.tick(time);
      const s = r.finished[cycle];
      assert.equal(s.session.status, 'completed');
      assert.equal(s.config.vibration_enabled, enabled);
      assert.equal(s.vibration.start_succeeded, enabled ? true : null);
      assert.equal(
        s.vibration.api,
        enabled ? (platform === 'ios' ? 'CoreHaptics' : 'ReactNative.Vibration') : 'none',
      );
      assert.equal(r.log.filter((v) => typeof v === 'object').length, cycle === 0 ? 0 : 1);
      assert.equal(r.log.filter((v) => v === 'cancel').length, cycle === 0 ? 0 : 1);
      r.controller.settle(s);
      r.controller.reset();
    }
  });
}

test('motor-off controls cancel countdowns and preserve partial recordings without requiring native haptics', () => {
  for (const reason of ['countdown', 'user_stop', 'app_state:background', 'disposed']) {
    const r = rig({ scheduleHaptics: undefined, subscribeHaptics: undefined });
    r.controller.start(r.seed, 'standard', 'standard', false);
    if (reason !== 'countdown') {
      r.tick(3000);
      r.sample(3010);
      r.sample(3010, 'gyroscope');
    }
    if (reason === 'disposed') r.controller.dispose();
    else r.controller.stop('aborted', reason);
    assert.ok(!r.log.includes('cancel'));
    assert.equal(r.hapticRequests.length, 0);
    assert.equal(r.timers.size, 0);
    assert.equal(r.listeners.accelerometer.size, 0);
    if (reason === 'countdown') {
      assert.equal(r.finished.length, 0);
      assert.equal(r.controller.getSnapshot().stage, 'ready');
    } else {
      const s = r.finished[0];
      assert.equal(s.session.status, 'aborted');
      assert.equal(s.raw.accelerometer.length, 1);
      assert.equal(s.config.vibration_enabled, false);
      assert.equal(importDamping(JSON.parse(serializeSession(s))).vibration.api, 'none');
    }
  }
});

test('import rejects control metadata that contradicts playback, preserving historical enabled records', () => {
  const r = rig();
  r.controller.start(r.seed, 'standard', 'standard', false);
  r.tick(3000);
  r.controller.stop();
  const saved = JSON.parse(serializeSession(r.finished[0]));
  const invalid = [
    (s) => {
      s.config.vibration_enabled = 'false';
    },
    (s) => {
      delete s.config.vibration_enabled;
    },
    (s) => {
      s.vibration.api = 'CoreHaptics';
    },
    (s) => {
      s.vibration.start_succeeded = true;
    },
    (s) => {
      s.vibration.start_request_ms = 3000;
    },
    (s) => {
      s.vibration.duration_ms = 25000;
    },
    (s) => {
      s.vibration.ios_pattern = buildIOSHapticPattern('standard', 25000);
    },
    (s) => {
      s.vibration.native_events = [{ type: 'completed' }];
    },
  ];
  for (const mutate of invalid) {
    const s = structuredClone(saved);
    mutate(s);
    assert.throws(() => importDamping(s));
  }
  const historical = JSON.parse(serializeSession(createDampingExample()));
  delete historical.config.vibration_enabled;
  const imported = importDamping(historical);
  assert.deepEqual(imported.features, historical.features);
  assert.deepEqual(imported.summary, historical.summary);
});

test('iOS waveform repeats across measurements, switches back to standard, and round-trips its native pattern', () => {
  const r = rig();
  for (const [cycle, mode] of ['waveform_once', 'waveform_once', 'standard'].entries()) {
    const base = cycle * 34000;
    r.controller.start({ ...r.seed, id: `ios-${cycle}` }, 'standard', mode);
    for (let time = base + 100; time <= base + 34000; time += 100) r.tick(time);
    const s = r.finished[cycle];
    assert.equal(s.session.status, 'completed');
    assert.equal(s.session.actual_duration_ms, 31000);
    assert.equal(r.hapticRequests.length, cycle + 1);
    assert.deepEqual(r.hapticRequests[cycle], {
      playback_id: `ios-${cycle}`,
      delay_ms: 3000,
      duration_ms: 25000,
      intensity: 1,
      sharpness: null,
      playback_mode: mode,
    });
    assert.deepEqual(s.vibration.ios_pattern, {
      mode,
      events:
        mode === 'standard'
          ? [{ relative_time_ms: 0, duration_ms: 25000 }]
          : [
              { relative_time_ms: 0, duration_ms: 8000 },
              { relative_time_ms: 8000, duration_ms: 8000 },
              { relative_time_ms: 16000, duration_ms: 8000 },
              { relative_time_ms: 24000, duration_ms: 1000 },
            ],
    });
    assert.deepEqual(s.vibration.native_receipt.ios_pattern, s.vibration.ios_pattern);
    assert.equal(s.vibration.scheduled_start_ms, 3000);
    assert.equal(s.vibration.scheduled_end_ms, 28000);
    assert.equal(s.vibration.completion_received_ms, 28000);
    assert.equal(s.vibration.duration_ms, 25000);
    assert.equal(s.vibration.repeat, false);
    assert.equal(s.vibration.android_waveform, undefined);
    assert.deepEqual(importDamping(JSON.parse(serializeSession(s))).vibration, s.vibration);
    assert.equal(r.hapticListeners.size, 0);
    assert.equal(r.timers.size, 0);
    r.controller.settle(s);
    r.controller.reset();
  }
});

test('switching iOS playback modes does not change analysis for identical raw sensor data', () => {
  const records = ['standard', 'waveform_once'].map((mode) => {
    const r = rig();
    r.controller.start(r.seed, 'standard', mode);
    r.tick(3000);
    for (let time = 3000; time <= 34000; time += 10) {
      r.sample(time);
      r.sample(time, 'gyroscope');
      if (time % 100 === 0) r.tick(time);
    }
    assert.equal(r.finished[0].session.status, 'completed');
    return r.finished[0];
  });
  assert.deepEqual(records[0].raw, records[1].raw);
  assert.deepEqual(records[0].features, records[1].features);
  assert.deepEqual(records[0].summary, records[1].summary);
  const replay = importDamping(JSON.parse(serializeSession(records[1])));
  assert.deepEqual(replay.features, records[1].features);
  assert.deepEqual(replay.summary, records[1].summary);
});

test('iOS waveform stop, background and disposal cancel the entire pattern and preserve partial data', () => {
  for (const reason of ['manual', 'app_state:background', 'disposed']) {
    const r = rig();
    r.controller.start(r.seed, 'standard', 'waveform_once');
    r.tick(3000);
    r.sample(14010); // First segment has ended; later native events remain scheduled.
    const stale = [...r.hapticListeners][0];
    if (reason === 'disposed') r.controller.dispose();
    else r.controller.stop('aborted', reason);
    const s = r.finished[0];
    assert.equal(s.session.status, 'aborted');
    assert.equal(s.raw.accelerometer.length, 1);
    assert.equal(r.log.filter((v) => v === 'cancel').length, 1);
    assert.ok(r.log.indexOf('cancel') < r.log.indexOf('unsubscribe:accelerometer'));
    assert.equal(r.hapticListeners.size, 0);
    assert.equal(r.timers.size, 0);
    stale({ playback_id: s.session.id, type: 'completed', native_event_ms: 931000, detail: null });
    assert.equal(s.vibration.completion_received_ms, null);
    assert.equal(r.finished.length, 1);
    assert.deepEqual(importDamping(JSON.parse(serializeSession(s))).vibration, s.vibration);
  }
});

test('iOS waveform rejects a native receipt that reports the wrong pattern', () => {
  const r = rig({
    scheduleHaptics: (request) => ({
      playback_id: request.playback_id,
      native_request_ms: 0,
      native_response_ms: 0,
      native_scheduled_start_ms: 3000,
      native_scheduled_end_ms: 28000,
      ios_pattern: buildIOSHapticPattern('standard', 25000),
    }),
  });
  r.controller.start(r.seed, 'standard', 'waveform_once');
  r.tick(3000);
  assert.equal(r.finished[0].session.status, 'aborted');
  assert.equal(r.finished[0].session.abort_reason, 'vibration_start_failed');
  assert.equal(r.log.filter((v) => v === 'cancel').length, 1);
  assert.equal(r.timers.size, 0);
});

test('iOS pattern imports reject mismatched modes, gaps, durations and receipts; old records stay unmodified', () => {
  const r = rig();
  r.controller.start(r.seed, 'standard', 'waveform_once');
  for (let time = 100; time <= 34000; time += 100) r.tick(time);
  const valid = r.finished[0];
  for (const mutate of [
    (s) => {
      s.vibration.ios_pattern.mode = 'repeat';
    },
    (s) => {
      s.vibration.ios_pattern.events[1].relative_time_ms += 1;
    },
    (s) => {
      s.vibration.ios_pattern.events[3].duration_ms += 1;
    },
    (s) => {
      s.vibration.ios_pattern.events.pop();
    },
    (s) => {
      delete s.vibration.native_receipt.ios_pattern;
    },
    (s) => {
      s.vibration.native_receipt.ios_pattern.mode = 'standard';
    },
    (s) => {
      s.vibration.repeat = true;
    },
    (s) => {
      delete s.vibration.ios_pattern;
    },
  ]) {
    const bad = structuredClone(valid);
    mutate(bad);
    assert.throws(() => importDamping(bad));
  }
  const old = createDampingExample();
  delete old.vibration.ios_pattern;
  const replay = importDamping(JSON.parse(serializeSession(old)));
  assert.equal(replay.vibration.ios_pattern, undefined);
  assert.deepEqual(replay.features, old.features);
});

test('v3 reduction preserves positive, zero and unbounded negative values', () => {
  near(reductionPct(0.0012, 0.002), 40);
  near(reductionPct(0.002, 0.002), 0);
  near(reductionPct(0.0026, 0.002), -30);
  near(reductionPct(0.02, 0.002), -900);
  near(reductionPct(0, 0.002), 100);
  for (const b of [0, null, NaN]) assert.equal(reductionPct(0.001, b), null);
});
test('vector math removes constant gravity, combines axes and preserves constant rotation', () => {
  const a = vectorStats(Array.from({ length: 200 }, () => ({ x: 0.3, y: -0.4, z: 0.866 })));
  near(a.ac, 0);
  const g = vectorStats(Array.from({ length: 200 }, () => ({ x: 0, y: 0, z: 0.1 })));
  near(g.magnitude, 0.1);
  near(g.ac, 0);
  const axes = vectorStats(
    Array.from({ length: 200 }, (_, i) => ({
      x: (i % 2 ? 1 : -1) * 0.003,
      y: (i % 2 ? 1 : -1) * 0.004,
      z: 1,
    })),
  );
  near(axes.axes[0], 0.003);
  near(axes.axes[1], 0.004);
  near(axes.ac, 0.005);
});
test('quantiles interpolate at (n-1)p', () => {
  near(quantile([0, 10, 20, 30], 0.25), 7.5);
  near(quantile([0, 10, 20, 30], 0.75), 22.5);
});
test('31 second synthetic example has independent streams and deliberately nonmonotonic responses', () => {
  const s = createDampingExample();
  assert.equal(s.data_origin, 'synthetic_test');
  assert.equal(s.raw.accelerometer.length, 3100);
  assert.equal(s.raw.gyroscope.length, 1550);
  assert.equal(s.features.length, 291);
  near(s.baseline.accel_ac_rms_g, 0.002);
  assert.equal(s.baseline.available_at_ms, 8000);
  assert.equal(s.baseline.frame_ids.length, 11);
  near(phase(s, 'pinch_low').accel_reduction_pct.median, 40);
  near(phase(s, 'pinch_medium').accel_reduction_pct.median, -30);
  near(phase(s, 'pinch_higher').accel_reduction_pct.median, 60);
  for (const id of ['pinch_low', 'pinch_medium', 'pinch_higher'])
    assert.equal(phase(s, id).accel_ac_rms_g.expected_frames, 11);
  const f = s.features.find((f) => f.window_end_ms === 17000);
  assert.equal(f.accel.sample_count, 200);
  assert.equal(f.gyro.sample_count, 100);
  near(f.gyro.rms_magnitude_rad_s, 0.1);
  near(f.gyro.ac_rms_rad_s, 0);
  assert.equal('force_model' in s, false);
  assert.equal('force_estimate' in s.summary, false);
});
test('motor-off and transition frames retain reduction but transitions are excluded from stable summaries', () => {
  const s = createDampingExample();
  const off = s.features.find((f) => f.window_end_ms === 3000),
    transition = s.features.find((f) => f.window_end_ms === 19000);
  assert.equal(off.context, 'motor_off');
  near(off.accel.reduction_pct, 90);
  assert.equal(transition.context, 'phase_transition');
  assert.equal(transition.summary_eligible, false);
  assert.ok(transition.accel.reduction_pct !== null);
  assert.equal(s.features.find((f) => f.window_end_ms === 8000).phase_id_at_end, 'light_ref');
  assert.deepEqual(s.features.find((f) => f.window_end_ms === 8100).included_phase_ids, [
    'light_ref',
    'pinch_low',
  ]);
});
test('all later contact phases keep the original baseline and raw outputs', () => {
  const s = createDampingExample();
  s.raw.accelerometer.forEach((v) => {
    if (v.phase_id === 'light_recovery') v.x *= 2;
  });
  const r = reanalyzeDamping(s);
  near(r.baseline.accel_ac_rms_g, 0.002);
  near(phase(r, 'light_recovery').accel_reduction_pct.median, -100);
  near(phase(r, 'pinch_medium').accel_reduction_pct.median, -30);
});
test('missing gyro leaves acceleration and reduction valid; zero baseline leaves gyro valid', () => {
  const s = createDampingExample();
  s.raw.gyroscope = [];
  s.device.sensors.gyroscope.available = false;
  const r = reanalyzeDamping(s);
  near(phase(r, 'pinch_low').accel_reduction_pct.median, 40);
  assert.equal(phase(r, 'pinch_low').gyro_rms_magnitude_rad_s.valid, false);
  assert.ok(r.features.every((f) => f.gyro.rms_magnitude_rad_s === null));
  const z = createDampingExample();
  z.raw.accelerometer.forEach((s) => (s.x = 0));
  const zero = reanalyzeDamping(z);
  assert.equal(zero.baseline.valid, false);
  assert.ok(zero.features.every((f) => f.accel.reduction_pct === null));
  assert.ok(zero.features.some((f) => f.gyro.valid));
});
test('per-sensor gap, timestamps and native rates invalidate only affected sensor windows', () => {
  const s = createDampingExample();
  for (const value of [null, NaN, 5000.99]) {
    const raw = structuredClone(s.raw.accelerometer);
    raw[100].sensor_timestamp_s = value;
    assert.equal(sensorWindow(raw, 2000, s.config).quality.valid, false);
  }
  const raw = s.raw.accelerometer.filter((v) => v.t_receive_ms < 900 || v.t_receive_ms > 1200);
  const q = sensorWindow(raw, 2000, s.config).quality;
  assert.ok(q.reasons.includes('sensor_gap'));
  assert.ok(q.reasons.includes('receive_gap'));
  const dup = structuredClone(s.raw.accelerometer);
  dup[100].sensor_timestamp_s = dup[99].sensor_timestamp_s;
  assert.equal(sensorWindow(dup, 2000, s.config).quality.sensor_rate_hz, null);
});
test('baseline CV uses population standard deviation and observation notes preserve numbers', () => {
  const s = createDampingExample();
  s.raw.accelerometer.forEach((v) => {
    if (v.t_receive_ms < 3000) {
      v.phase_id = 'off_pre';
      v.x = Math.SQRT2 * 0.02 * Math.sin((2 * Math.PI * 10 * v.t_receive_ms) / 1000);
    }
    if (v.t_receive_ms >= 7600 && v.t_receive_ms < 8000) v.x *= 10;
  });
  const before = reanalyzeDamping(s);
  s.observations.extra_contact = true;
  const r = reanalyzeDamping(s),
    values = r.features
      .filter((f) => r.baseline.frame_ids.includes(f.frame_id))
      .map((f) => f.accel.ac_rms_g);
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  near(
    r.summary.baseline_cv,
    Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length) / mean,
  );
  for (const note of ['weak_motor_response', 'unstable_baseline', 'manual_artifact'])
    assert.ok(r.summary.quality_notes.includes(note));
  assert.deepEqual(r.summary.phases, before.summary.phases);
});
test('insufficient acceleration coverage blanks its summary independently of gyro', () => {
  const s = createDampingExample();
  s.raw.accelerometer = s.raw.accelerometer.filter(
    (v) => v.t_receive_ms < 10000 || v.t_receive_ms >= 12500,
  );
  const r = reanalyzeDamping(s);
  assert.equal(phase(r, 'pinch_low').accel_reduction_pct.valid, false);
  assert.equal(phase(r, 'pinch_low').gyro_rms_magnitude_rad_s.valid, true);
  assert.ok(r.features.some((f) => f.accel.ac_rms_g === null && f.gyro.valid));
});
test('v4 JSON roundtrip reproduces all features, baseline and summaries; source is immutable', () => {
  const s = createDampingExample(),
    original = serializeSession(s),
    r = importDamping(JSON.parse(original));
  assert.equal(serializeSession(s), original);
  assert.equal(r.source_session_id, s.session.id);
  assert.equal(r.data_origin, 'replay');
  assert.notEqual(r.session.id, s.session.id);
  assert.deepEqual(r.features, s.features);
  assert.deepEqual(r.summary, s.summary);
  assert.deepEqual(r.baseline, s.baseline);
  assert.match(sessionFilename(r), /^synthetic_full_\d{8}T\d{9}Z\.json$/);
});
test('legacy 35 second imports stay 35 seconds, retain original data, and have no invented gyroscope', () => {
  const old = createReplay(),
    before = serializeSession(old),
    s = importDamping(old);
  assert.equal(s.session.planned_duration_ms, 35000);
  assert.equal(s.session.actual_duration_ms, 35000);
  assert.equal(s.protocol_version, old.protocol_version);
  assert.equal(s.source_schema_version, '2.0');
  assert.equal(s.raw.gyroscope.length, 0);
  assert.equal(s.device.sensors.gyroscope.available, false);
  assert.equal(s.raw.accelerometer.length, old.raw_samples.length);
  assert.equal(serializeSession(old), before);
  assert.ok(!serializeSession(s).includes('kgf'));
  assert.equal(s.phases[3].target_level, 'pinch');
});
test('malformed replay configs cannot start unbounded analysis', () => {
  const s = createDampingExample();
  for (const bad of [
    {},
    { ...s, config: { ...s.config, hop_ms: 0 } },
    { ...s, session: { ...s.session, actual_duration_ms: Infinity } },
    { ...s, raw: { ...s.raw, gyroscope: [null] } },
  ])
    assert.throws(() => importDamping(bad));
});
test('common cursor selects the same frame; chart retains negative values and breaks only for gaps', () => {
  const s = createDampingExample();
  assert.equal(nearestFrame(s.features, 24024).window_end_ms, 24000);
  const points = [
    { t: 0, value: 40, context: 'steady' },
    { t: 100, value: -30, context: 'phase_transition' },
    { t: 200, value: null, context: 'steady' },
    { t: 300, value: 0, context: 'steady' },
  ];
  const paths = plotSegments(
    points,
    (x) => x,
    (y) => y,
    100,
  );
  assert.ok(paths.some((p) => p.path.includes('-30.00')));
  assert.equal(paths.at(-1).path, 'M300.00 0.00');
});
for (const platform of ['ios', 'android']) {
  test(`${platform}: live 31s collects both sensors, requests one 25s vibration and preserves late end samples`, () => {
    const seed = syntheticDampingSeed();
    seed.data_origin = 'live';
    seed.device.os = platform;
    const r = rig({}, seed, dampingProtocolForPlatform(platform));
    assert.equal(r.controller.start(r.seed), true);
    assert.equal(r.controller.start(r.seed), false);
    r.tick(3000);
    for (let t = 3000; t <= 34050; t += 10) {
      r.sample(t);
      r.sample(t, 'gyroscope');
      if (t % 100 === 0 && t < 34000) r.tick(t);
    }
    r.tick(34050);
    const s = r.finished[0];
    assert.equal(s.session.actual_duration_ms, 31050);
    assert.equal(s.raw.accelerometer.at(-1).t_receive_ms, 31050);
    assert.equal(s.raw.gyroscope.length, s.raw.accelerometer.length);
    assert.equal(s.features.at(-1).window_end_ms, 31000);
    const patterns = r.log.filter((v) => typeof v === 'object');
    assert.equal(patterns.length, 1);
    assert.equal(patterns[0].pattern, 25000);
    assert.equal(patterns[0].repeat, false);
    assert.equal(s.device.os, platform);
    assert.equal(
      s.config.vibration_mode,
      platform === 'ios' ? 'ios_core_haptics_continuous' : 'android_continuous',
    );
    assert.equal(s.vibration.api, platform === 'ios' ? 'CoreHaptics' : 'ReactNative.Vibration');
    assert.equal(s.vibration.intensity, platform === 'ios' ? 1.0 : null);
    assert.equal(s.vibration.sharpness, null);
    assert.equal(s.vibration.pattern, null);
    assert.equal(s.vibration.duration_ms, 25000);
    assert.equal(s.vibration.start_request_ms, platform === 'ios' ? 0 : 3000);
    assert.equal(s.vibration.stop_request_ms, platform === 'ios' ? 31050 : 28000);
    const replay = importDamping(JSON.parse(serializeSession(s)));
    assert.deepEqual(replay.vibration, s.vibration);
    assert.deepEqual(replay.features, s.features);
    assert.equal(r.log.filter((v) => v === 'subscribe:accelerometer').length, 1);
    assert.equal(r.log.filter((v) => v === 'subscribe:gyroscope').length, 1);
    assert.equal(r.timers.size, 0);
    assert.equal(r.listeners.accelerometer.size + r.listeners.gyroscope.size, 0);
    assert.ok(
      r.snapshots
        .find((v) => v.elapsed_ms === 7900)
        .session.features.every((f) => f.accel.reduction_pct === null),
    );
    assert.ok(
      r.snapshots.find((v) => v.elapsed_ms === 8000).session.features[0].accel.reduction_pct !==
        null,
    );
  });
  test(`${platform}: vibration stays off before 3s, runs once through phase changes, and stops at 28s`, () => {
    const r = rig({}, syntheticDampingSeed(), dampingProtocolForPlatform(platform));
    r.controller.start(r.seed);
    r.tick(3000); // End of preparation; measurement time is now zero.
    r.tick(5999);
    const nativeSchedule = platform === 'ios';
    assert.equal(r.log.filter((v) => typeof v === 'object').length, nativeSchedule ? 1 : 0);
    r.tick(6000);
    const command = r.log.find((v) => typeof v === 'object');
    assert.equal(command.pattern, 25000);
    assert.equal(command.repeat, false);
    assert.equal(command.now + (command.delay_ms ?? 0), 6000);
    for (const time of [11000, 16000, 21000, 26000, 30999]) r.tick(time);
    assert.equal(r.log.filter((v) => typeof v === 'object').length, 1);
    assert.equal(r.log.includes('cancel'), false);
    r.tick(31000);
    const s = r.controller.getSnapshot().session;
    assert.equal(s.vibration.scheduled_end_ms, 28000);
    assert.equal(r.log.filter((v) => v === 'cancel').length, nativeSchedule ? 0 : 1);
    assert.equal(r.controller.getSnapshot().stage, 'recording');
    r.tick(34000);
    assert.equal(r.finished[0].session.status, 'completed');
    assert.equal(r.finished[0].session.actual_duration_ms, 31000);
    assert.equal(r.log.filter((v) => typeof v === 'object').length, 1);
    assert.equal(r.log.filter((v) => v === 'cancel').length, 1);
  });
}
test('Android late requests use only remaining time; expired requests abort without starting', () => {
  for (const elapsed of [3350, 27999, 28000, 30000]) {
    const r = rig({}, syntheticDampingSeed(), dampingProtocolForPlatform('android'));
    r.controller.start(r.seed);
    r.tick(3000);
    r.tick(3000 + elapsed);
    const commands = r.log.filter((v) => typeof v === 'object');
    if (elapsed < 28000) {
      assert.deepEqual(commands, [
        { pattern: 28000 - elapsed, repeat: false, now: 3000 + elapsed },
      ]);
      r.tick(31000);
    } else {
      assert.deepEqual(commands, []);
      assert.equal(r.finished[0].session.status, 'aborted');
    }
    assert.equal(r.log.filter((v) => v === 'cancel').length, 1);
    r.controller.stop();
  }
});

function androidRig(overrides = {}, model = 'SM-G970N') {
  const seed = syntheticDampingSeed();
  seed.device.os = 'android';
  seed.device.detected_model = model;
  return rig(overrides, seed, dampingProtocolForPlatform('android'));
}

test('all Android models start with the standard duration request, even after removed selections', () => {
  for (const model of ['SM-G970N', 'SM-A156L', 'Pixel 9', null]) {
    for (const selection of [undefined, 'auto', 'renewed', 'waveform_repeat']) {
      const r = androidRig({}, model);
      r.controller.start(r.seed, selection);
      for (let t = 100; t <= 34000; t += 100) r.tick(t);
      assert.deepEqual(
        r.log.filter((v) => typeof v === 'object'),
        [{ pattern: 25000, repeat: false, now: 6000 }],
      );
      const s = r.finished[0];
      assert.equal(s.session.status, 'completed');
      assert.equal(s.vibration.android_renewal, undefined);
      assert.equal(s.vibration.android_waveform, undefined);
      assert.equal(s.vibration.stop_request_ms, 28000);
      assert.equal(r.timers.size, 0);
    }
  }
});

for (const preference of ['standard', 'waveform_once']) {
  const waveform = preference === 'waveform_once';
  test(preference + ': consecutive sessions use one finite request and preserve JSON', () => {
    const r = androidRig({}, 'SM-A156L');
    for (let cycle = 0; cycle < 2; cycle++) {
      const base = cycle * 34000;
      r.log.length = 0;
      r.controller.start({ ...r.seed, id: preference + '-' + cycle }, preference);
      for (let t = base + 100; t <= base + 34000; t += 100) r.tick(t);
      assert.deepEqual(
        r.log.filter((v) => typeof v === 'object'),
        [
          {
            pattern: waveform ? [0, 8000, 0, 8000, 0, 8000, 0, 1000] : 25000,
            repeat: false,
            now: base + 6000,
          },
        ],
      );
      const s = r.finished[cycle];
      assert.equal(s.session.status, 'completed');
      assert.equal(s.session.actual_duration_ms, 31000);
      assert.equal(s.vibration.start_request_ms, 3000);
      assert.equal(s.vibration.stop_request_ms, 28000);
      assert.equal(s.vibration.duration_ms, 25000);
      assert.equal(s.vibration.duration_s, 25);
      assert.equal(s.vibration.repeat, false);
      assert.equal(s.vibration.android_renewal, undefined);
      assert.deepEqual(
        s.vibration.android_waveform,
        waveform ? { mode: 'once', segment_ms: 8000, pause_ms: 0 } : undefined,
      );
      assert.equal(
        s.events.some((e) => e.type === 'vibration_renew_request'),
        false,
      );
      assert.equal(r.log.filter((v) => v === 'cancel').length, 1);
      assert.equal(r.timers.size, 0);
      const replay = importDamping(JSON.parse(serializeSession(s)));
      assert.deepEqual(replay.vibration, s.vibration);
      assert.deepEqual(replay.events, s.events);
      assert.deepEqual(replay.features, s.features);
      r.controller.settle(s);
      r.controller.reset();
    }
    // Selecting the other method for the next session must discard prior playback settings.
    r.controller.start(r.seed, waveform ? 'standard' : 'waveform_once');
    r.tick(71000);
    r.tick(74000);
    const session = r.controller.getSnapshot().session;
    assert.equal(session.vibration.android_waveform?.mode, waveform ? undefined : 'once');
    assert.equal(session.vibration.repeat, false);
    r.controller.stop();
  });

  test(
    preference + ': late starts use only remaining time and expired requests never start',
    () => {
      for (const elapsed of [3350, 27999.8, 28000, 30000]) {
        const r = androidRig();
        r.controller.start(r.seed, preference);
        r.tick(3000);
        r.tick(3000 + elapsed);
        const requests = r.log.filter((v) => typeof v === 'object');
        if (elapsed < 28000) {
          assert.equal(requests.length, 1);
          assert.equal(requests[0].repeat, false);
          if (waveform) {
            assert.equal(
              requests[0].pattern.reduce((sum, v) => sum + v, 0),
              Math.ceil(28000 - elapsed),
            );
          } else assert.equal(requests[0].pattern, 28000 - elapsed);
          r.tick(31000);
        } else assert.deepEqual(requests, []);
        r.controller.stop();
        const s = r.finished[0];
        assert.equal(r.log.filter((v) => v === 'cancel').length, 1);
        assert.deepEqual(importDamping(JSON.parse(serializeSession(s))).vibration, s.vibration);
      }
    },
  );

  test(
    preference +
      ': stop, background, back and disposal cancel before cleanup and ignore stale callbacks',
    () => {
      for (const reason of ['user_stop', 'app_state:background', 'android_back', 'screen_leave']) {
        const r = androidRig();
        r.controller.start(r.seed, preference);
        r.tick(3000);
        r.tick(6000);
        r.sample(6010);
        const stale = [...r.timers][0];
        r.log.length = 0;
        if (reason === 'screen_leave') r.controller.dispose();
        else r.controller.stop('aborted', reason);
        assert.deepEqual(r.log.slice(0, 4), [
          'cancel',
          'unsubscribe:accelerometer',
          'unsubscribe:gyroscope',
          'timer_clear',
        ]);
        r.tick(14000);
        stale();
        assert.equal(
          r.log.some((v) => typeof v === 'object'),
          false,
        );
        assert.equal(r.finished[0].raw.accelerometer.length, 1);
        assert.equal(r.finished[0].session.abort_reason, reason);
        assert.equal(r.timers.size, 0);
      }
    },
  );

  test(
    preference +
      ': pre-start cancellation and native request failure preserve importable partial records',
    () => {
      for (const scenario of ['countdown', 'before_motor', 'request_failure']) {
        const r = androidRig(
          scenario === 'request_failure'
            ? {
                vibrate: () => {
                  throw Error('native failure');
                },
              }
            : {},
        );
        r.controller.start(r.seed, preference);
        r.tick(scenario === 'countdown' ? 1000 : 3000);
        if (scenario === 'request_failure') r.tick(6000);
        r.controller.stop();
        assert.equal(r.log.filter((v) => v === 'cancel').length, 1);
        assert.equal(r.timers.size, 0);
        if (scenario === 'countdown') assert.equal(r.finished.length, 0);
        else {
          const s = r.finished[0];
          assert.equal(s.session.status, 'aborted');
          assert.deepEqual(importDamping(JSON.parse(serializeSession(s))).vibration, s.vibration);
        }
      }
    },
  );
}

test('historical Android renewal and repeating waveform JSON retains its original settings and events', () => {
  for (const kind of ['galaxy_s10e', 'galaxy_buddy3', 'manual', 'waveform_repeat']) {
    const s = createDampingExample(dampingProtocolForPlatform('android'));
    s.vibration.start_request_ms = 3000;
    if (kind === 'waveform_repeat') {
      s.vibration.android_waveform = { mode: 'repeat', segment_ms: 8000, pause_ms: 0 };
      s.vibration.pattern = [0, 8000];
      s.vibration.repeat = true;
      s.vibration.duration_ms = null;
    } else {
      s.vibration.android_renewal = { request_ms: 9000, interval_ms: 8000, reason: kind };
      s.vibration.duration_ms = 9000;
      s.events.push({
        type: 'vibration_renew_request',
        actual_ms: 11000,
        planned_ms: 11000,
        phase_id: 'pinch_low',
        detail: JSON.stringify({ pattern: 9000, repeat: false }),
        sensor: null,
      });
    }
    const replay = importDamping(JSON.parse(serializeSession(s)));
    assert.deepEqual(replay.vibration, s.vibration);
    assert.deepEqual(replay.events, s.events);
    assert.deepEqual(replay.features, s.features);
  }
});

test('iOS ignores Android selections and retains its Core Haptics schedule', () => {
  for (const preference of ['standard', 'waveform_once', 'auto', 'renewed', 'waveform_repeat']) {
    const r = rig();
    r.controller.start(r.seed, preference);
    r.tick(3000);
    const s = r.controller.getSnapshot().session;
    assert.equal(s.vibration.android_waveform, undefined);
    assert.equal(s.vibration.android_renewal, undefined);
    assert.equal(s.vibration.repeat, false);
    assert.equal(r.log.filter((v) => typeof v === 'object').length, 1);
    assert.equal(r.log.find((v) => typeof v === 'object').kind, 'schedule');
    r.controller.stop();
  }
});

test('delayed actual cue assigns raw samples and stable summaries to actual boundaries', () => {
  const r = rig();
  r.controller.start(r.seed);
  r.tick(3000);
  r.tick(6000);
  r.tick(10000);
  r.sample(11200);
  assert.equal(r.controller.getSnapshot().session.raw.accelerometer.at(-1).phase_id, 'light_ref');
  r.tick(11500);
  r.sample(11510);
  const s = r.controller.getSnapshot().session;
  assert.equal(s.phases.find((p) => p.phase_id === 'light_ref').actual_end_ms, 8500);
  assert.equal(s.phases.find((p) => p.phase_id === 'pinch_low').actual_start_ms, 8500);
  assert.equal(s.raw.accelerometer.at(-1).phase_id, 'pinch_low');
  assert.equal(phaseAtActual(s.phases, 8200).phase_id, 'light_ref');
  assert.equal(s.baseline.available_at_ms, 8500);
  r.controller.stop();
});
for (const platform of ['ios', 'android']) {
  for (const reason of platform === 'android'
    ? ['app_state:background', 'android_back']
    : ['app_state:background']) {
    test(`${platform} ${reason}: abort cancels before cleanup and preserves samples`, () => {
      const r = rig({}, syntheticDampingSeed(), dampingProtocolForPlatform(platform));
      r.controller.start(r.seed);
      r.tick(3000);
      const callback = [...r.listeners.gyroscope][0];
      r.tick(6000);
      r.sample(6010);
      r.sample(6010, 'gyroscope');
      r.log.length = 0;
      r.controller.stop('aborted', reason);
      assert.deepEqual(r.log.slice(0, 4), [
        'cancel',
        'unsubscribe:accelerometer',
        'unsubscribe:gyroscope',
        'timer_clear',
      ]);
      assert.equal(r.finished[0].session.status, 'aborted');
      assert.equal(r.finished[0].session.abort_reason, reason);
      assert.equal(r.finished[0].raw.gyroscope.length, 1);
      callback({ x: 0, y: 0, z: 10, timestamp: 9999 });
      assert.equal(r.finished[0].raw.gyroscope.length, 1);
    });
  }
}
test('gyro subscription failure is tolerated but motor scheduling failure aborts', () => {
  const r = rig({
    subscribe: (sensor, cb) => {
      if (sensor === 'gyroscope') throw Error('unavailable');
      return () => {};
    },
    scheduleHaptics: () => {
      throw Error('motor error');
    },
  });
  r.controller.start(r.seed);
  r.tick(3000);
  r.tick(9000);
  assert.equal(r.controller.getSnapshot().stage, 'saving');
  r.tick(13000);
  r.controller.stop();
  const s = r.finished[0];
  assert.equal(s.device.sensors.gyroscope.available, false);
  assert.equal(s.vibration.start_succeeded, false);
  assert.ok(s.events.some((e) => e.type === 'vibration_start_failed'));
  assert.ok(s.summary.quality_notes.includes('vibration_start_failed'));
});
test('timestamp reset is recorded without dropping raw sample or filling the gap', () => {
  const r = rig();
  r.controller.start(r.seed);
  r.tick(3000);
  r.sample(3010);
  r.sample(3020, 'accelerometer', { timestamp: 1 });
  r.controller.stop();
  const s = r.finished[0];
  assert.equal(s.raw.accelerometer.length, 2);
  assert.equal(s.raw.accelerometer[1].valid, false);
  assert.ok(s.events.some((e) => e.type === 'timestamp_reset'));
  assert.equal(s.summary.sensors.accelerometer.sensor_rate_hz, null);
});
test('countdown cancellation produces no record and releases the timer', () => {
  const r = rig();
  r.controller.start(r.seed);
  r.tick(1000);
  r.controller.stop();
  assert.equal(r.finished.length, 0);
  assert.equal(r.timers.size, 0);
  assert.equal(r.controller.getSnapshot().stage, 'ready');
});

test('31s contract: seven contiguous phases, 291 frames, 11/6 summary windows and 8s baseline', () => {
  const s = createDampingExample();
  assert.equal(s.schema_version, '4.0');
  assert.equal(s.session.planned_duration_ms, 31000);
  assert.equal(s.protocol_version, 'expo_desk_pinch_continuous_31s_v1');
  assert.equal(s.analysis_version, 'accel_ac_rms_2s_continuous_31s_v1');
  assert.deepEqual(
    s.phases.map((p) => [p.phase_id, p.planned_start_ms, p.planned_end_ms]),
    [
      ['off_pre', 0, 3000],
      ['light_ref', 3000, 8000],
      ['pinch_low', 8000, 13000],
      ['pinch_medium', 13000, 18000],
      ['pinch_higher', 18000, 23000],
      ['light_recovery', 23000, 28000],
      ['off_post', 28000, 31000],
    ],
  );
  assert.equal(s.config.countdown_ms, 3000);
  assert.equal(s.features.length, 291);
  assert.equal(s.features[0].window_end_ms, 2000);
  assert.equal(s.features.at(-1).window_end_ms, 31000);
  assert.equal(s.baseline.source_start_ms, 5000);
  assert.equal(s.baseline.source_end_ms, 8000);
  assert.equal(s.baseline.available_at_ms, 8000);
  assert.deepEqual(
    s.summary.phases.map((p) => p.accel_ac_rms_g.expected_frames),
    [6, 11, 11, 11, 11, 11, 6],
  );
  assert.ok(s.summary.phases.every((p) => p.accel_ac_rms_g.valid));
  assert.equal(s.features.find((f) => f.window_end_ms === 5000).context, 'motor_settle');
  assert.equal(s.features.find((f) => f.window_end_ms === 5100).context, 'phase_transition');
  assert.equal(s.features.find((f) => f.window_end_ms === 7000).context, 'steady');
});

test('iOS schedules once before playback; stalled JS cannot extend or restart the native 25s event', () => {
  const r = rig();
  r.controller.start(r.seed);
  r.tick(2999);
  assert.equal(r.listeners.accelerometer.size, 0);
  assert.equal(r.log.filter((v) => typeof v === 'object').length, 0);
  r.tick(3000);
  const v = r.controller.getSnapshot().session.vibration;
  assert.equal(v.schedule_request_ms, 0);
  assert.equal(v.scheduled_start_ms, 3000);
  assert.equal(v.scheduled_end_ms, 28000);
  assert.equal(
    v.native_receipt.native_scheduled_end_ms - v.native_receipt.native_scheduled_start_ms,
    25000,
  );
  r.tick(33000); // Completion arrives late in JS; the native schedule did not move.
  assert.equal(r.controller.getSnapshot().session.vibration.completion_received_ms, 30000);
  assert.equal(r.log.filter((v) => typeof v === 'object').length, 1);
  r.tick(34000);
  assert.equal(r.finished[0].vibration.scheduled_end_ms, 28000);
  assert.ok(r.finished[0].summary.quality_notes.includes('timing_mismatch')); // Skipped visual cues.
});

for (const type of ['engine_stopped', 'engine_reset', 'playback_error']) {
  test(`${type}: abort preserves data, releases resources and ignores later native callbacks`, () => {
    const r = rig();
    r.controller.start(r.seed);
    r.tick(3000);
    r.tick(6000);
    r.sample(6010);
    const cb = [...r.hapticListeners][0];
    r.native(type, 6500);
    const s = r.finished[0];
    assert.equal(s.session.status, 'aborted');
    assert.equal(s.session.abort_reason, `haptic_${type}`);
    assert.equal(s.raw.accelerometer.length, 1);
    assert.equal(s.vibration.native_events[0].native_event_ms, 906500);
    assert.equal(s.vibration.native_events[0].received_ms, 3500);
    assert.equal(s.vibration.hardware_onset_verified, false);
    assert.equal(r.hapticListeners.size, 0);
    assert.equal(r.timers.size, 0);
    cb({ playback_id: s.session.id, type: 'completed', native_event_ms: 999999, detail: null });
    assert.equal(r.finished.length, 1);
    assert.equal(s.vibration.completion_received_ms, null);
  });
}

test('missing native completion or wrong iOS mode cannot produce completed v4 records', () => {
  for (const overrides of [{ subscribeHaptics: () => () => {} }, { scheduleHaptics: undefined }]) {
    const r = rig(overrides);
    r.controller.start(r.seed);
    for (const t of [3000, 6000, 11000, 16000, 21000, 26000, 31000, 34000]) r.tick(t);
    assert.equal(r.finished[0].session.status, 'aborted');
  }
  const r = rig({}, syntheticDampingSeed(), {
    ...DAMPING_PROTOCOL,
    vibration_mode: 'android_continuous',
  });
  r.controller.start(r.seed);
  for (const t of [3000, 6000, 11000, 16000, 21000, 26000, 31000, 34000]) r.tick(t);
  assert.equal(r.finished[0].session.status, 'aborted');
});

test('timing mismatch invalidates formal summaries without erasing baseline, raw data or observed curves', () => {
  const source = createDampingExample();
  source.events.push({
    type: 'timing_mismatch',
    planned_ms: 8000,
    actual_ms: 8251,
    phase_id: 'pinch_low',
    sensor: null,
    detail: 'phase_transition; delta_ms=251',
  });
  const s = reanalyzeDamping(source);
  assert.equal(s.baseline.accel_ac_rms_g, source.baseline.accel_ac_rms_g);
  assert.deepEqual(s.features, source.features);
  assert.equal(s.background, undefined);
  assert.deepEqual(s.raw, source.raw);
  assert.ok(
    s.summary.phases.every(
      (p) =>
        !p.accel_reduction_pct.valid && p.accel_reduction_pct.reasons.includes('timing_mismatch'),
    ),
  );
  assert.deepEqual(importDamping(JSON.parse(serializeSession(s))).summary, s.summary);
});

test('250ms cue delay is accepted, 251ms is recorded as timing_mismatch', () => {
  for (const delay of [250, 251]) {
    const r = rig();
    r.controller.start(r.seed);
    r.tick(3000);
    r.tick(6000);
    r.tick(11000 + delay);
    const s = r.controller.getSnapshot().session;
    assert.equal(
      s.events.some((e) => e.type === 'timing_mismatch'),
      delay > 250,
    );
    assert.equal(s.phases[2].actual_start_ms, 8000 + delay);
    r.controller.stop();
  }
});

test('historical 72s v3 imports preserve their own timeline and calculations', () => {
  const oldRows = [
    ['off_pre', 0, 3, 'off'],
    ['motor_settle', 3, 10, 'settle'],
    ['light_ref', 10, 18, 'contact'],
    ['pinch_low', 18, 26, 'low'],
    ['light_after_low', 26, 34, 'contact'],
    ['pinch_medium', 34, 42, 'medium'],
    ['light_after_medium', 42, 50, 'contact'],
    ['pinch_higher', 50, 58, 'higher'],
    ['light_after_higher', 58, 66, 'contact'],
    ['off_post', 66, 72, 'off'],
  ];
  const oldConfig = {
    ...DAMPING_PROTOCOL,
    recording_duration_ms: undefined,
    duration_ms: 72000,
    protocol_version: 'expo_desk_pinch_attenuation_72s_continuous_3_28_v1',
    analysis_version: 'accel_ac_rms_2s_fixed_baseline_v1',
    vibration_mode: 'ios_continuous',
    off_phase_settle_ms: undefined,
    command_late_ms: undefined,
    phases: oldRows.map(([phase_id, start, end, target_level]) => ({
      ...DAMPING_PROTOCOL.phases[0],
      phase_id,
      target_level,
      planned_start_ms: start * 1000,
      planned_end_ms: end * 1000,
    })),
  };
  const old = createDampingExample(oldConfig),
    original = serializeSession(old);
  const s = importDamping(JSON.parse(original));
  assert.equal(s.schema_version, '3.0');
  assert.equal(s.session.planned_duration_ms, 72000);
  assert.equal(s.session.actual_duration_ms, 72000);
  assert.equal(s.phases.length, 10);
  assert.equal(s.features.length, 701);
  assert.deepEqual(s.features, old.features);
  assert.deepEqual(s.summary, old.summary);
  assert.equal(serializeSession(old), original);
  assert.equal(DAMPING_PROTOCOL.recording_duration_ms, 31000);
});

test('unexpected early native completion aborts instead of claiming the full 25s event', () => {
  const r = rig();
  r.controller.start(r.seed);
  r.tick(3000);
  r.tick(6000);
  r.sample(6010);
  r.native('completed', 7000);
  assert.equal(r.finished[0].session.abort_reason, 'haptic_early_completion');
  assert.ok(r.finished[0].summary.quality_notes.includes('timing_mismatch'));
  assert.equal(r.finished[0].raw.accelerometer.length, 1);
});

test('invalid native receipt abort remains an importable partial v4 record', () => {
  const r = rig({ scheduleHaptics: () => ({ playback_id: 'invalid', native_request_ms: NaN }) });
  r.controller.start(r.seed);
  r.tick(3000);
  const s = r.finished[0];
  assert.equal(s.session.status, 'aborted');
  assert.equal(s.vibration.native_receipt, null);
  assert.equal(importDamping(JSON.parse(serializeSession(s))).session.status, 'aborted');
});

test('sharpness omission is recorded while historical explicit sharpness and intensity remain unchanged', () => {
  const current = createDampingExample();
  assert.equal(current.vibration.intensity, 1.0);
  assert.equal(current.vibration.sharpness, null);
  assert.equal(current.config.haptic_sharpness, null);
  assert.equal(current.vibration.settings_id, 'continuous_i1.0_sharpness_unspecified_v1');
  const saved = JSON.parse(serializeSession(current));
  const imported = importDamping(saved);
  assert.equal(imported.vibration.intensity, 1.0);
  assert.equal(imported.vibration.sharpness, null);
  for (const intensity of [0.5, 1.0]) {
    const id = intensity === 0.5 ? 'continuous_i0.5_s0.5_v1' : 'continuous_i1.0_s0.5_v1';
    const previous = createDampingExample({
      ...DAMPING_PROTOCOL,
      haptic_intensity: intensity,
      haptic_sharpness: 0.5,
      haptic_settings_id: id,
    });
    const original = serializeSession(previous);
    const replay = importDamping(JSON.parse(original));
    assert.equal(replay.vibration.intensity, intensity);
    assert.equal(replay.config.haptic_intensity, intensity);
    assert.equal(replay.vibration.sharpness, 0.5);
    assert.equal(replay.config.haptic_sharpness, 0.5);
    assert.equal(replay.vibration.settings_id, id);
    assert.deepEqual(replay.features, current.features);
    assert.equal(serializeSession(previous), original);
  }
  for (const mutate of [
    (s) => {
      s.config.haptic_sharpness = 0.5;
    },
    (s) => {
      s.vibration.sharpness = 0.5;
    },
    (s) => {
      delete s.config.haptic_sharpness;
    },
    (s) => {
      delete s.vibration.sharpness;
    },
  ]) {
    const changed = structuredClone(saved);
    mutate(changed);
    assert.throws(() => importDamping(changed));
  }
});

const {
  rampProtocolForPlatform: rampForPlatform,
  legacyRampProtocolForPlatform,
} = require('../.test-build/config/dampingProtocol.js');

test('30-second ramp records 15 seconds with one vibration request and 15 seconds without on both platforms', () => {
  for (const platform of ['ios', 'android']) {
    for (const preference of ['standard', 'waveform_once']) {
      const r = rig({}, syntheticDampingSeed(), rampForPlatform(platform));
      r.controller.start(r.seed, preference, preference);
      r.tick(2999);
      assert.equal(r.controller.getSnapshot().stage, 'countdown');
      r.tick(3000);
      r.sample(3000);
      r.tick(17999);
      r.sample(17999);
      r.tick(18000);
      assert.equal(r.controller.getSnapshot().stage, 'recording');
      assert.equal(r.finished.length, 0);
      if (platform === 'android') assert.equal(r.log.filter((v) => v === 'cancel').length, 1);
      else assert.equal(r.controller.getSnapshot().session.vibration.completion_received_ms, 15000);
      r.sample(18000);
      r.sample(32990);
      r.sample(33001); // Beyond the acquisition endpoint.
      r.tick(33010);
      const [s] = r.finished;
      assert.equal(s.session.status, 'completed');
      assert.equal(s.session.actual_duration_ms, 30000);
      assert.equal(s.schema_version, '6.0');
      assert.deepEqual(
        s.phases.map((p) => [p.phase_id, p.actual_start_ms, p.actual_end_ms]),
        [
          ['pinch_ramp_on', 0, 15000],
          ['pinch_ramp_off', 15000, 30000],
        ],
      );
      assert.deepEqual(
        s.raw.accelerometer.map((p) => p.t_receive_ms),
        [0, 14999, 15000, 29990],
      );
      assert.deepEqual(
        s.raw.accelerometer.map((p) => p.phase_id),
        ['pinch_ramp_on', 'pinch_ramp_on', 'pinch_ramp_off', 'pinch_ramp_off'],
      );
      assert.equal(s.paired, undefined);
      assert.equal(s.vibration.scheduled_end_ms, 15000);
      if (platform === 'ios') {
        assert.equal(r.hapticRequests.length, 1);
        assert.equal(r.hapticRequests[0].duration_ms, 15000);
        assert.equal(r.hapticRequests[0].delay_ms, 0);
        assert.equal(r.hapticRequests[0].paired, undefined);
      } else {
        const requests = r.log.filter((c) => c && typeof c === 'object');
        assert.equal(requests.length, 1);
        assert.deepEqual(
          requests[0].pattern,
          preference === 'standard' ? 15000 : [0, 8000, 0, 7000],
        );
      }
      assert.deepEqual(importDamping(JSON.parse(serializeSession(s))).raw, s.raw);
    }
  }
});

test('legacy 25-second ramp clips acquisition at the endpoint while a delayed native completion is received', () => {
  let nativeEvent;
  const r = rig(
    {
      subscribeHaptics: (cb) => {
        nativeEvent = cb;
        return () => {};
      },
    },
    syntheticDampingSeed(),
    legacyRampProtocolForPlatform('ios'),
  );
  r.controller.start(r.seed);
  r.tick(3000);
  r.tick(28010);
  assert.equal(r.finished.length, 0);
  r.sample(28020);
  nativeEvent({ type: 'completed', playback_id: r.seed.id, native_event_ms: 928000, detail: null });
  r.tick(28100);
  assert.equal(r.finished[0].session.status, 'completed');
  assert.equal(r.finished[0].session.actual_duration_ms, 25000);
  assert.equal(r.finished[0].raw.accelerometer.length, 0);
  assert.equal(
    importDamping(JSON.parse(serializeSession(r.finished[0]))).config.recording_duration_ms,
    25000,
  );
});

test('ramp preserves the raw tail and completed windows of an interrupted motor-off control', () => {
  const r = rig({}, syntheticDampingSeed(), rampForPlatform('ios'));
  r.controller.start(r.seed, 'standard', 'standard', false);
  r.tick(3000);
  for (let ms = 3000; ms <= 5360; ms += 10) r.sample(ms);
  r.controller.stop();
  const s = r.finished[0];
  assert.equal(s.session.status, 'aborted');
  assert.equal(s.session.actual_duration_ms, 2360);
  assert.equal(s.raw.accelerometer.length, 237);
  assert.equal(s.features.length, 1);
  assert.equal(s.vibration.api, 'none');
  assert.deepEqual(importDamping(JSON.parse(serializeSession(s))).features, s.features);
});

test('ramp resolves independent XYZ frequencies, signed data and window amplitudes after JSON replay', () => {
  const s = createExample(rampForPlatform('ios'));
  assert.equal(s.features.length, 57);
  const window = s.features.find((f) => f.window_end_ms === 15000).accel;
  assert.equal(s.features.find((f) => f.window_end_ms === 15500).context, 'phase_transition');
  assert.equal(s.features.find((f) => f.window_end_ms === 17000).context, 'motor_off');
  assert.equal(
    s.features.at(-1).accel.spectrum.find((b) => b.frequency_hz === 26).axis_rms_g[1],
    0,
  );
  const peaks = [0, 1, 2].map((axis) =>
    window.spectrum.reduce((a, b) => (a.axis_rms_g[axis] >= b.axis_rms_g[axis] ? a : b)),
  );
  assert.deepEqual(
    peaks.map((p) => p.frequency_hz),
    [10, 26, 8],
  );
  near(peaks[0].axis_rms_g[0], 0.002);
  near(peaks[2].axis_rms_g[2], 0.004 / Math.sqrt(2));
  near(
    window.axis_peak_to_peak_g[0],
    Math.max(
      ...s.raw.accelerometer
        .filter((r) => r.t_receive_ms >= 13000 && r.t_receive_ms < 15000)
        .map((r) => r.x),
    ) -
      Math.min(
        ...s.raw.accelerometer
          .filter((r) => r.t_receive_ms >= 13000 && r.t_receive_ms < 15000)
          .map((r) => r.x),
      ),
  );
  assert.ok(s.raw.accelerometer.some((v) => v.x < 0));
  assert.ok(
    peaks[1].axis_rms_g[1] >
      s.features[0].accel.spectrum.find((b) => b.frequency_hz === 26).axis_rms_g[1],
  );
  assert.equal(s.baseline.valid, false);
  assert.ok(s.features.every((f) => f.accel.reduction_pct === null));
  const input = JSON.parse(serializeSession(s));
  input.features[0].accel.spectrum = [];
  assert.deepEqual(importDamping(input).features, s.features);
  input.config.component_analysis.step_hz = 0;
  assert.throws(() => importDamping(input), /JSON/);
});

test('ramp spectrum omits unsupported high frequencies and does not bridge missing sensor data', () => {
  const s = createExample(rampForPlatform('ios'));
  s.raw.accelerometer = s.raw.accelerometer.filter(
    (r, i) => i % 2 === 0 && (r.t_receive_ms < 4000 || r.t_receive_ms >= 6000),
  );
  const replay = reanalyzeDamping(s);
  const bins = replay.features[0].accel.spectrum;
  assert.ok(bins.length > 0 && bins.at(-1).frequency_hz < 25);
  const gap = replay.features.find((f) => f.window_end_ms === 6000).accel;
  assert.equal(gap.spectrum, null);
  assert.equal(gap.axis_peak_to_peak_g, null);
  assert.equal(gap.axis_ac_rms_g, null);
});

test('ramp gyroscope preserves angular units for live windows and rebuilds old JSON from raw rotations', () => {
  const input = JSON.parse(serializeSession(createExample(rampForPlatform('ios'))));
  for (const f of input.features) {
    delete f.gyro.axis_peak_to_peak_rad_s;
    delete f.gyro.spectrum;
  }
  const replay = importDamping(input);
  const { gyro } = replay.features[0];
  near(gyro.axis_ac_rms_rad_s[0], 0.03 / Math.SQRT2);
  near(gyro.axis_peak_to_peak_rad_s[0], 0.06);
  near(gyro.axis_peak_to_peak_rad_s[1], 0.04);
  near(gyro.axis_peak_to_peak_rad_s[2], 0);
  near(gyro.mean_rad_s[2], 0.015);
  near(gyro.spectrum.find((b) => b.frequency_hz === 5).axis_rms_rad_s[0], 0.03 / Math.SQRT2);
  near(gyro.spectrum.find((b) => b.frequency_hz === 12.5).axis_rms_rad_s[1], 0.02 / Math.SQRT2);
  near(replay.features.at(-1).gyro.axis_ac_rms_rad_s[1], 0);
  assert.ok(gyro.spectrum.at(-1).frequency_hz < 25);
  assert.equal(replay.features[0].accel.spectrum.at(-1).frequency_hz, 45);

  replay.session.status = 'recording';
  const live = analyzeDampingWindow(replay, 2000).gyro;
  assert.deepEqual(live.axis_peak_to_peak_rad_s, gyro.axis_peak_to_peak_rad_s);
  assert.equal(live.spectrum, undefined);
  replay.raw.gyroscope = [];
  const missing = analyzeDampingWindow(replay, 2000);
  assert.equal(missing.gyro.axis_peak_to_peak_rad_s, null);
  assert.equal(missing.gyro.spectrum, null);
  assert.deepEqual(missing.accel.axis_ac_rms_g, replay.features[0].accel.axis_ac_rms_g);
});

const {
  dampingProtocolForPlatform: gyroZProtocol,
  legacyGyroProtocolForPlatform: legacyGyro,
} = require('../.test-build/config/dampingProtocol.js');

test('default protocol records 3 seconds of quiet contact then four 6-second holds under one continuous command', () => {
  for (const platform of ['ios', 'android']) {
    for (const mode of ['standard', 'waveform_once']) {
      const r = rig({}, syntheticDampingSeed(), gyroZProtocol(platform));
      assert.equal(r.controller.start(r.seed, mode, mode, false), false);
      assert.ok(r.controller.start(r.seed, mode, mode));
      r.tick(2999);
      assert.equal(r.controller.getSnapshot().stage, 'countdown');
      r.tick(3000);
      r.tick(5999);
      if (platform === 'android')
        assert.equal(r.log.filter((v) => v && typeof v === 'object').length, 0);
      for (const t of [6000, 12000, 18000, 24000, 30000]) r.tick(t);
      const [s] = r.finished;
      assert.equal(s.session.status, 'completed');
      assert.equal(s.config.vibration_duration_ms, 24000);
      assert.deepEqual(
        s.phases.map((p) => [p.phase_id, p.actual_start_ms, p.actual_end_ms, p.motor_on]),
        [
          ['contact_quiet', 0, 3000, false],
          ['contact_ref', 3000, 9000, true],
          ['low', 9000, 15000, true],
          ['medium', 15000, 21000, true],
          ['high', 21000, 27000, true],
        ],
      );
      if (platform === 'ios') {
        assert.equal(r.hapticRequests.length, 1);
        assert.equal(r.hapticRequests[0].duration_ms, 24000);
        assert.equal(r.hapticRequests[0].delay_ms, 3000);
      } else {
        assert.deepEqual(
          r.log.filter((v) => v && typeof v === 'object').map((v) => v.pattern),
          [mode === 'standard' ? 24000 : [0, 8000, 0, 8000, 0, 8000]],
        );
      }
      assert.equal(importDamping(JSON.parse(serializeSession(s))).schema_version, '8.0');
      r.controller.settle(s);
      const updatesAtFinish = r.snapshots.length;
      for (let t = 30250; t <= 35000; t += 250) r.tick(t);
      assert.equal(r.snapshots.length, updatesAtFinish);
      assert.equal(r.finished.length, 1);
      assert.equal(r.timers.size, 0);
    }
  }
});

test('grip bands follow delivered cues, clip a partial recording, and identify windows crossing a cue', () => {
  const r = rig({}, syntheticDampingSeed(), legacyGyro('ios'));
  r.controller.start(r.seed);
  for (const t of [3000, 9300, 15100, 16600]) r.tick(t);
  const active = r.controller.getSnapshot().session;
  const bands = gripPhaseBands(active);
  assert.deepEqual(
    bands.map((b) => [b.label, b.start, b.end]),
    [
      ['무접촉', 0, 6300],
      ['약하게', 6300, 12100],
      ['중간', 12100, 13600],
    ],
  );
  assert.equal(gripWindowLabel(active, { window_start_ms: 4300, window_end_ms: 6300 }), '무접촉');
  assert.equal(gripWindowLabel(active, { window_start_ms: 6300, window_end_ms: 8300 }), '약하게');
  assert.equal(
    gripWindowLabel(active, { window_start_ms: 11000, window_end_ms: 13000 }),
    '약하게 → 중간',
  );
  r.controller.stop();
  assert.deepEqual(gripPhaseBands(r.finished[0]), bands);
  assert.deepEqual(gripPhaseBands({ ...active, config: rampForPlatform('ios') }), []);
});

test('Z damping compares signed changes of Z alone against untouched reference and replays from raw samples', () => {
  const s = createExample(legacyGyro('ios'));
  const input = JSON.parse(serializeSession(s));
  for (const p of input.raw.gyroscope) {
    p.x = 2;
    p.y = p.sample_id % 2 ? -8 : 8;
    if (p.phase_id === 'medium') p.z *= 3;
    if (p.phase_id === 'high' && p.t_receive_ms < 19000) p.z += p.y;
  }
  input.raw.accelerometer = [];
  input.gyro_z_damping.phases[1].reduction_pct = 999;
  const replay = importDamping(input);
  const result = replay.gyro_z_damping;
  near(result.reference_ac_rms_rad_s, 0.04 / Math.SQRT2);
  for (const [i, expected] of [0, 25, -50, 75].entries())
    near(result.phases[i].reduction_pct, expected);
  assert.ok(result.phases.every((p) => p.ac_rms_rad_s.valid_frames === 7));
  const referenceMissing = structuredClone(input);
  referenceMissing.raw.gyroscope = input.raw.gyroscope.filter((p) => p.phase_id !== 'untouched');
  assert.ok(
    importDamping(referenceMissing).gyro_z_damping.phases.every((p) => p.reduction_pct === null),
  );
  for (const p of input.raw.gyroscope) if (p.phase_id === 'untouched') p.z = 0;
  assert.ok(importDamping(input).gyro_z_damping.phases.every((p) => p.reduction_pct === null));
});

test('partial gyro-Z sessions keep completed stages and withhold the unfinished grip', () => {
  const r = rig({}, syntheticDampingSeed(), legacyGyro('ios'));
  r.controller.start(r.seed);
  for (let t = 3000; t <= 16300; t += 10) {
    if (t % 100 === 0) r.tick(t);
    r.sample(t, 'gyroscope', { z: Math.cos((2 * Math.PI * t) / 100) });
  }
  r.controller.stop();
  const [s] = r.finished;
  assert.equal(s.session.status, 'aborted');
  const p = s.gyro_z_damping.phases;
  near(p[1].reduction_pct, 0);
  assert.ok(p.slice(2).every((row) => row.reduction_pct === null));
  assert.deepEqual(importDamping(JSON.parse(serializeSession(s))).gyro_z_damping, s.gyro_z_damping);
});

test('contact baseline survives import of historical microphone-enabled motion recordings', () => {
  const s = createExample(gyroZProtocol('ios'));
  assert.equal(s.config.reference_phase_id, 'contact_ref');
  near(s.gyro_z_damping.reference_ac_rms_rad_s, 0.04 / Math.SQRT2);
  assert.equal(s.gyro_z_damping.phases[0].reduction_pct, null);
  near(s.gyro_z_damping.phases.at(-1).reduction_pct, 75);
  assert.equal('microphone' in s, false);
  const old = {
    ...s,
    microphone: { input: 'builtInMic', issue: null, spectrum: null },
    microphone_summary: null,
  };
  const replay = importDamping(old);
  assert.deepEqual(replay.gyro_z_damping, s.gyro_z_damping);
  assert.deepEqual(replay.raw, s.raw);
  assert.equal('microphone' in replay, false);
  assert.equal('microphone_summary' in replay, false);
  assert.equal(old.microphone.input, 'builtInMic');
});

test('live raw plots preserve single-sample signed peaks, gravity and gaps before the first RMS window', () => {
  const r = rig({}, syntheticDampingSeed(), gyroZProtocol('android'));
  r.controller.start(r.seed);
  r.tick(3000);
  for (let i = 0; i < 10; i++) {
    const timestamp = (i < 5 ? i : i + 50) / 100;
    r.sample(3010 + i * 10, 'accelerometer', {
      timestamp,
      x: i === 3 ? -0.4 : 0.01,
      y: 0.02,
      z: 1,
    });
    r.sample(3010 + i * 10, 'gyroscope', {
      timestamp,
      x: 0.03,
      y: -0.05,
      z: i === 5 ? 0.7 : -0.02,
    });
  }
  r.tick(3110);
  const s = r.snapshots.at(-1).session;
  assert.equal(s.features.length, 0);
  for (const sensor of ['accelerometer', 'gyroscope']) {
    for (const [axis, key] of ['x', 'y', 'z'].entries()) {
      const points = motionAxisPoints(s, sensor, axis, 'raw');
      assert.deepEqual(
        points.map((p) => [p.t, p.value]),
        s.raw[sensor].map((p) => [p.t_receive_ms, p[key]]),
      );
      assert.equal(points[5].breakBefore, true);
      assert.equal(
        plotSegments(
          points,
          (v) => v,
          (v) => v,
          s.config.max_receive_gap_ms,
        ).length,
        2,
      );
      assert.deepEqual(motionAxisPoints(s, sensor, axis, 'raw', 41), points.slice(4));
      assert.deepEqual(motionAxisPoints(s, sensor, axis, 'rms'), []);
    }
  }
});

test('motion charts read each stored axis RMS at the window end with mg and rad/s units and preserve missing windows', () => {
  const s = createExample(gyroZProtocol('ios'));
  s.features[1].gyro.axis_ac_rms_rad_s = null;
  for (const axis of [0, 1, 2]) {
    assert.deepEqual(
      motionAxisPoints(s, 'accelerometer', axis, 'rms').map((p) => [p.t, p.value]),
      s.features.map((f) => [f.window_end_ms, f.accel.axis_ac_rms_g[axis] * 1000]),
    );
    assert.deepEqual(
      motionAxisPoints(s, 'gyroscope', axis, 'rms').map((p) => p.value),
      s.features.map((f) => f.gyro.axis_ac_rms_rad_s?.[axis] ?? null),
    );
  }
});

const { vibrationOnlyProtocolForPlatform } = require('../.test-build/config/dampingProtocol.js');

test('export name uses the editable model, recorded measurement mode and UTC start time', () => {
  const session = createExample(vibrationOnlyProtocolForPlatform('ios'));
  session.session.started_at_utc = '2026-12-11T14:41:49.123+09:00';
  session.device = { ...session.device, os: 'ios', detected_model: 'iPhone16,1', model: null };
  assert.equal(sessionFilename(session), 'iPhone16,1_vibration-only_20261211T054149123Z.json');
  session.device.model = '  Lab / iPhone  ';
  assert.equal(sessionFilename(session), 'Lab-iPhone_vibration-only_20261211T054149123Z.json');
  session.config = dampingProtocolForPlatform('android');
  session.device = { ...session.device, os: 'android', model: '한글', detected_model: 'SM-S928N' };
  assert.equal(sessionFilename(session), 'SM-S928N_full_20261211T054149123Z.json');
  session.device.detected_model = null;
  assert.equal(sessionFilename(session), 'unknown-model_full_20261211T054149123Z.json');
});
for (const platform of ['ios', 'android']) {
  for (const mode of ['standard', 'waveform_once']) {
    test(`vibration only: ${platform} ${mode} records 10s ON and 10s OFF and replays signed comparisons on all axes`, () => {
      const r = rig({}, syntheticDampingSeed(), vibrationOnlyProtocolForPlatform(platform));
      assert.ok(r.controller.start(r.seed, mode, mode));
      r.tick(3000);
      for (let ms = 0; ms < 20000; ms += 10) {
        if (ms % 100 === 0) r.tick(3000 + ms);
        const sign = ms % 20 === 0 ? 1 : -1;
        const v = ms < 10000 ? [4, 1, 3] : [2, 3, 3];
        r.sample(3000 + ms, 'accelerometer', {
          x: (sign * v[0]) / 1000,
          y: (sign * v[1]) / 1000,
          z: 1 + (sign * v[2]) / 1000,
        });
        r.sample(3000 + ms, 'gyroscope', { x: sign * v[2], y: sign * v[0], z: sign * v[1] });
      }
      r.tick(23000);
      const [s] = r.finished;
      assert.equal(s.schema_version, '9.0');
      assert.equal(s.session.status, 'completed');
      assert.equal(s.session.actual_duration_ms, 20000);
      assert.equal(s.vibration.scheduled_start_ms, 0);
      assert.equal(s.vibration.scheduled_end_ms, 10000);
      assert.equal(s.setup.contact_points, 'none');
      assert.deepEqual(
        s.phases.map((p) => [p.motor_on, p.actual_start_ms, p.actual_end_ms]),
        [
          [true, 0, 10000],
          [false, 10000, 20000],
        ],
      );
      const commands = r.log.filter((x) => typeof x === 'object');
      assert.equal(commands.length, 1);
      assert.deepEqual(
        commands[0].pattern,
        platform === 'android' && mode === 'waveform_once' ? [0, 8000, 0, 2000] : 10000,
      );
      const stats = s.vibration_only_comparison;
      for (const [sensor, diff] of [
        ['accelerometer', [0.002, -0.002, 0]],
        ['gyroscope', [0, 2, -2]],
      ]) {
        assert.equal(s.raw[sensor].length, 2000);
        diff.forEach((v, i) => near(stats[sensor].difference_on_minus_off[i], v));
      }
      const replay = importDamping(JSON.parse(serializeSession(s)));
      assert.deepEqual(replay.vibration_only_comparison, stats);
      assert.equal(r.timers.size + r.listeners.accelerometer.size + r.listeners.gyroscope.size, 0);
    });
  }
}
test('vibration-only comparison keeps raw samples and withholds missing or incomplete comparisons per sensor', () => {
  const r = rig({}, syntheticDampingSeed(), vibrationOnlyProtocolForPlatform('android'));
  r.controller.start(r.seed);
  for (let t = 3000; t <= 15500; t += 10) {
    if (t % 100 === 0) r.tick(t);
    r.sample(t, 'accelerometer');
  }
  r.controller.stop();
  const s = importDamping(r.finished[0]);
  assert.equal(s.session.status, 'aborted');
  assert.ok(s.vibration_only_comparison.accelerometer.on);
  assert.equal(s.vibration_only_comparison.accelerometer.off, null);
  assert.equal(s.vibration_only_comparison.accelerometer.difference_on_minus_off, null);
  assert.equal(s.vibration_only_comparison.gyroscope.on, null);
  assert.equal(s.raw.accelerometer.length, 1251);
});

test('vibration-only medians exclude windows crossing the native switch even when the phase cue is on time', () => {
  const s = createExample(vibrationOnlyProtocolForPlatform('ios'));
  s.vibration.scheduled_start_ms = 40;
  s.vibration.scheduled_end_ms = 10040;
  s.vibration.stop_request_ms = 20000;
  const frames = s.features.map((f) => {
    const v = f.window_end_ms / 1000;
    return { ...f, accel: { ...f.accel, axis_ac_rms_g: [v, v, v] } };
  });
  const stats = summarizeDamping(s, frames).vibration_only_comparison.accelerometer;
  // Whole ON windows end at 2.5..10 s, whole OFF windows at 12.5..20 s.
  assert.deepEqual(stats.on, [6.25, 6.25, 6.25]);
  assert.deepEqual(stats.off, [16.25, 16.25, 16.25]);
  assert.deepEqual(stats.difference_on_minus_off, [-10, -10, -10]);
});
