import type { DampingConfig, DampingPhase } from '../types/damping';

/** Historical background-corrected records only; new measurements use the ON contact reference. */
export const BACKGROUND_ANALYSIS_VERSION = 'accel_ac_rms_2s_background_corrected_31s_v2';

const rows: [string, number, number, DampingPhase['target_level'], string, string][] = [
  ['off_pre', 0, 3, 'off', '힘 빼고 접촉만 유지', '최소 접촉'],
  ['light_ref', 3, 8, 'contact', '그대로 유지 · 기준 측정', '최소 접촉'],
  ['pinch_low', 8, 13, 'low', '약하게 집고 유지', '주관적 노력 2/10 정도'],
  ['pinch_medium', 13, 18, 'medium', '중간으로 집고 유지', '주관적 노력 4/10 정도'],
  ['pinch_higher', 18, 23, 'higher', '더 세게 집고 유지', '주관적 노력 6/10 정도'],
  ['light_recovery', 23, 28, 'contact', '힘 빼고 접촉만 유지', '최소 접촉'],
  ['off_post', 28, 31, 'off', '그대로 유지 · 종료 기록', '최소 접촉'],
];

export const LEGACY_DAMPING_PROTOCOL: DampingConfig = {
  protocol_version: 'expo_desk_pinch_continuous_31s_v1',
  analysis_version: 'accel_ac_rms_2s_continuous_31s_v1',
  countdown_ms: 3000,
  recording_duration_ms: 31000,
  vibration_start_ms: 3000,
  vibration_end_ms: 28000,
  vibration_duration_ms: 25000,
  vibration_enabled: true,
  vibration_mode: 'ios_core_haptics_continuous',
  haptic_intensity: 1.0,
  haptic_sharpness: null,
  haptic_settings_id: 'continuous_i1.0_sharpness_unspecified_v1',
  ios_pulse_interval_ms: null,
  ios_pulse_tail_guard_ms: null,
  window_ms: 2000,
  hop_ms: 100,
  phase_settle_ms: 2000,
  off_phase_settle_ms: 500,
  command_late_ms: 250,
  requested_accel_interval_ms: 10,
  requested_gyro_interval_ms: 10,
  min_samples_per_window: 80,
  min_receive_span_ms: 1800,
  max_sensor_gap_ms: 100,
  max_receive_gap_ms: 250,
  min_observed_sensor_hz: 50,
  min_summary_valid_fraction: 0.8,
  numeric_epsilon_g: 1e-9,
  weak_response_ratio_note: 1.2,
  baseline_cv_note: 0.3,
  reference_phase_id: 'light_ref',
  off_pre_phase_id: 'off_pre',
  off_post_phase_id: 'off_post',
  phases: rows.map(([phase_id, start, end, target_level, cue, effort_cue]) => ({
    phase_id,
    target_level,
    cue,
    effort_cue,
    planned_start_ms: start * 1000,
    planned_end_ms: end * 1000,
    actual_start_ms: null,
    actual_end_ms: null,
    summary_start_ms: null,
    summary_end_ms: null,
    completed: false,
  })),
};

export const LEGACY_PAIRED_ANALYSIS_VERSION = 'paired_off_on_fixed_frequency_31s_v1';
export const PAIRED_ANALYSIS_VERSION = 'paired_off_on_fixed_frequency_power_difference_31s_v2';
export const isPairedAnalysisVersion = (version: unknown) =>
  version === PAIRED_ANALYSIS_VERSION || version === LEGACY_PAIRED_ANALYSIS_VERSION;
export const isPairedProtocol = (config: DampingConfig) =>
  isPairedAnalysisVersion(config.analysis_version);
