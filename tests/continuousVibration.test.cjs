const assert = require('node:assert/strict');
const { test } = require('node:test');
const {
  createContinuousVibrationDriver,
} = require('../.test-build/lib/continuousVibrationDriver.js');
const {
  supportsDampingMeasurement,
  legacyDampingProtocolForPlatform: dampingProtocolForPlatform,
  LEGACY_DAMPING_PROTOCOL: DAMPING_PROTOCOL,
} = require('../.test-build/config/dampingProtocol.js');

function devices() {
  const log = [];
  return {
    log,
    android: {
      vibrate: (...args) => log.push(['android.start', ...args]),
      cancel: () => log.push(['android.stop']),
    },
    ios: {
      apiVersion: 5,
      isSupported: () => true,
      prepare: () => log.push(['ios.prepare']),
      schedule: (_id, delay, ms, intensity, sharpness) =>
        log.push(['ios.schedule', delay, ms, intensity, sharpness]),
      addListener: () => ({ remove() {} }),
      stop: () => log.push(['ios.stop']),
    },
  };
}

test('Android accepts live measurement without requiring the iOS native module', () => {
  const d = devices();
  const output = createContinuousVibrationDriver('android', d.android, null);
  output.prepare();
  assert.deepEqual(d.log, []);
  output.start(25000);
  output.stop();
  assert.deepEqual(d.log, [['android.start', 25000, false], ['android.stop']]);
});

test('Android test and late requests use finite one-shot durations, including sub-millisecond remainders', () => {
  const d = devices();
  const output = createContinuousVibrationDriver('android', d.android, d.ios);
  output.prepare();
  for (const duration of [800, 24650, 0.2]) {
    output.start(duration);
    output.stop();
  }
  assert.deepEqual(d.log, [
    ['android.start', 800, false],
    ['android.stop'],
    ['android.start', 24650, false],
    ['android.stop'],
    ['android.start', 1, false],
    ['android.stop'],
  ]);
});

test('iOS exclusively uses Core Haptics for preparation, playback and cancellation', () => {
  const d = devices();
  const output = createContinuousVibrationDriver('ios', d.android, d.ios);
  output.prepare();
  output.start(25000);
  output.stop();
  assert.deepEqual(d.log, [['ios.prepare'], ['ios.schedule', 0, 25000, 1.0, null], ['ios.stop']]);
});

test('Android waveform playback forwards the whole finite pattern once and rejects removed repeat mode', () => {
  const d = devices();
  const output = createContinuousVibrationDriver('android', d.android, null);
  const pattern = [0, 8000, 0, 8000, 0, 8000, 0, 1000];
  output.startWaveform(pattern, false);
  pattern[1] = 1;
  output.stop();
  assert.throws(() => output.startWaveform([0, 8000], true), /Invalid Android waveform/);
  assert.deepEqual(d.log, [
    ['android.start', [0, 8000, 0, 8000, 0, 8000, 0, 1000], false],
    ['android.stop'],
  ]);
});

test('invalid waveform requests and non-Android waveform playback never reach native APIs', () => {
  const d = devices();
  const output = createContinuousVibrationDriver('android', d.android, null);
  for (const pattern of [
    [],
    [0],
    [0, 0],
    [1, 8000],
    [0, -1],
    [0, Infinity],
    [0, NaN],
    [0, 0.2],
    [0, 8001],
    [0, 8000, 0],
    [0, 8000, 0, 8000, 0, 8000, 0, 8000],
  ])
    assert.throws(() => output.startWaveform(pattern, false), /Invalid Android waveform/);
  assert.throws(() => output.startWaveform([0, 8000, 0, 8000], true), /Invalid Android waveform/);
  for (const platform of ['ios', 'web'])
    assert.throws(
      () =>
        createContinuousVibrationDriver(platform, d.android, d.ios).startWaveform([0, 8000], true),
      /Android/,
    );
  assert.deepEqual(d.log, []);
});

test('iOS Expo Go and unsupported hardware give an error without falling back to pulses', () => {
  const d = devices();
  for (const [native, message] of [
    [null, /iOS.*Expo Go/],
    [{ ...d.ios, isSupported: () => false }, /기기는 연속 진동/],
  ]) {
    const output = createContinuousVibrationDriver('ios', d.android, native);
    assert.throws(() => output.prepare(), message);
    assert.throws(() => output.start(25000), message);
  }
  createContinuousVibrationDriver('ios', d.android, null).stop();
  assert.deepEqual(d.log, []);
});

test('both platforms reject invalid durations before issuing native commands', () => {
  for (const platform of ['ios', 'android']) {
    const d = devices();
    const output = createContinuousVibrationDriver(platform, d.android, d.ios);
    for (const ms of [0, -1, NaN, Infinity, 25001]) assert.throws(() => output.start(ms), /25초/);
    assert.deepEqual(d.log, []);
  }
});

test('web cannot start real measurement or vibration', () => {
  const d = devices();
  const output = createContinuousVibrationDriver('web', d.android, d.ios);
  assert.equal(supportsDampingMeasurement('web'), false);
  assert.throws(() => output.prepare(), /휴대폰/);
  assert.throws(() => output.start(800), /휴대폰/);
  output.stop();
  assert.deepEqual(d.log, []);
});

