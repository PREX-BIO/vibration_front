import {
  BACKGROUND_ANALYSIS_VERSION,
  DAMPING_PROTOCOL,
  LEGACY_DAMPING_PROTOCOL,
  LEGACY_PAIRED_ANALYSIS_VERSION,
  PAIRED_ANALYSIS_VERSION,
  isPairedAnalysisVersion,
  isPairedProtocol,
  LEGACY_GYRO_Z_ANALYSIS_VERSION,
  GYRO_Z_ANALYSIS_VERSION,
  RAMP_ANALYSIS_VERSION,
  LEGACY_RAMP_ANALYSIS_VERSION,
  isRampAnalysisVersion,
  VIBRATION_ONLY_ANALYSIS_VERSION,
  vibrationOnlyProtocolForPlatform,
  legacyRampProtocolForPlatform,
  legacyGyroProtocolForPlatform,
  usesAxisComponents,
  rampProtocolForPlatform,
  isGyroZProtocol,
  pairedDampingProtocolForPlatform,
  dampingProtocolForPlatform,
  phaseSettle,
  recordingDuration,
} from '../config/dampingProtocol';
import { buildAndroidWaveformRequest } from './androidVibration';
import {
  buildIOSHapticPattern,
  buildPairedIOSHapticPattern,
  matchesIOSHapticPattern,
} from './iosVibration';
import type { DampingConfig, DampingSession, SensorSample } from '../types/damping';
import { createDampingSession, type DampingSeed } from './dampingController';
import { isFiniteNumber, phaseAtActual, reanalyzeDamping } from './dampingSignal';
import { validSetupExtension } from './measurementSetup';
import { replaySession } from './replaySession';