export const PAIRED_LEVELS = [
  {
    id: 'contact',
    label: '가벼운 접촉',
    target: 'contact' as const,
    cue: '가볍게 접촉하고 유지',
    effort: '최소 접촉',
  },
  {
    id: 'low',
    label: '약하게 집기',
    target: 'low' as const,
    cue: '약하게 집고 유지',
    effort: '주관적 노력 2/10 정도',
  },
  {
    id: 'medium',
    label: '중간으로 집기',
    target: 'medium' as const,
    cue: '중간으로 집고 유지',
    effort: '주관적 노력 4/10 정도',
  },
  {
    id: 'high',
    label: '강하게 집기',
    target: 'higher' as const,
    cue: '강하게 집고 유지',
    effort: '주관적 노력 6/10 정도',
  },
];
const pairedRows = PAIRED_LEVELS.flatMap((level, i) => [
  {
    phase_id: `${level.id}_off`,
    pair_id: level.id,
    target_level: level.target,
    motor_on: false,
    cue: `${level.cue} · 진동 OFF`,
    effort_cue: level.effort,
    planned_start_ms: i * 7000,
    planned_end_ms: i * 7000 + 3000,
  },
  {
    phase_id: `${level.id}_on`,
    pair_id: level.id,
    target_level: level.target,
    motor_on: true,
    cue: `${level.label} · 같은 힘 유지 · 진동 ON`,
    effort_cue: '진동이 켜져도 힘을 바꾸지 마세요',
    planned_start_ms: i * 7000 + 3000,
    planned_end_ms: i * 7000 + 7000,
  },
]);
export const PAIRED_DAMPING_PROTOCOL: DampingConfig = {
  ...LEGACY_DAMPING_PROTOCOL,
  protocol_version: 'expo_paired_off_on_31s_ios_v1',
  analysis_version: PAIRED_ANALYSIS_VERSION,
  vibration_duration_ms: 16000,
  vibration_windows: PAIRED_LEVELS.map((_, i) => ({
    start_ms: i * 7000 + 3000,
    end_ms: i * 7000 + 7000,
  })),
  off_phase_settle_ms: 1000,
  periodic_analysis: {
    method: 'floating_mean_sinusoid_least_squares_v1',
    search_min_hz: 5,
    search_max_hz: 45,
    search_step_hz: 0.25,
    refine_step_hz: 0.01,
    comparison_policy: 'matched_off_power_difference',
  },
  reference_phase_id: 'contact_on',
  off_pre_phase_id: 'contact_off',
  off_post_phase_id: 'release_off',
  phases: [
    ...pairedRows,
    {
      phase_id: 'release_off',
      target_level: 'off' as const,
      motor_on: false,
      cue: '힘 풀고 유지 · 진동 OFF',
      effort_cue: '힘을 푼 상태로 종료까지 유지',
      planned_start_ms: 28000,
      planned_end_ms: 31000,
    },
  ].map((p) => ({
    ...p,
    actual_start_ms: null,
    actual_end_ms: null,
    summary_start_ms: null,
    summary_end_ms: null,
    completed: false,
  })),
};

export const LEGACY_RAMP_ANALYSIS_VERSION = 'ramp_axis_components_25s_v1';
export const RAMP_ANALYSIS_VERSION = 'ramp_axis_components_30s_v1';
export const isRampAnalysisVersion = (version: unknown) =>
  version === RAMP_ANALYSIS_VERSION || version === LEGACY_RAMP_ANALYSIS_VERSION;
export const isRampProtocol = (config: DampingConfig) =>
  isRampAnalysisVersion(config.analysis_version);