test('live platform selection preserves the shared 3–28s protocol and the original config', () => {
  const before = structuredClone(DAMPING_PROTOCOL);
  for (const platform of ['ios', 'android']) {
    assert.equal(supportsDampingMeasurement(platform), true);
    const config = dampingProtocolForPlatform(platform);
    assert.equal(
      config.vibration_mode,
      platform === 'ios' ? 'ios_core_haptics_continuous' : 'android_continuous',
    );
    assert.equal(config.vibration_start_ms, 3000);
    assert.equal(config.vibration_end_ms, 28000);
    assert.equal(config.ios_pulse_interval_ms, null);
    assert.deepEqual(
      {
        ...config,
        vibration_mode: before.vibration_mode,
        protocol_version: before.protocol_version,
        haptic_sharpness: before.haptic_sharpness,
        haptic_settings_id: before.haptic_settings_id,
      },
      before,
    );
    assert.equal(config.haptic_sharpness, platform === 'ios' ? null : 0.5);
    assert.equal(
      config.haptic_settings_id,
      platform === 'ios' ? 'continuous_i1.0_sharpness_unspecified_v1' : 'continuous_i1.0_s0.5_v1',
    );
  }
  assert.deepEqual(DAMPING_PROTOCOL, before);
});

test('old iOS binary requires reinstall rather than silently using the previous API', () => {
  const d = devices();
  for (const version of [undefined, 2, 3, 4]) {
    const output = createContinuousVibrationDriver('ios', d.android, {
      ...d.ios,
      apiVersion: version,
    });
    assert.throws(() => output.prepare(), /OFF\/ON.*다시 빌드/);
    assert.throws(() => output.start(800), /OFF\/ON.*다시 빌드/);
  }
  assert.deepEqual(d.log, []);
});

test('iOS scheduling passes the fixed settings and removes only its own event listener', () => {
  const d = devices();
  let callback,
    removed = false;
  const native = {
    ...d.ios,
    schedule: (...args) => {
      d.log.push(args);
      return { playback_id: args[0] };
    },
    addListener: (name, cb) => {
      assert.equal(name, 'onHapticEvent');
      callback = cb;
      return {
        remove: () => {
          removed = true;
        },
      };
    },
  };
  const output = createContinuousVibrationDriver('ios', d.android, native);
  const events = [],
    remove = output.subscribe((e) => events.push(e));
  const receipt = output.schedule({
    playback_id: 'session',
    delay_ms: 3000,
    duration_ms: 25000,
    intensity: DAMPING_PROTOCOL.haptic_intensity,
    sharpness: DAMPING_PROTOCOL.haptic_sharpness,
  });
  assert.deepEqual(d.log, [['session', 3000, 25000, 1.0, null]]);
  assert.equal(receipt.playback_id, 'session');
  callback({ type: 'engine_reset' });
  assert.deepEqual(events, [{ type: 'engine_reset' }]);
  remove();
  assert.equal(removed, true);
});

test('iOS waveform once omits sharpness through the v5 scheduler, including the short vibration test', () => {
  const d = devices();
  const native = {
    ...d.ios,
    apiVersion: 5,
    scheduleWaveform: (...args) => {
      d.log.push(['ios.waveform', ...args.slice(1)]);
      return { playback_id: args[0] };
    },
  };
  const output = createContinuousVibrationDriver('ios', d.android, native);
  output.prepare('waveform_once');
  output.start(800, 1.0, null, 'waveform_once');
  output.stop();
  const receipt = output.schedule({
    playback_id: 'comparison',
    delay_ms: 3000,
    duration_ms: 25000,
    intensity: 1.0,
    sharpness: null,
    playback_mode: 'waveform_once',
  });
  output.stop();
  output.start(25000); // Default must still use the original single event.
  assert.equal(receipt.playback_id, 'comparison');
  assert.deepEqual(d.log, [
    ['ios.prepare'],
    ['ios.waveform', 0, 800, 1, null],
    ['ios.stop'],
    ['ios.waveform', 3000, 25000, 1, null],
    ['ios.stop'],
    ['ios.schedule', 0, 25000, 1, null],
  ]);
});

test('an old binary or missing waveform method cannot silently run the standard iOS mode', () => {
  for (const version of [2, 3, 4, 5]) {
    const d = devices();
    const output = createContinuousVibrationDriver('ios', d.android, {
      ...d.ios,
      apiVersion: version,
    });
    assert.throws(() => output.prepare('waveform_once'), /다시 빌드/);
    assert.throws(() => output.start(800, 1, 0.5, 'waveform_once'), /다시 빌드/);
    assert.throws(
      () =>
        output.schedule({
          playback_id: 'comparison',
          delay_ms: 3000,
          duration_ms: 25000,
          intensity: 1,
          sharpness: 0.5,
          playback_mode: 'waveform_once',
        }),
      /다시 빌드/,
    );
    assert.deepEqual(d.log, []);
  }
});

test('invalid explicit sharpness never reaches the native scheduler', () => {
  const d = devices();
  const output = createContinuousVibrationDriver('ios', d.android, d.ios);
  for (const sharpness of [undefined, NaN, Infinity, -0.1, 1.1, '0.5']) {
    assert.throws(
      () =>
        output.schedule({
          playback_id: 'invalid',
          delay_ms: 3000,
          duration_ms: 25000,
          intensity: 1,
          sharpness,
        }),
      /Invalid continuous haptic schedule/,
    );
  }
  assert.deepEqual(d.log, []);
});