export function syntheticDampingSeed(): DampingSeed {
  return {
    id: `synthetic-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    data_origin: 'synthetic_test',
    device: {
      model: null,
      os: 'synthetic',
      os_version: null,
      expo_version: null,
      app_version: null,
      runtime: null,
      sensors: {
        accelerometer: { available: true, permission: 'synthetic' },
        gyroscope: { available: true, permission: 'synthetic' },
      },
    },
    setup: {
      hand: 'right',
      pinch_type: 'thumb_index',
      table_material: 'wood',
      case_on: false,
      orientation: 'screen_up_top_away',
      contact_points: 'right_thumb_left_index_midpoints',
      note: '계산·화면 검증용 합성 신호',
    },
  };
}

export function createDampingExample(config: DampingConfig = DAMPING_PROTOCOL): DampingSession {
  if (isPairedProtocol(config)) return createPairedExample(config);
  const s = createDampingSession(syntheticDampingSeed(), new Date().toISOString(), config);
  const duration = recordingDuration(config);
  s.session.status = 'completed';
  s.session.actual_duration_ms = duration;
  s.session.ended_at_utc = new Date(Date.parse(s.session.started_at_utc) + duration).toISOString();
  for (const p of s.phases) {
    p.actual_start_ms = p.planned_start_ms;
    p.actual_end_ms = p.planned_end_ms;
    p.summary_start_ms = p.actual_start_ms + phaseSettle(s.config, p);
    p.summary_end_ms = p.actual_end_ms;
    p.completed = true;
    s.events.push({
      type: 'phase_transition',
      actual_ms: p.actual_start_ms,
      planned_ms: p.planned_start_ms,
      phase_id: p.phase_id,
      sensor: null,
      detail: 'synthetic; no cue or motor executed',
    });
  }
  if (config.vibration_enabled !== false)
    s.vibration = {
      ...s.vibration,
      pattern: null,
      duration_ms: s.config.vibration_end_ms - s.config.vibration_start_ms,
      start_request_ms: 0,
      schedule_request_ms: 0,
      scheduled_start_ms: s.config.vibration_start_ms,
      scheduled_end_ms: s.config.vibration_end_ms,
      stop_request_ms: s.config.vibration_end_ms,
      start_succeeded: true,
      stop_succeeded: true,
    };
  s.events.push(
    {
      type: 'record_start',
      planned_ms: 0,
      actual_ms: 0,
      phase_id: s.phases[0].phase_id,
      sensor: null,
      detail: 'synthetic; no acquisition executed',
    },
    {
      type: 'vibration_start_request',
      planned_ms: s.config.vibration_start_ms,
      actual_ms: s.config.vibration_start_ms,
      phase_id: phaseAtActual(s.phases, s.config.vibration_start_ms)!.phase_id,
      sensor: null,
      detail: 'synthetic; no motor command executed',
    },
    {
      type: 'vibration_cancel_request',
      planned_ms: s.config.vibration_end_ms,
      actual_ms: s.config.vibration_end_ms,
      phase_id: phaseAtActual(s.phases, s.config.vibration_end_ms - 1e-6)!.phase_id,
      sensor: null,
      detail: 'synthetic; no motor command executed',
    },
    {
      type: 'record_stop',
      planned_ms: duration,
      actual_ms: duration,
      phase_id: s.phases[s.phases.length - 1].phase_id,
      sensor: null,
      detail: 'synthetic complete',
    },
  );
  if (config.vibration_enabled === false)
    s.events = s.events.filter((e) => !e.type.startsWith('vibration_'));
  s.events.sort((a, b) => a.actual_ms - b.actual_ms);
  for (let t = 0; t < duration; t += 10) {
    const p = phaseAtActual(s.phases, t)!;
    // Calculation fixture with deliberately non-monotonic responses; no physical motor is simulated.
    const amplitude =
      p.target_level === 'off'
        ? 0.0002
        : p.target_level === 'low'
          ? 0.0012
          : p.target_level === 'medium'
            ? 0.0026
            : p.target_level === 'higher'
              ? 0.0008
              : 0.002;
    s.raw.accelerometer.push({
      sample_id: t / 10,
      sensor_timestamp_s: 5000 + t / 1000,
      t_receive_ms: t,
      x: Math.SQRT2 * amplitude * Math.sin((2 * Math.PI * 10 * t) / 1000),
      y:
        usesAxisComponents(config) && p.motor_on && config.vibration_enabled !== false
          ? 0.008 * (t / duration) * Math.sin((2 * Math.PI * 26 * t) / 1000)
          : 0,
      z: usesAxisComponents(config) ? 1 + 0.004 * Math.cos((2 * Math.PI * 8 * t) / 1000) : 1,
      phase_id: p.phase_id,
      valid: true,
      reasons: [],
    });
    if (t % 20 === 0)
      s.raw.gyroscope.push({
        sample_id: t / 20,
        sensor_timestamp_s: 9000 + t / 1000,
        t_receive_ms: t + 2,
        x: usesAxisComponents(config) ? 0.03 * Math.cos((2 * Math.PI * 5 * t) / 1000) : 0,
        y:
          usesAxisComponents(config) && p.motor_on && config.vibration_enabled !== false
            ? 0.02 * Math.cos((2 * Math.PI * 12.5 * t) / 1000)
            : 0,
        z: isGyroZProtocol(config)
          ? (
              {
                contact_quiet: 0.002,
                contact_ref: 0.04,
                untouched: 0.04,
                low: 0.03,
                medium: 0.02,
                high: 0.01,
              } as Record<string, number>
            )[p.phase_id] * Math.cos((2 * Math.PI * 10 * t) / 1000)
          : p.target_level === 'medium'
            ? 0.1
            : 0.015,
        phase_id: p.phase_id,
        valid: true,
        reasons: [],
      });
  }
  return reanalyzeDamping(s);
}

const record = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v);
const nullable = (v: unknown) => v === null || isFiniteNumber(v);

function createPairedExample(config: DampingConfig): DampingSession {
  const s = createDampingSession(syntheticDampingSeed(), new Date().toISOString(), config);
  s.session.status = 'completed';
  s.session.actual_duration_ms = 31000;
  s.session.ended_at_utc = new Date(Date.parse(s.session.started_at_utc) + 31000).toISOString();
  for (const p of s.phases) {
    p.actual_start_ms = p.planned_start_ms;
    p.actual_end_ms = p.planned_end_ms;
    p.summary_start_ms = p.planned_end_ms - 2000;
    p.summary_end_ms = p.planned_end_ms;
    p.completed = true;
    s.events.push({
      type: 'phase_transition',
      actual_ms: p.planned_start_ms,
      planned_ms: p.planned_start_ms,
      phase_id: p.phase_id,
      sensor: null,
      detail: 'synthetic; no cue or motor executed',
    });
  }
  if (config.vibration_enabled !== false) {
    Object.assign(s.vibration, {
      duration_ms: 16000,
      start_request_ms: s.vibration.api === 'CoreHaptics' ? 0 : 3000,
      scheduled_start_ms: 3000,
      scheduled_end_ms: 28000,
      stop_request_ms: 28000,
      start_succeeded: true,
      stop_succeeded: true,
    });
    if (s.vibration.api === 'ReactNative.Vibration')
      s.vibration.requests = config.vibration_windows!.map((w, index) => ({
        index,
        planned_start_ms: w.start_ms,
        planned_end_ms: w.end_ms,
        start_request_ms: w.start_ms,
        end_ms: w.end_ms,
        duration_ms: 4000,
        pattern: 4000,
        start_succeeded: true,
        stop_request_ms: w.end_ms,
        stop_succeeded: true,
      }));
  }
  for (let t = 0; t < 31000; t += 10) {
    const p = phaseAtActual(s.phases, t)!,
      index = Math.min(3, Math.floor(t / 7000)),
      on = p.motor_on && config.vibration_enabled !== false;
    for (const sensor of ['accelerometer', 'gyroscope'] as const) {
      const scale = sensor === 'accelerometer' ? 1 : 10;
      const component = on ? [0.002, 0.0018, 0.0016, 0.0014][index] : 0.0002;
      s.raw[sensor].push({
        sample_id: t / 10,
        sensor_timestamp_s: (sensor === 'accelerometer' ? 5000 : 9000) + t / 1000,
        t_receive_ms: t,
        x:
          Math.SQRT2 *
          scale *
          component *
          Math.sin((2 * Math.PI * (sensor === 'accelerometer' ? 35 : 29) * t) / 1000),
        y: Math.SQRT2 * scale * (0.0002 + index * 0.0001) * Math.sin((2 * Math.PI * 2 * t) / 1000),
        z: sensor === 'accelerometer' ? 1 : 0.01,
        phase_id: p.phase_id,
        valid: true,
        reasons: [],
      });
    }
  }
  return reanalyzeDamping(s);
}

function validatePaired(s: DampingSession, fail: () => void) {
  const c = s.config,
    v = s.vibration,
    android = c.vibration_mode === 'android_continuous',
    enabled = c.vibration_enabled !== false;
  const expected = pairedDampingProtocolForPlatform(android ? 'android' : 'ios');
  if (c.analysis_version === LEGACY_PAIRED_ANALYSIS_VERSION) {
    expected.analysis_version = LEGACY_PAIRED_ANALYSIS_VERSION;
    expected.periodic_analysis = {
      ...expected.periodic_analysis!,
      comparison_policy: 'report_signed_change',
    };
  }
  for (const key of [
    'protocol_version',
    'analysis_version',
    'recording_duration_ms',
    'vibration_start_ms',
    'vibration_end_ms',
    'vibration_duration_ms',
    'vibration_mode',
    'off_phase_settle_ms',
    'command_late_ms',
    'reference_phase_id',
    'off_pre_phase_id',
    'off_post_phase_id',
    'haptic_intensity',
    'haptic_sharpness',
    'haptic_settings_id',
  ] as const)
    if (c[key] !== expected[key]) return fail();
  if (
    !Array.isArray(c.vibration_windows) ||
    c.vibration_windows.length !== expected.vibration_windows!.length ||
    c.vibration_windows.some(
      (w, i) =>
        !record(w) ||
        w.start_ms !== expected.vibration_windows![i].start_ms ||
        w.end_ms !== expected.vibration_windows![i].end_ms,
    ) ||
    !record(c.periodic_analysis) ||
    Object.entries(expected.periodic_analysis!).some(
      ([key, value]) => (c.periodic_analysis as unknown as Record<string, unknown>)[key] !== value,
    ) ||
    c.phases.length !== 9 ||
    s.phases.length !== 9
  )
    return fail();
  for (const [i, p] of expected.phases.entries())
    for (const actual of [c.phases[i], s.phases[i]]) {
      if (!record(actual)) return fail();
      for (const key of [
        'phase_id',
        'planned_start_ms',
        'planned_end_ms',
        'target_level',
        'motor_on',
        'pair_id',
      ] as const)
        if (actual[key] !== p[key]) return fail();
    }
  if (
    v.api !== (enabled ? (android ? 'ReactNative.Vibration' : 'CoreHaptics') : 'none') ||
    v.duration_s !== (enabled ? 16 : 0) ||
    !nullable(v.duration_ms) ||
    v.repeat !== false ||
    v.pattern !== null ||
    v.android_renewal !== undefined ||
    !Array.isArray(v.requests) ||
    v.requests.length > 4 ||
    !Array.isArray(v.native_events) ||
    ![
      v.scheduled_start_ms,
      v.scheduled_end_ms,
      v.schedule_request_ms,
      v.response_received_ms,
      v.completion_received_ms,
      v.stop_response_received_ms,
    ].every(nullable)
  )
    return fail();
  if (
    enabled &&
    !android &&
    (!matchesIOSHapticPattern(v.ios_pattern, buildPairedIOSHapticPattern()) ||
      v.intensity !== 1 ||
      v.sharpness !== null ||
      v.settings_id !== expected.haptic_settings_id)
  )
    return fail();
  if ((!enabled || android) && v.ios_pattern !== undefined) return fail();
  if ((!enabled || !android) && v.requests.length) return fail();
  for (const [index, r] of v.requests.entries()) {
    const w = c.vibration_windows![index];
    if (
      !record(r) ||
      r.index !== index ||
      r.planned_start_ms !== w.start_ms ||
      r.planned_end_ms !== w.end_ms ||
      !isFiniteNumber(r.start_request_ms) ||
      r.start_request_ms < w.start_ms ||
      r.start_request_ms >= w.end_ms ||
      r.end_ms !== w.end_ms ||
      r.duration_ms !== Math.ceil(w.end_ms - r.start_request_ms) ||
      typeof r.start_succeeded !== 'boolean' ||
      !nullable(r.stop_request_ms) ||
      (r.stop_request_ms !== null &&
        (r.stop_request_ms < r.start_request_ms ||
          r.stop_request_ms > s.session.actual_duration_ms)) ||
      ![true, false, null].includes(r.stop_succeeded)
    )
      return fail();
    const expectedPattern = v.android_waveform ? [0, r.duration_ms] : r.duration_ms;
    if (JSON.stringify(r.pattern) !== JSON.stringify(expectedPattern)) return fail();
  }
  if (
    v.android_waveform !== undefined &&
    (!android ||
      !enabled ||
      v.android_waveform.mode !== 'once' ||
      v.android_waveform.segment_ms !== 8000 ||
      v.android_waveform.pause_ms !== 0)
  )
    return fail();
  for (const e of v.native_events)
    if (
      !record(e) ||
      !['completed', 'stopped', 'engine_stopped', 'engine_reset', 'playback_error'].includes(
        e.type,
      ) ||
      !isFiniteNumber(e.native_event_ms) ||
      !isFiniteNumber(e.received_ms) ||
      typeof e.playback_id !== 'string'
    )
      return fail();
  if (v.native_receipt !== null) {
    const r = v.native_receipt;
    if (
      !record(r) ||
      !matchesIOSHapticPattern(r.ios_pattern, buildPairedIOSHapticPattern()) ||
      typeof r.playback_id !== 'string' ||
      ![
        r.native_request_ms,
        r.native_response_ms,
        r.native_scheduled_start_ms,
        r.native_scheduled_end_ms,
      ].every(isFiniteNumber) ||
      Math.abs(r.native_scheduled_end_ms - r.native_scheduled_start_ms - 25000) > 1
    )
      return fail();
  }
}

function validateDamping(input: unknown): asserts input is DampingSession {
  const fail = () => {
    throw new Error('측정 JSON의 설정·원본·시각 형식이 올바르지 않습니다.');
  };
  if (
    !record(input) ||
    !['3.0', '4.0', '5.0', '6.0', '7.0', '8.0', '9.0'].includes(String(input.schema_version)) ||
    !record(input.session) ||
    !record(input.config) ||
    !record(input.raw) ||
    !record(input.device) ||
    !record(input.setup) ||
    !record(input.vibration) ||
    !Array.isArray(input.phases)
  )
    return fail();
  if (
    input.schema_version === '9.0' &&
    (input.setup.hand !== 'none' ||
      input.setup.pinch_type !== 'none' ||
      input.setup.contact_points !== 'none')
  )
    return fail();
  if (!validSetupExtension(input.setup)) return fail();
  const s = input.session,
    c = input.config;
  if (
    typeof s.id !== 'string' ||
    (s.participant_name !== undefined &&
      s.participant_name !== null &&
      typeof s.participant_name !== 'string') ||
    typeof s.started_at_utc !== 'string' ||
    !Number.isFinite(Date.parse(s.started_at_utc)) ||
    !['completed', 'aborted'].includes(String(s.status)) ||
    !isFiniteNumber(s.actual_duration_ms) ||
    s.actual_duration_ms < 0 ||
    s.actual_duration_ms > 600000 ||
    !isFiniteNumber(s.planned_duration_ms) ||
    s.planned_duration_ms <= 0 ||
    s.planned_duration_ms > 600000 ||
    (c.recording_duration_ms ?? c.duration_ms) !== s.planned_duration_ms ||
    !['live', 'replay', 'synthetic_test'].includes(String(input.data_origin)) ||
    input.metric_scope !==
      (input.schema_version === '9.0'
        ? 'vibration_on_off_axis_comparison'
        : ['7.0', '8.0'].includes(String(input.schema_version))
          ? 'gyro_z_relative_damping'
          : input.schema_version === '6.0'
            ? 'axis_acceleration_components'
            : input.schema_version === '5.0'
              ? 'paired_periodic_component_comparison'
              : 'observed_acceleration_variation') ||
    input.motor_isolation !== 'not_established' ||
    ![
      'accel_ac_rms_2s_fixed_baseline_v1',
      'accel_ac_rms_2s_continuous_31s_v1',
      BACKGROUND_ANALYSIS_VERSION,
      LEGACY_PAIRED_ANALYSIS_VERSION,
      PAIRED_ANALYSIS_VERSION,
      LEGACY_GYRO_Z_ANALYSIS_VERSION,
      GYRO_Z_ANALYSIS_VERSION,
      RAMP_ANALYSIS_VERSION,
      LEGACY_RAMP_ANALYSIS_VERSION,
      VIBRATION_ONLY_ANALYSIS_VERSION,
    ].includes(String(input.analysis_version)) ||
    c.analysis_version !== input.analysis_version ||
    c.protocol_version !== input.protocol_version ||
    c.window_ms !== 2000 ||
    c.hop_ms !==
      (['6.0', '7.0', '8.0', '9.0'].includes(String(input.schema_version)) ? 500 : 100) ||
    c.phase_settle_ms !==
      (['7.0', '8.0'].includes(String(input.schema_version))
        ? DAMPING_PROTOCOL.phase_settle_ms
        : ['6.0', '9.0'].includes(String(input.schema_version))
          ? 0
          : 2000) ||
    !Array.isArray(c.phases) ||
    !input.phases.length ||
    input.phases.length > 30
  )
    return fail();
  if (
    (input.schema_version === '9.0') !== (c.analysis_version === VIBRATION_ONLY_ANALYSIS_VERSION) ||
    (input.schema_version === '7.0') !== (c.analysis_version === LEGACY_GYRO_Z_ANALYSIS_VERSION) ||
    (input.schema_version === '8.0') !== (c.analysis_version === GYRO_Z_ANALYSIS_VERSION)
  )
    return fail();
  if ((input.schema_version === '6.0') !== isRampAnalysisVersion(c.analysis_version)) return fail();
  if ((input.schema_version === '5.0') !== isPairedAnalysisVersion(c.analysis_version))
    return fail();
  if (
    c.analysis_version === BACKGROUND_ANALYSIS_VERSION &&
    (input.schema_version !== '4.0' ||
      !isFiniteNumber(c.background_cv_limit) ||
      c.background_cv_limit <= 0 ||
      !isFiniteNumber(c.background_drift_ratio_limit) ||
      c.background_drift_ratio_limit <= 1 ||
      c.off_pre_phase_id !== 'off_pre' ||
      c.off_post_phase_id !== 'off_post' ||
      c.reference_phase_id !== 'light_ref')
  )
    return fail();
  for (const k of [
    'min_samples_per_window',
    'min_receive_span_ms',
    'max_sensor_gap_ms',
    'max_receive_gap_ms',
    'min_observed_sensor_hz',
    'numeric_epsilon_g',
    'weak_response_ratio_note',
    'baseline_cv_note',
  ])
    if (!isFiniteNumber(c[k]) || c[k] < 0) return fail();
  if (
    !isFiniteNumber(c.min_summary_valid_fraction) ||
    c.min_summary_valid_fraction <= 0 ||
    c.min_summary_valid_fraction > 1
  )
    return fail();
  if (
    !input.phases.every(
      (p) =>
        record(p) &&
        typeof p.phase_id === 'string' &&
        typeof p.cue === 'string' &&
        isFiniteNumber(p.planned_start_ms) &&
        isFiniteNumber(p.planned_end_ms) &&
        nullable(p.actual_start_ms) &&
        nullable(p.actual_end_ms) &&
        (p.actual_start_ms === null || (p.actual_start_ms as number) >= 0) &&
        (p.actual_end_ms === null ||
          (p.actual_end_ms as number) <= (s.actual_duration_ms as number)) &&
        (p.actual_start_ms === null
          ? p.actual_end_ms === null
          : p.actual_end_ms !== null &&
            (p.actual_end_ms as number) >= (p.actual_start_ms as number)) &&
        typeof p.completed === 'boolean',
    )
  )
    return fail();
  const active = input.phases.filter((p) => p.actual_start_ms !== null);
  if (active.some((p, i) => i > 0 && p.actual_start_ms < active[i - 1].actual_end_ms))
    return fail();
  if (
    !record(input.raw.units) ||
    input.raw.units.accelerometer !== 'g' ||
    input.raw.units.gyroscope !== 'rad/s'
  )
    return fail();
  if (
    (!['6.0', '9.0'].includes(String(input.schema_version)) &&
      !input.phases.some(
        (p) => (p as Record<string, unknown>).phase_id === c.reference_phase_id,
      )) ||
    !record(input.observations) ||
    !record(input.device.sensors) ||
    !Array.isArray(input.events)
  )
    return fail();
  for (const sensor of ['accelerometer', 'gyroscope']) {
    const raw = input.raw[sensor];
    if (
      !record(input.device.sensors[sensor]) ||
      !Array.isArray(raw) ||
      raw.length > 100000 ||
      !raw.every(
        (v) =>
          record(v) &&
          isFiniteNumber(v.sample_id) &&
          isFiniteNumber(v.t_receive_ms) &&
          v.t_receive_ms >= 0 &&
          v.t_receive_ms <= (s.actual_duration_ms as number) &&
          [v.x, v.y, v.z, v.sensor_timestamp_s].every(nullable) &&
          typeof v.phase_id === 'string' &&
          typeof v.valid === 'boolean' &&
          Array.isArray(v.reasons) &&
          v.reasons.every((r) => typeof r === 'string'),
      )
    )
      return fail();
  }
  if (
    !input.events.every(
      (e) => record(e) && typeof e.type === 'string' && isFiniteNumber(e.actual_ms),
    )
  )
    return fail();
  if (![input.vibration.start_request_ms, input.vibration.stop_request_ms].every(nullable))
    return fail();
  if (c.vibration_enabled !== undefined && typeof c.vibration_enabled !== 'boolean') return fail();
  const motorDisabled = c.vibration_enabled === false;
  if (motorDisabled) {
    const v = input.vibration;
    if (
      !['4.0', '5.0', '6.0'].includes(String(input.schema_version)) ||
      (c.analysis_version !== 'accel_ac_rms_2s_continuous_31s_v1' &&
        !isPairedAnalysisVersion(c.analysis_version) &&
        !isRampAnalysisVersion(c.analysis_version)) ||
      v.api !== 'none' ||
      v.duration_ms !== 0 ||
      v.duration_s !== 0 ||
      v.repeat !== false ||
      v.ios_pattern !== undefined ||
      v.android_waveform !== undefined ||
      v.android_renewal !== undefined ||
      v.event_type !== undefined ||
      !Array.isArray(v.native_events) ||
      v.native_events.length !== 0 ||
      ![
        v.start_request_ms,
        v.stop_request_ms,
        v.schedule_request_ms,
        v.response_received_ms,
        v.scheduled_start_ms,
        v.scheduled_end_ms,
        v.completion_received_ms,
        v.stop_response_received_ms,
        v.native_receipt,
        v.start_succeeded,
        v.stop_succeeded,
        v.pattern,
        v.interval_ms,
        v.intensity,
        v.sharpness,
        v.settings_id,
      ].every((value) => value === null)
    )
      return fail();
  } else if (input.vibration.api === 'none') return fail();
  if (['6.0', '7.0', '8.0', '9.0'].includes(String(input.schema_version))) {
    const android = c.vibration_mode === 'android_continuous';
    const platform = android ? 'android' : 'ios';
    const expected =
      c.analysis_version === VIBRATION_ONLY_ANALYSIS_VERSION
        ? vibrationOnlyProtocolForPlatform(platform)
        : c.analysis_version === LEGACY_RAMP_ANALYSIS_VERSION
          ? legacyRampProtocolForPlatform(platform)
          : c.analysis_version === RAMP_ANALYSIS_VERSION
            ? rampProtocolForPlatform(platform)
            : c.analysis_version === LEGACY_GYRO_Z_ANALYSIS_VERSION
              ? legacyGyroProtocolForPlatform(platform)
              : dampingProtocolForPlatform(platform);
    for (const [key, value] of Object.entries(expected)) {
      if (key === 'phases' || key === 'component_analysis' || key === 'vibration_enabled') continue;
      if (c[key] !== value) return fail();
    }
    if (expected.component_analysis) {
      if (
        !record(c.component_analysis) ||
        Object.entries(expected.component_analysis).some(
          ([key, value]) => (c.component_analysis as Record<string, unknown>)[key] !== value,
        )
      )
        return fail();
    } else if (c.component_analysis !== undefined) return fail();
    for (const phases of [input.phases, c.phases]) {
      if (phases.length !== expected.phases.length) return fail();
      for (const [i, p] of expected.phases.entries()) {
        const actual = phases[i];
        if (
          !record(actual) ||
          actual.phase_id !== p.phase_id ||
          actual.planned_start_ms !== p.planned_start_ms ||
          actual.planned_end_ms !== p.planned_end_ms ||
          actual.target_level !== p.target_level ||
          actual.motor_on !== p.motor_on
        )
          return fail();
      }
    }
    const v = input.vibration;
    if (
      v.api !== (motorDisabled ? 'none' : android ? 'ReactNative.Vibration' : 'CoreHaptics') ||
      ![v.scheduled_start_ms, v.scheduled_end_ms, v.duration_ms].every(nullable) ||
      v.duration_s !== (motorDisabled ? 0 : expected.vibration_duration_ms! / 1000) ||
      v.repeat !== false ||
      !Array.isArray(v.native_events)
    )
      return fail();
    if (
      !motorDisabled &&
      !android &&
      (!record(v.ios_pattern) ||
        !['standard', 'waveform_once'].includes(String(v.ios_pattern.mode)) ||
        !matchesIOSHapticPattern(
          v.ios_pattern,
          buildIOSHapticPattern(
            v.ios_pattern.mode === 'waveform_once' ? 'waveform_once' : 'standard',
            expected.vibration_duration_ms!,
          ),
        ))
    )
      return fail();
    return;
  }
  if (input.schema_version === '5.0')
    return validatePaired(input as unknown as DampingSession, fail);
  const renewal = input.vibration.android_renewal;
  const iosPattern = input.vibration.ios_pattern;
  if (iosPattern !== undefined) {
    if (
      input.schema_version !== '4.0' ||
      c.vibration_mode !== 'ios_core_haptics_continuous' ||
      input.vibration.api !== 'CoreHaptics' ||
      !record(iosPattern) ||
      (iosPattern.mode !== 'standard' && iosPattern.mode !== 'waveform_once') ||
      c.vibration_duration_ms !== 25000 ||
      input.vibration.repeat !== false ||
      input.vibration.pattern !== null ||
      !matchesIOSHapticPattern(iosPattern, buildIOSHapticPattern(iosPattern.mode, 25000))
    )
      return fail();
    const receipt = input.vibration.native_receipt;
    if (
      (record(receipt) && receipt.ios_pattern !== undefined) ||
      (iosPattern.mode === 'waveform_once' && input.vibration.start_succeeded === true)
    ) {
      if (
        !record(receipt) ||
        !matchesIOSHapticPattern(receipt.ios_pattern, buildIOSHapticPattern(iosPattern.mode, 25000))
      )
        return fail();
    }
  } else if (
    record(input.vibration.native_receipt) &&
    input.vibration.native_receipt.ios_pattern !== undefined
  ) {
    return fail();
  }
  if (
    renewal !== undefined &&
    (!record(renewal) ||
      c.vibration_mode !== 'android_continuous' ||
      renewal.request_ms !== 9000 ||
      renewal.interval_ms !== 8000 ||
      !['galaxy_s10e', 'galaxy_buddy3', 'manual'].includes(String(renewal.reason)))
  )
    return fail();
  const waveform = input.vibration.android_waveform;
  if (waveform !== undefined) {
    if (
      !record(waveform) ||
      c.vibration_mode !== 'android_continuous' ||
      (waveform.mode !== 'once' && waveform.mode !== 'repeat') ||
      waveform.segment_ms !== 8000 ||
      waveform.pause_ms !== 0 ||
      renewal !== undefined ||
      typeof input.vibration.repeat !== 'boolean'
    )
      return fail();
    if (input.vibration.pattern === null) {
      // An interrupted pre-vibration phase has settings but no playback request.
      if (input.vibration.start_succeeded || input.vibration.repeat) return fail();
    } else {
      if (!isFiniteNumber(input.vibration.start_request_ms)) return fail();
      const expected = buildAndroidWaveformRequest(
        waveform.mode,
        (c.vibration_end_ms as number) - input.vibration.start_request_ms,
      );
      if (
        !expected ||
        input.vibration.repeat !== expected.repeat ||
        JSON.stringify(input.vibration.pattern) !== JSON.stringify(expected.pattern)
      )
        return fail();
    }
  } else if (input.vibration.repeat === true) {
    return fail();
  }
  if (input.schema_version === '4.0') {
    const android = c.protocol_version === 'expo_desk_pinch_continuous_31s_android_v1';
    // Historical records keep explicitly specified sharpness and intensity.
    const recordedSettings =
      c.haptic_settings_id === 'continuous_i0.5_s0.5_v1'
        ? { intensity: 0.5, sharpness: 0.5 }
        : c.haptic_settings_id === 'continuous_i1.0_s0.5_v1'
          ? { intensity: 1, sharpness: 0.5 }
          : c.haptic_settings_id === 'continuous_i1.0_sharpness_unspecified_v1'
            ? { intensity: 1, sharpness: null }
            : null;
    if (
      (!android && c.protocol_version !== LEGACY_DAMPING_PROTOCOL.protocol_version) ||
      !['accel_ac_rms_2s_continuous_31s_v1', BACKGROUND_ANALYSIS_VERSION].includes(
        String(c.analysis_version),
      ) ||
      c.recording_duration_ms !== recordingDuration(LEGACY_DAMPING_PROTOCOL) ||
      c.vibration_start_ms !== 3000 ||
      c.vibration_end_ms !== 28000 ||
      c.vibration_duration_ms !== 25000 ||
      c.off_phase_settle_ms !== 500 ||
      c.command_late_ms !== 250 ||
      c.vibration_mode !== (android ? 'android_continuous' : 'ios_core_haptics_continuous') ||
      recordedSettings == null ||
      c.haptic_intensity !== recordedSettings.intensity ||
      c.haptic_sharpness !== recordedSettings.sharpness ||
      (!motorDisabled &&
        !android &&
        (input.vibration.intensity !== recordedSettings.intensity ||
          input.vibration.sharpness !== recordedSettings.sharpness ||
          input.vibration.settings_id !== c.haptic_settings_id)) ||
      c.phases.length !== LEGACY_DAMPING_PROTOCOL.phases.length ||
      input.phases.length !== c.phases.length ||
      input.vibration.duration_s !== (motorDisabled ? 0 : 25) ||
      ![
        input.vibration.scheduled_start_ms,
        input.vibration.scheduled_end_ms,
        input.vibration.schedule_request_ms,
        input.vibration.response_received_ms,
        input.vibration.completion_received_ms,
        input.vibration.stop_response_received_ms,
      ].every(nullable) ||
      !Array.isArray(input.vibration.native_events)
    )
      return fail();
    for (const [i, p] of LEGACY_DAMPING_PROTOCOL.phases.entries()) {
      for (const stored of [c.phases[i], input.phases[i]]) {
        if (
          !record(stored) ||
          stored.phase_id !== p.phase_id ||
          stored.planned_start_ms !== p.planned_start_ms ||
          stored.planned_end_ms !== p.planned_end_ms
        )
          return fail();
      }
    }
    for (const event of input.vibration.native_events) {
      if (
        !record(event) ||
        typeof event.playback_id !== 'string' ||
        !['completed', 'stopped', 'engine_stopped', 'engine_reset', 'playback_error'].includes(
          String(event.type),
        ) ||
        !isFiniteNumber(event.native_event_ms) ||
        !isFiniteNumber(event.received_ms)
      )
        return fail();
    }
    const receipt = input.vibration.native_receipt;
    if (
      receipt !== null &&
      (!record(receipt) ||
        typeof receipt.playback_id !== 'string' ||
        ![
          'native_request_ms',
          'native_response_ms',
          'native_scheduled_start_ms',
          'native_scheduled_end_ms',
        ].every((key) => isFiniteNumber(receipt[key])))
    )
      return fail();
  }
}

/** Historical records keep their original timeline and analysis version. */
function legacyDamping(input: unknown): DampingSession {
  const old = replaySession(input);
  const original = input as {
    session_id: string;
    schema_version: string;
    analysis_version: string;
  };
  const config = {
    ...LEGACY_DAMPING_PROTOCOL,
    recording_duration_ms: undefined,
    duration_ms: old.config.duration_ms,
    analysis_version: 'accel_ac_rms_2s_fixed_baseline_v1',
    off_phase_settle_ms: undefined,
    command_late_ms: undefined,
    protocol_version: old.protocol_version,
    reference_phase_id: 'baseline',
    off_pre_phase_id: 'off_start',
    off_post_phase_id: 'off_end',
    vibration_start_ms: old.config.vibration_start_ms,
    vibration_end_ms: old.config.vibration_end_ms,
    vibration_duration_ms: old.config.vibration_end_ms - old.config.vibration_start_ms,
    haptic_intensity: undefined,
    haptic_sharpness: undefined,
    haptic_settings_id: undefined,
    vibration_mode: old.config.vibration_mode,
    ios_pulse_interval_ms: old.config.ios_pulse_interval_ms,
    ios_pulse_tail_guard_ms: old.config.ios_pulse_tail_guard_ms,
    phases: old.config.phases.map((p) => ({
      phase_id: p.id,
      target_level: p.id.startsWith('pinch_')
        ? ('pinch' as const)
        : !p.vibration
          ? ('off' as const)
          : p.id === 'motor_settle'
            ? ('settle' as const)
            : ('contact' as const),
      effort_cue: '이전 기록의 안내',
      cue: p.cue,
      planned_start_ms: p.start_ms,
      planned_end_ms: p.end_ms,
      actual_start_ms: null,
      actual_end_ms: null,
      summary_start_ms: null,
      summary_end_ms: null,
      completed: false,
    })),
  };
  const seed = syntheticDampingSeed();
  seed.data_origin = 'replay';
  seed.id = old.session_id;
  seed.device = {
    model: old.device_model_note || null,
    os: old.platform,
    os_version: null,
    expo_version: old.expo_sdk_version,
    app_version: old.app_version,
    runtime: old.runtime,
    sensors: {
      accelerometer: { available: true, permission: null },
      gyroscope: { available: false, permission: null },
    },
  };
  seed.setup = { ...seed.setup, ...old.environment };
  const s = createDampingSession(seed, old.started_at_utc, config);
  s.source_session_id = original.session_id;
  s.source_data_origin =
    old.platform === 'synthetic'
      ? 'synthetic_test'
      : (input as { data_origin: 'live' | 'replay' }).data_origin;
  s.source_schema_version = original.schema_version;
  s.source_analysis_version = original.analysis_version;
  s.session = {
    ...s.session,
    actual_duration_ms: old.duration_ms,
    ended_at_utc: old.ended_at_utc,
    status: old.status === 'completed' ? 'completed' : 'aborted',
    abort_reason: old.status === 'completed' ? null : old.status,
  };
  s.events = old.events.map((e) => ({ ...e, sensor: null }));
  for (const p of s.phases) {
    const event = old.events.find(
      (e) =>
        e.type === 'phase_cue' && e.phase_id === p.phase_id && !e.detail?.startsWith('skipped:'),
    );
    p.actual_start_ms = event?.actual_ms ?? (p.planned_start_ms === 0 ? 0 : null);
  }
  const active = s.phases.filter(
    (p) => p.actual_start_ms !== null && p.actual_start_ms <= old.duration_ms,
  );
  active.forEach((p, i) => {
    p.actual_end_ms = active[i + 1]?.actual_start_ms ?? old.duration_ms;
    p.summary_start_ms = p.actual_start_ms! + config.phase_settle_ms;
    p.summary_end_ms = p.actual_end_ms;
    p.completed = i < active.length - 1 || old.status === 'completed';
  });
  s.raw.accelerometer = old.raw_samples.map((r): SensorSample => ({
    sample_id: r.index,
    sensor_timestamp_s: r.sensor_timestamp_s,
    t_receive_ms: r.received_relative_ms,
    x: r.x_g,
    y: r.y_g,
    z: r.z_g,
    phase_id: phaseAtActual(s.phases, r.received_relative_ms)?.phase_id ?? r.phase_id,
    valid: [r.x_g, r.y_g, r.z_g, r.sensor_timestamp_s].every(isFiniteNumber),
    reasons: [r.x_g, r.y_g, r.z_g, r.sensor_timestamp_s].every(isFiniteNumber)
      ? []
      : ['invalid_legacy_sample'],
  }));
  const start = old.events.find((e) => e.type === 'vibration_start_request');
  s.vibration.start_request_ms = start?.actual_ms ?? null;
  s.vibration.start_succeeded = !!start;
  const stop = old.events.find((e) => e.type === 'vibration_cancel_request');
  s.vibration.stop_request_ms = stop?.actual_ms ?? null;
  s.vibration.stop_succeeded = !!stop;
  if (start?.detail) {
    try {
      const request = JSON.parse(start.detail);
      if (Array.isArray(request.pattern)) s.vibration.pattern = request.pattern;
    } catch {
      /* Unknown historical command stays unknown. */
    }
  }
  s.vibration.interval_ms = old.config.ios_pulse_interval_ms;
  s.observations = { ...old.observations };
  return reanalyzeDamping(s);
}

export function importDamping(input: unknown): DampingSession {
  if (record(input) && (input.schema_version === '1.0' || input.schema_version === '2.0'))
    return legacyDamping(input);
  validateDamping(input);
  // Older 8.0 exports may include a microphone spectrum. Keep it in the source file only.
  const motion: DampingSession & {
    microphone?: unknown;
    microphone_summary?: unknown;
  } = { ...input };
  delete motion.microphone;
  delete motion.microphone_summary;
  const copy: DampingSession = JSON.parse(JSON.stringify(motion));
  copy.source_session_id = input.session.id;
  copy.source_data_origin = input.source_data_origin ?? input.data_origin;
  copy.source_schema_version = input.schema_version;
  copy.source_analysis_version = input.analysis_version;
  copy.session.id = `replay-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  copy.data_origin = 'replay';
  return reanalyzeDamping(copy);
}