const LEGACY_RAMP_PROTOCOL: DampingConfig = {
  ...LEGACY_DAMPING_PROTOCOL,
  protocol_version: 'continuous_pinch_ramp_25s_ios_v1',
  analysis_version: LEGACY_RAMP_ANALYSIS_VERSION,
  recording_duration_ms: 25000,
  vibration_start_ms: 0,
  vibration_end_ms: 25000,
  vibration_duration_ms: 25000,
  phase_settle_ms: 0,
  off_phase_settle_ms: 0,
  hop_ms: 500,
  reference_phase_id: null,
  off_pre_phase_id: null,
  off_post_phase_id: null,
  component_analysis: {
    method: 'floating_mean_sinusoid_rms',
    start_hz: 0.5,
    step_hz: 0.5,
    max_hz: 45,
  },
  phases: [
    {
      phase_id: 'pinch_ramp',
      target_level: 'pinch',
      motor_on: true,
      cue: '가볍게 접촉한 상태에서 서서히 더 강하게 집으세요',
      effort_cue: '일정한 속도로 힘을 높여 종료 시점에 강하게 집으세요.',
      planned_start_ms: 0,
      planned_end_ms: 25000,
      actual_start_ms: null,
      actual_end_ms: null,
      summary_start_ms: null,
      summary_end_ms: null,
      completed: false,
    },
  ],
};

const RAMP_PROTOCOL: DampingConfig = {
  ...LEGACY_RAMP_PROTOCOL,
  protocol_version: 'pinch_ramp_15s_on_15s_off_ios_v1',
  analysis_version: RAMP_ANALYSIS_VERSION,
  recording_duration_ms: 30000,
  vibration_end_ms: 15000,
  vibration_duration_ms: 15000,
  phases: [
    {
      ...LEGACY_RAMP_PROTOCOL.phases[0],
      phase_id: 'pinch_ramp_on',
      planned_end_ms: 15000,
    },
    {
      ...LEGACY_RAMP_PROTOCOL.phases[0],
      phase_id: 'pinch_ramp_off',
      motor_on: false,
      cue: '계속 서서히 힘을 높이세요',
      planned_start_ms: 15000,
      planned_end_ms: 30000,
    },
  ],
};

export const LEGACY_GYRO_Z_ANALYSIS_VERSION = 'gyro_z_ac_rms_untouched_reference_24s_v1';
export const GYRO_Z_ANALYSIS_VERSION = 'gyro_z_ac_rms_contact_reference_27s_v1';
export const isGyroZProtocol = (config: DampingConfig) =>
  config.analysis_version === GYRO_Z_ANALYSIS_VERSION ||
  config.analysis_version === LEGACY_GYRO_Z_ANALYSIS_VERSION;
export const VIBRATION_ONLY_ANALYSIS_VERSION = 'vibration_only_on_off_axis_rms_20s_v1';
export const isVibrationOnlyProtocol = (config: DampingConfig) =>
  config.analysis_version === VIBRATION_ONLY_ANALYSIS_VERSION;
export const usesAxisComponents = (config: DampingConfig) =>
  isRampProtocol(config) || isGyroZProtocol(config) || isVibrationOnlyProtocol(config);

const LEGACY_GYRO_PROTOCOL: DampingConfig = {
  ...LEGACY_RAMP_PROTOCOL,
  protocol_version: 'gyro_z_four_levels_24s_ios_v1',
  analysis_version: LEGACY_GYRO_Z_ANALYSIS_VERSION,
  recording_duration_ms: 24000,
  vibration_end_ms: 24000,
  vibration_duration_ms: 24000,
  phase_settle_ms: 1000,
  reference_phase_id: 'untouched',
  phases: [
    {
      phase_id: 'untouched',
      target_level: 'untouched' as const,
      cue: '무접촉 · 손을 떼고 유지',
      effort_cue: '휴대폰을 받침에 그대로 두세요.',
    },
    ...PAIRED_LEVELS.slice(1).map((level) => ({
      phase_id: level.id,
      target_level: level.target,
      cue: level.cue,
      effort_cue: level.effort,
    })),
  ].map((p, i) => ({
    ...LEGACY_RAMP_PROTOCOL.phases[0],
    ...p,
    planned_start_ms: i * 6000,
    planned_end_ms: (i + 1) * 6000,
  })),
};

