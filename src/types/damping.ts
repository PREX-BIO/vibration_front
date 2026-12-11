export type SensorName = 'accelerometer' | 'gyroscope';
export type Axis3 = [number, number, number];
export type SensorAccess = { available: boolean | null; permission: string | null };
export type AndroidVibrationRenewal = {
  request_ms: 9000;
  interval_ms: 8000;
  reason: 'galaxy_s10e' | 'galaxy_buddy3' | 'manual';
};
export type AndroidWaveformMode = 'once' | 'repeat';
export type AndroidWaveform = {
  mode: AndroidWaveformMode;
  segment_ms: 8000;
  pause_ms: 0;
};
export type IOSVibrationPreference = 'standard' | 'waveform_once';
export type IOSHapticPattern = {
  mode: IOSVibrationPreference | 'paired';
  /** Times relative to the native pattern start, not the measurement start. */
  events: { relative_time_ms: number; duration_ms: number }[];
};
export type DampingPhase = {
  phase_id: string;
  target_level: 'off' | 'settle' | 'contact' | 'low' | 'medium' | 'higher' | 'pinch' | 'untouched';
  effort_cue: string;
  cue: string;
  planned_start_ms: number;
  planned_end_ms: number;
  actual_start_ms: number | null;
  actual_end_ms: number | null;
  summary_start_ms: number | null;
  summary_end_ms: number | null;
  completed: boolean;
  /** For paired protocols, force level and motor state are independent. */
  motor_on?: boolean;
  pair_id?: string;
};
export type DampingConfig = {
  protocol_version: string;
  analysis_version: string;
  countdown_ms: number;
  recording_duration_ms?: number;
  /** Present only in historical v3 records. */
  duration_ms?: number;
  vibration_start_ms: number;
  vibration_end_ms: number;
  /** False for a motor-off control run. Missing in historical records means enabled. */
  vibration_enabled?: boolean;
  vibration_mode:
    'ios_pulsed' | 'ios_continuous' | 'ios_core_haptics_continuous' | 'android_continuous';
  vibration_duration_ms?: number;
  vibration_windows?: { start_ms: number; end_ms: number }[];
  component_analysis?: {
    method: 'floating_mean_sinusoid_rms';
    start_hz: number;
    step_hz: number;
    max_hz: number;
  };
  periodic_analysis?: {
    method: 'floating_mean_sinusoid_least_squares_v1';
    search_min_hz: number;
    search_max_hz: number;
    search_step_hz: number;
    refine_step_hz: number;
    /** No amplitude-ratio or significance cutoff hides calculable values. */
    comparison_policy: 'report_signed_change' | 'matched_off_power_difference';
  };
  haptic_intensity?: number;
  /** null omits the Core Haptics sharpness parameter; historical records retain their value. */
  haptic_sharpness?: number | null;
  haptic_settings_id?: string;
  ios_pulse_interval_ms: number | null;
  ios_pulse_tail_guard_ms: number | null;
  window_ms: number;
  hop_ms: number;
  phase_settle_ms: number;
  off_phase_settle_ms?: number;
  command_late_ms?: number;
  requested_accel_interval_ms: number;
  requested_gyro_interval_ms: number;
  min_samples_per_window: number;
  min_receive_span_ms: number;
  max_sensor_gap_ms: number;
  max_receive_gap_ms: number;
  min_observed_sensor_hz: number;
  min_summary_valid_fraction: number;
  numeric_epsilon_g: number;
  weak_response_ratio_note: number;
  baseline_cv_note: number;
  /** Present in background-corrected analysis v2; heuristic quality limits, not confidence levels. */
  background_cv_limit?: number;
  background_drift_ratio_limit?: number;
  reference_phase_id: string | null;
  off_pre_phase_id: string | null;
  off_post_phase_id: string | null;
  phases: DampingPhase[];
};
export type SensorSample = {
  sample_id: number;
  sensor_timestamp_s: number | null;
  t_receive_ms: number;
  x: number | null;
  y: number | null;
  z: number | null;
  phase_id: string;
  valid: boolean;
  reasons: string[];
};
export type SensorQuality = {
  sample_count: number;
  receive_span_ms: number | null;
  timestamp_monotonic: boolean;
  sensor_rate_hz: number | null;
  receive_rate_hz: number | null;
  max_sensor_gap_ms: number | null;
  max_receive_gap_ms: number | null;
  valid: boolean;
  reasons: string[];
};
export type FeatureFrame = {
  frame_id: number;
  window_start_ms: number;
  window_end_ms: number;
  phase_id_at_end: string;
  included_phase_ids: string[];
  baseline_id: string | null;
  accel: SensorQuality & {
    axis_peak_to_peak_g?: Axis3 | null;
    spectrum?: { frequency_hz: number; axis_rms_g: Axis3 }[] | null;
    mean_g: Axis3 | null;
    axis_ac_rms_g: Axis3 | null;
    ac_rms_g: number | null;
    ratio_to_baseline: number | null;
    reduction_pct: number | null;
  };
  gyro: SensorQuality & {
    axis_peak_to_peak_rad_s?: Axis3 | null;
    spectrum?: { frequency_hz: number; axis_rms_rad_s: Axis3 }[] | null;
    mean_rad_s: Axis3 | null;
    axis_ac_rms_rad_s: Axis3 | null;
    ac_rms_rad_s: number | null;
    rms_magnitude_rad_s: number | null;
  };
  reduction_valid: boolean;
  reduction_reasons: string[];
  context: 'motor_off' | 'motor_settle' | 'phase_transition' | 'steady';
  summary_eligible: boolean;
  /** Separate from the original, uncorrected accel fields for historical comparability. */
  background_corrected?: BackgroundEstimate;
};
export type BackgroundEstimate = {
  excess_power_g2: number | null;
  accel_ac_rms_g: number | null;
  status: 'above_background' | 'within_background' | 'background_unavailable' | 'sensor_invalid';
  /** Calculable observation for live/chart display, including transition windows. */
  estimated_reduction_pct: number | null;
  /** Accepted for stable-phase comparison; exclusion reasons never erase the estimate. */
  reduction_pct: number | null;
  reduction_reasons: string[];
};
export type BackgroundAnalysis = {
  method: 'initial_off_power_subtraction_v1';
  assumptions: ['stationary_background', 'uncorrelated_background_and_signal'];
  source_phase_id: string;
  source_start_ms: number | null;
  source_end_ms: number | null;
  available_at_ms: number | null;
  frame_ids: number[];
  valid: boolean;
  reasons: string[];
  power_g2: number | null;
  accel_ac_rms_g: number | null;
  window_rms_range_g: [number, number] | null;
  /** Non-overlapping 0.5 s blocks assess background stability; no spectral claims. */
  stability_block_rms_g: number[];
  stability_cv: number | null;
  reference_corrected_rms_g: number | null;
  reference_valid: boolean;
  reference_reasons: string[];
  post_off_rms_g: number | null;
  post_frame_ids: number[];
  post_stability_block_rms_g: number[];
  post_stability_cv: number | null;
  post_to_pre_rms_ratio: number | null;
  comparison_status: 'pending' | 'provisional' | 'valid' | 'invalid';
  comparison_reasons: string[];
};
export type Distribution = {
  median: number | null;
  p25: number | null;
  p75: number | null;
  valid_frames: number;
  expected_frames: number;
  valid: boolean;
  reasons: string[];
};
export type PhaseSummary = {
  phase_id: string;
  accel_ac_rms_g: Distribution;
  accel_reduction_pct: Distribution;
  gyro_rms_magnitude_rad_s: Distribution;
  background_corrected_accel_ac_rms_g?: Distribution;
  background_corrected_reduction_pct?: Distribution;
};
export type DampingEvent = {
  type: string;
  planned_ms: number | null;
  actual_ms: number;
  phase_id: string | null;
  sensor: SensorName | null;
  detail: string | null;
};
export type DampingSession = {
  schema_version: '3.0' | '4.0' | '5.0' | '6.0' | '7.0' | '8.0' | '9.0';
  protocol_version: string;
  analysis_version: string;
  metric_scope:
    | 'observed_acceleration_variation'
    | 'paired_periodic_component_comparison'
    | 'axis_acceleration_components'
    | 'gyro_z_relative_damping'
    | 'vibration_on_off_axis_comparison';
  vibration_only_comparison?: Record<
    SensorName,
    {
      on: Axis3 | null;
      off: Axis3 | null;
      difference_on_minus_off: Axis3 | null;
    }
  >;
  motor_isolation: 'not_established';
  data_origin: 'live' | 'replay' | 'synthetic_test';
  source_session_id?: string;
  source_data_origin?: 'live' | 'replay' | 'synthetic_test';
  source_schema_version?: string;
  source_analysis_version?: string;
  session: {
    id: string;
    /** Missing in historical records; null for unnamed synthetic sessions. */
    participant_name?: string | null;
    started_at_utc: string;
    ended_at_utc: string | null;
    planned_duration_ms: number;
    actual_duration_ms: number;
    status: 'recording' | 'completed' | 'aborted';
    abort_reason: string | null;
  };
  device: {
    model: string | null;
    /** Native model identifier, separate from the user's model memo. */
    detected_model?: string | null;
    os: string | null;
    os_version: string | null;
    expo_version: string | null;
    app_version: string | null;
    runtime: string | null;
    sensors: Record<SensorName, SensorAccess>;
  };
  setup: import('./setup').DampingSetup;
  config: DampingConfig;
  vibration: {
    api: 'ReactNative.Vibration' | 'CoreHaptics' | 'none';
    /** Historical re-request experiment; new measurements never populate this. */
    android_renewal?: AndroidVibrationRenewal;
    android_waveform?: AndroidWaveform;
    /** Requested finite Core Haptics pattern; absent in historical records. */
    ios_pattern?: IOSHapticPattern;
    duration_ms?: number | null;
    duration_s?: number | null;
    event_type?: 'hapticContinuous' | 'android_continuous';
    settings_id?: string | null;
    schedule_request_ms?: number | null;
    response_received_ms?: number | null;
    scheduled_start_ms?: number | null;
    scheduled_end_ms?: number | null;
    completion_received_ms?: number | null;
    native_receipt?: HapticReceipt | null;
    native_events?: (HapticEvent & { received_ms: number })[];
    stop_response_received_ms?: number | null;
    intensity?: number | null;
    sharpness?: number | null;
    pattern: number[] | null;
    repeat: boolean;
    interval_ms: number | null;
    start_request_ms: number | null;
    stop_request_ms: number | null;
    start_succeeded: boolean | null;
    stop_succeeded: boolean | null;
    hardware_onset_verified: false;
    requests?: {
      index: number;
      planned_start_ms: number;
      planned_end_ms: number;
      start_request_ms: number;
      end_ms: number;
      duration_ms: number;
      pattern: number | number[];
      start_succeeded: boolean;
      stop_request_ms: number | null;
      stop_succeeded: boolean | null;
    }[];
  };
  phases: DampingPhase[];
  events: DampingEvent[];
  raw: {
    units: { accelerometer: 'g'; gyroscope: 'rad/s' };
    accelerometer: SensorSample[];
    gyroscope: SensorSample[];
  };
  baseline: {
    baseline_id: string | null;
    accel_ac_rms_g: number | null;
    source_start_ms: number | null;
    source_end_ms: number | null;
    frame_ids: number[];
    available_at_ms: number | null;
    valid: boolean;
    reasons: string[];
  };
  features: FeatureFrame[];
  background?: BackgroundAnalysis;
  paired?: PairedAnalysis;
  gyro_z_damping?: {
    reference_phase_id: string;
    reference_ac_rms_rad_s: number | null;
    phases: {
      phase_id: string;
      ac_rms_rad_s: Distribution;
      reduction_pct: number | null;
    }[];
  };
  summary: {
    phases: PhaseSummary[];
    off_pre: PhaseSummary | null;
    off_post: PhaseSummary | null;
    baseline_cv: number | null;
    baseline_to_off_pre_ratio: number | null;
    quality_notes: string[];
    sensors: Record<
      SensorName,
      {
        sample_count: number;
        invalid_samples: number;
        invalid_frames: number;
        sensor_rate_hz: number | null;
        receive_rate_hz: number | null;
        gap_events: number;
        timestamp_resets: number;
      }
    >;
  };
  observations: { phone_moved: boolean | null; extra_contact: boolean | null; note: string };
};