export const DAMPING_PROTOCOL: DampingConfig = {
  ...LEGACY_GYRO_PROTOCOL,
  protocol_version: 'gyro_z_contact_27s_ios_v1',
  analysis_version: GYRO_Z_ANALYSIS_VERSION,
  recording_duration_ms: 27000,
  vibration_start_ms: 3000,
  vibration_end_ms: 27000,
  off_pre_phase_id: 'contact_quiet',
  reference_phase_id: 'contact_ref',
  phases: [
    {
      ...LEGACY_GYRO_PROTOCOL.phases[0],
      phase_id: 'contact_quiet',
      target_level: 'contact',
      motor_on: false,
      cue: '단순 접촉 유지 · 무진동',
      effort_cue: '누르지 말고 양쪽 손가락을 그대로 대세요.',
      planned_start_ms: 0,
      planned_end_ms: 3000,
    },
    ...LEGACY_GYRO_PROTOCOL.phases.map((phase, index) => ({
      ...phase,
      ...(index === 0
        ? {
            phase_id: 'contact_ref',
            target_level: 'contact' as const,
            cue: '단순 접촉 유지 · 진동 ON',
            effort_cue: '진동이 켜져도 같은 자세와 힘을 유지하세요.',
          }
        : {}),
      planned_start_ms: phase.planned_start_ms + 3000,
      planned_end_ms: phase.planned_end_ms + 3000,
    })),
  ],
};

const VIBRATION_ONLY_PROTOCOL: DampingConfig = {
  ...LEGACY_DAMPING_PROTOCOL,
  protocol_version: 'vibration_only_10s_on_10s_off_ios_v1',
  analysis_version: VIBRATION_ONLY_ANALYSIS_VERSION,
  recording_duration_ms: 20000,
  vibration_start_ms: 0,
  vibration_end_ms: 10000,
  vibration_duration_ms: 10000,
  phase_settle_ms: 0,
  off_phase_settle_ms: 0,
  hop_ms: 500,
  reference_phase_id: null,
  off_pre_phase_id: null,
  off_post_phase_id: null,
  phases: [true, false].map((on, i) => ({
    phase_id: on ? 'vibration_on' : 'vibration_off',
    target_level: 'untouched',
    motor_on: on,
    cue: on ? '진동 ON' : '진동 OFF',
    effort_cue: '휴대폰을 놓은 상태로 유지하세요.',
    planned_start_ms: i * 10000,
    planned_end_ms: (i + 1) * 10000,
    actual_start_ms: null,
    actual_end_ms: null,
    summary_start_ms: null,
    summary_end_ms: null,
    completed: false,
  })),
};

export function supportsDampingMeasurement(platform: string) {
  return platform === 'ios' || platform === 'android';
}

function platformProtocol(platform: string, base: DampingConfig): DampingConfig {
  return {
    ...base,
    // Android does not use these Core Haptics parameters; retain its existing metadata.
    ...(platform === 'android'
      ? { haptic_sharpness: 0.5, haptic_settings_id: 'continuous_i1.0_s0.5_v1' }
      : {}),
    protocol_version:
      platform === 'android'
        ? usesAxisComponents(base)
          ? base.protocol_version.replace('_ios_', '_android_')
          : isPairedProtocol(base)
            ? 'expo_paired_off_on_31s_android_v1'
            : 'expo_desk_pinch_continuous_31s_android_v1'
        : base.protocol_version,
    vibration_mode: platform === 'android' ? 'android_continuous' : 'ios_core_haptics_continuous',
  };
}
export const dampingProtocolForPlatform = (platform: string) =>
  platformProtocol(platform, DAMPING_PROTOCOL);
export const vibrationOnlyProtocolForPlatform = (platform: string) =>
  platformProtocol(platform, VIBRATION_ONLY_PROTOCOL);
export const legacyGyroProtocolForPlatform = (platform: string) =>
  platformProtocol(platform, LEGACY_GYRO_PROTOCOL);
export const rampProtocolForPlatform = (platform: string) =>
  platformProtocol(platform, RAMP_PROTOCOL);
export const legacyRampProtocolForPlatform = (platform: string) =>
  platformProtocol(platform, LEGACY_RAMP_PROTOCOL);
export const pairedDampingProtocolForPlatform = (platform: string) =>
  platformProtocol(platform, PAIRED_DAMPING_PROTOCOL);
export const legacyDampingProtocolForPlatform = (platform: string) =>
  platformProtocol(platform, LEGACY_DAMPING_PROTOCOL);

export const phaseLabel = (phase: DampingPhase) =>
  ({
    untouched: '무접촉',
    contact_quiet: '무진동',
    contact_ref: '단순 접촉',
    low: '약하게',
    medium: '중간',
    high: '강하게',
    contact_off: '가볍게 접촉 · OFF',
    contact_on: '가볍게 접촉 · ON',
    low_off: '약하게 집기 · OFF',
    low_on: '약하게 집기 · ON',
    medium_off: '중간으로 집기 · OFF',
    medium_on: '중간으로 집기 · ON',
    high_off: '강하게 집기 · OFF',
    high_on: '강하게 집기 · ON',
    release_off: '힘 풀기 · OFF',
    off_pre: '진동 꺼짐 · 전',
    motor_settle: '진동 준비',
    light_ref: '기준 접촉',
    pinch_low: '약하게 집기',
    light_after_low: '힘 풀기 · 1',
    pinch_medium: '중간으로 집기',
    light_after_medium: '힘 풀기 · 2',
    pinch_higher: '더 세게 집기',
    light_after_higher: '힘 풀기 · 3',
    light_recovery: '힘 풀기',
    off_post: '진동 꺼짐 · 후',
  })[phase.phase_id] ?? phase.cue;

export const recordingDuration = (config: DampingConfig) =>
  config.recording_duration_ms ?? config.duration_ms!;

export const phaseSettle = (config: DampingConfig, phase: DampingPhase) =>
  phase.motor_on === false || phase.target_level === 'off'
    ? (config.off_phase_settle_ms ?? config.phase_settle_ms)
    : config.phase_settle_ms;

export function vibrationInterval(session: import('../types/damping').DampingSession) {
  if (isPairedProtocol(session.config)) {
    const windows = vibrationIntervals(session);
    return { on: windows[0]?.on ?? null, off: windows.at(-1)?.off ?? null };
  }
  if (session.config.vibration_enabled === false) return { on: null, off: null };
  const v = session.vibration;
  const on = v.start_succeeded ? (v.scheduled_start_ms ?? v.start_request_ms) : null;
  const ends = [v.scheduled_end_ms, v.stop_request_ms].filter((t): t is number => t != null);
  return { on, off: ends.length ? Math.min(...ends) : null };
}

export function vibrationIntervals(
  session: import('../types/damping').DampingSession,
): { on: number; off: number }[] {
  if (!isPairedProtocol(session.config)) {
    const { on, off } = vibrationInterval(session);
    return on !== null ? [{ on, off: off ?? Infinity }] : [];
  }
  if (session.config.vibration_enabled === false) return [];
  const v = session.vibration;
  if (v.api === 'ReactNative.Vibration')
    return (v.requests ?? [])
      .filter((r) => r.start_succeeded)
      .map((r) => ({
        on: r.start_request_ms,
        off: Math.min(r.end_ms, r.stop_request_ms ?? Infinity),
      }));
  if (!v.start_succeeded || v.scheduled_start_ms == null) return [];
  return (v.ios_pattern?.events ?? [])
    .map((e) => ({
      on: v.scheduled_start_ms! + e.relative_time_ms,
      off: Math.min(
        v.scheduled_start_ms! + e.relative_time_ms + e.duration_ms,
        v.stop_request_ms ?? Infinity,
      ),
    }))
    .filter((w) => w.off > w.on);
}