/** Native times share systemUptime's monotonic clock, not the JS clock's epoch. */
export type HapticReceipt = {
  playback_id: string;
  native_request_ms: number;
  native_response_ms: number;
  native_scheduled_start_ms: number;
  native_scheduled_end_ms: number;
  /** Pattern actually accepted by native API v3. */
  ios_pattern?: IOSHapticPattern;
};
export type HapticEvent = {
  playback_id: string;
  type: 'completed' | 'stopped' | 'engine_stopped' | 'engine_reset' | 'playback_error';
  native_event_ms: number;
  detail: string | null;
};
export type HapticSchedule = {
  playback_id: string;
  delay_ms: number;
  duration_ms: number;
  intensity: number;
  sharpness: number | null;
  playback_mode?: IOSVibrationPreference;
  paired?: boolean;
};

export type PairedWindow = {
  start_ms: number;
  end_ms: number;
  sample_ids: number[];
  status: 'pending' | 'valid' | 'invalid';
  reasons: string[];
  quality: SensorQuality | null;
  /** Mean-removed three-axis RMS, including nonperiodic motion. Units follow the sensor. */
  ac_rms: number | null;
  /** Device X, Y, Z, in the same units as ac_rms (g or rad/s). */
  axis_ac_rms: Axis3 | null;
  periodic_rms: number | null;
  /** RMS on each axis at this sensor's shared contact reference frequency. */
  axis_periodic_rms: Axis3 | null;
  residual_rms: number | null;
  explained_power_fraction: number | null;
};
export type PairedSensorResult = {
  off: PairedWindow;
  on: PairedWindow;
  /** Signed amplitude difference for inspecting the measured pair. */
  periodic_difference: number | null;
  /** v2: ON² − OFF² at the selected frequency, in squared sensor units. */
  periodic_power_difference?: number | null;
  /** v2: square root of nonnegative excess power, in the original sensor units. */
  estimated_periodic_rms?: number | null;
  on_off_ratio: number | null;
  comparison: 'pending' | 'on_higher' | 'on_lower' | 'equal' | 'unavailable' | 'motor_disabled';
  reduction_pct: number | null;
  reasons: string[];
};
export type PairedAnalysis = {
  method: 'floating_mean_sinusoid_least_squares_v1';
  time_basis: 'session_receive_ms_with_native_sample_intervals';
  frequency_scope: 'observed_sensor_frequency_not_verified_motor_frequency';
  comparison_policy: NonNullable<DampingConfig['periodic_analysis']>['comparison_policy'];
  references: Record<
    SensorName,
    {
      frequency_hz: number | null;
      baseline_periodic_rms: number | null;
      baseline_estimated_periodic_rms?: number | null;
      source_start_ms: number;
      source_end_ms: number;
      search_range_hz: [number, number] | null;
      explained_power_fraction: number | null;
      status: 'pending' | 'valid' | 'invalid';
      reasons: string[];
    }
  >;
  pairs: {
    pair_id: string;
    label: string;
    off_phase_id: string;
    on_phase_id: string;
    sensors: Record<SensorName, PairedSensorResult>;
  }[];
  release: Record<SensorName, PairedWindow>;
};
