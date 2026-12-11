import { PAIRED_LEVELS } from '../config/dampingProtocol';
import type {
  Axis3,
  DampingSession,
  PairedAnalysis,
  PairedSensorResult,
  PairedWindow,
  SensorName,
  SensorSample,
} from '../types/damping';
import type { sensorWindow } from './dampingSignal';

type Sample = SensorSample & { x: number; y: number; z: number; sensor_timestamp_s: number };
type Fit = {
  periodic_rms: number;
  axis_periodic_rms: Axis3;
  residual_rms: number;
  explained_power_fraction: number;
};
type WindowData = { value: PairedWindow; samples: Sample[]; fits: Map<number, Fit> };
const cache = new WeakMap<SensorSample[], Map<string, WindowData>>();
export function clearPairedCache(s: DampingSession) {
  cache.delete(s.raw.accelerometer);
  cache.delete(s.raw.gyroscope);
}

/** Floating-mean least squares on native sample timestamps for one observation window. */
export function fitPeriodicComponent(samples: Sample[], frequency: number): Fit | null {
  if (samples.length < 3 || !Number.isFinite(frequency) || frequency <= 0) return null;
  const n = samples.length,
    origin = samples[0].sensor_timestamp_s;
  const cos = samples.map((s) =>
    Math.cos(2 * Math.PI * frequency * (s.sensor_timestamp_s - origin)),
  );
  const sin = samples.map((s) =>
    Math.sin(2 * Math.PI * frequency * (s.sensor_timestamp_s - origin)),
  );
  const cm = cos.reduce((a, b) => a + b, 0) / n,
    sm = sin.reduce((a, b) => a + b, 0) / n;
  let cc = 0,
    ss = 0,
    cs = 0;
  for (let i = 0; i < n; i++) {
    cos[i] -= cm;
    sin[i] -= sm;
    cc += cos[i] ** 2;
    ss += sin[i] ** 2;
    cs += cos[i] * sin[i];
  }
  const determinant = cc * ss - cs * cs;
  if (!(determinant > Number.EPSILON * n * n)) return null;
  let total = 0,
    periodic = 0,
    residual = 0;
  const axisRms: Axis3 = [0, 0, 0];
  for (const [axis, key] of (['x', 'y', 'z'] as const).entries()) {
    const mean = samples.reduce((sum, s) => sum + s[key], 0) / n;
    let yc = 0,
      ys = 0;
    for (let i = 0; i < n; i++) {
      const y = samples[i][key] - mean;
      yc += y * cos[i];
      ys += y * sin[i];
      total += y * y;
    }
    const a = (yc * ss - ys * cs) / determinant,
      b = (ys * cc - yc * cs) / determinant;
    let axisPower = 0;
    for (let i = 0; i < n; i++) {
      const predicted = a * cos[i] + b * sin[i];
      const power = predicted ** 2;
      periodic += power;
      axisPower += power;
      residual += (samples[i][key] - mean - predicted) ** 2;
    }
    axisRms[axis] = Math.sqrt(axisPower / n);
  }
  const result = {
    periodic_rms: Math.sqrt(periodic / n),
    residual_rms: Math.sqrt(residual / n),
    explained_power_fraction: total > 0 ? Math.min(1, periodic / total) : 0,
  };
  return Object.values(result).every(Number.isFinite)
    ? { ...result, axis_periodic_rms: axisRms }
    : null;
}

export function relativeReduction(amplitude: number | null, reference: number | null) {
  if (amplitude === null || reference === null || reference <= 0) return null;
  const reduction = 100 * (1 - amplitude / reference);
  return Number.isFinite(reduction) ? reduction : null;
}

/** Background and motor powers add in expectation when their cross term is zero. */
export function matchedPeriodicPower(on: number | null, off: number | null) {
  const power = on === null || off === null ? null : (on - off) * (on + off);
  const difference = power !== null && Number.isFinite(power) ? power : null;
  return { difference, rms: difference !== null && difference >= 0 ? Math.sqrt(difference) : null };
}

function estimatePair(result: PairedSensorResult, motorEnabled: boolean) {
  const { difference: power, rms } = matchedPeriodicPower(
    result.on.periodic_rms,
    result.off.periodic_rms,
  );
  result.periodic_power_difference = power;
  result.estimated_periodic_rms = motorEnabled ? rms : null;
  if (motorEnabled && power !== null && power < 0) result.reasons.push('on_power_below_off');
}

export function analyzePaired(s: DampingSession, readWindow: typeof sensorWindow): PairedAnalysis {
  const config = s.config,
    settings = config.periodic_analysis!,
    correctPower = settings.comparison_policy === 'matched_off_power_difference';
  const window = (sensor: SensorName, end: number): WindowData => {
    const start = end - 2000,
      raw = s.raw[sensor];
    const empty: PairedWindow = {
      start_ms: start,
      end_ms: end,
      sample_ids: [],
      status: 'pending',
      reasons: [],
      quality: null,
      ac_rms: null,
      axis_ac_rms: null,
      periodic_rms: null,
      axis_periodic_rms: null,
      residual_rms: null,
      explained_power_fraction: null,
    };
    if (s.session.actual_duration_ms < end)
      return {
        value: {
          ...empty,
          status: s.session.status === 'recording' ? 'pending' : 'invalid',
          reasons: s.session.status === 'recording' ? [] : ['incomplete_window'],
        },
        samples: [],
        fits: new Map(),
      };
    const access = s.device.sensors[sensor],
      available = access.available !== false && access.permission !== 'denied';
    const key = JSON.stringify([
      end,
      available,
      config.window_ms,
      config.min_samples_per_window,
      config.min_receive_span_ms,
      config.max_sensor_gap_ms,
      config.max_receive_gap_ms,
      config.min_observed_sensor_hz,
    ]);
    let records = cache.get(raw);
    if (!records) {
      records = new Map();
      cache.set(raw, records);
    }
    const previous = records.get(key);
    if (previous) return previous;
    const selected = raw.filter((r) => r.t_receive_ms >= start && r.t_receive_ms < end);
    const reading = readWindow(raw, end, config, available);
    const result: WindowData = {
      value: {
        ...empty,
        sample_ids: selected.map((r) => r.sample_id),
        status: reading.quality.valid ? 'valid' : 'invalid',
        reasons: reading.quality.reasons,
        quality: reading.quality,
        ac_rms: reading.stats?.ac ?? null,
        axis_ac_rms: reading.stats?.axes ?? null,
      },
      samples: reading.quality.valid ? (selected as Sample[]) : [],
      fits: new Map(),
    };
    records.set(key, result);
    return result;
  };
  const fit = (data: WindowData, frequency: number): Fit | null => {
    if (data.value.status !== 'valid' || frequency >= (data.value.quality?.sensor_rate_hz ?? 0) / 2)
      return null;
    const previous = data.fits.get(frequency);
    if (previous) return previous;
    const result = fitPeriodicComponent(data.samples, frequency);
    if (result) data.fits.set(frequency, result);
    return result;
  };
  const references = {} as PairedAnalysis['references'];
  for (const sensor of ['accelerometer', 'gyroscope'] as const) {
    const data = window(sensor, 7000);
    const reference: PairedAnalysis['references'][SensorName] = {
      frequency_hz: null,
      baseline_periodic_rms: null,
      source_start_ms: 5000,
      source_end_ms: 7000,
      search_range_hz: null,
      explained_power_fraction: null,
      status: data.value.status,
      reasons: [...data.value.reasons],
    };
    if (data.value.status === 'valid') {
      const min = settings.search_min_hz,
        max = Math.min(settings.search_max_hz, (data.value.quality?.sensor_rate_hz ?? 0) * 0.45);
      reference.search_range_hz = [min, max];
      let best: { frequency: number; fit: Fit } | null = null;
      const consider = (frequency: number) => {
        const result = fit(data, frequency);
        if (result && (!best || result.periodic_rms > best.fit.periodic_rms))
          best = { frequency, fit: result };
      };
      if (max >= min && (data.value.ac_rms ?? 0) > 0) {
        for (let f = min; f <= max + 1e-10; f += settings.search_step_hz)
          consider(Number(f.toFixed(8)));
        const coarse = best as { frequency: number; fit: Fit } | null;
        if (coarse)
          for (
            let f = Math.max(min, coarse.frequency - settings.search_step_hz);
            f <= Math.min(max, coarse.frequency + settings.search_step_hz) + 1e-10;
            f += settings.refine_step_hz
          )
            consider(Number(f.toFixed(8)));
      }
      const selected = best as { frequency: number; fit: Fit } | null;
      if (selected && selected.fit.periodic_rms > 0) {
        reference.frequency_hz = selected.frequency;
        reference.baseline_periodic_rms = selected.fit.periodic_rms;
        reference.explained_power_fraction = selected.fit.explained_power_fraction;
      } else {
        reference.status = 'invalid';
        reference.reasons.push(max < min ? 'frequency_range_unavailable' : 'zero_reference');
      }
    }
    references[sensor] = reference;
  }
  const measured = (sensor: SensorName, end: number): PairedWindow => {
    const data = window(sensor, end),
      frequency = references[sensor].frequency_hz;
    if (frequency === null) return { ...data.value };
    const result = fit(data, frequency);
    return result
      ? { ...data.value, ...result }
      : {
          ...data.value,
          reasons:
            data.value.status === 'valid'
              ? [...data.value.reasons, 'periodic_fit_unavailable']
              : data.value.reasons,
        };
  };
  const pairs = PAIRED_LEVELS.map((level, i) => {
    const sensors = {} as Record<SensorName, PairedSensorResult>;
    for (const sensor of ['accelerometer', 'gyroscope'] as const) {
      const off = measured(sensor, i * 7000 + 3000),
        on = measured(sensor, i * 7000 + 7000),
        baseline = references[sensor].baseline_periodic_rms;
      const difference =
        on.periodic_rms !== null && off.periodic_rms !== null
          ? on.periodic_rms - off.periodic_rms
          : null;
      const ratio =
        on.periodic_rms !== null && off.periodic_rms !== null && off.periodic_rms > 0
          ? on.periodic_rms / off.periodic_rms
          : null;
      sensors[sensor] = {
        off,
        on,
        periodic_difference: difference,
        on_off_ratio: ratio !== null && Number.isFinite(ratio) ? ratio : null,
        comparison:
          s.config.vibration_enabled === false
            ? 'motor_disabled'
            : difference !== null
              ? difference > 0
                ? 'on_higher'
                : difference < 0
                  ? 'on_lower'
                  : 'equal'
              : off.status === 'pending' || on.status === 'pending'
                ? 'pending'
                : 'unavailable',
        reduction_pct: correctPower ? null : relativeReduction(on.periodic_rms, baseline),
        reasons: [...new Set([...off.reasons, ...on.reasons, ...references[sensor].reasons])],
      };
      if (correctPower) estimatePair(sensors[sensor], config.vibration_enabled !== false);
    }
    return {
      pair_id: level.id,
      label: level.label,
      off_phase_id: `${level.id}_off`,
      on_phase_id: `${level.id}_on`,
      sensors,
    };
  });
  if (correctPower) {
    for (const sensor of ['accelerometer', 'gyroscope'] as const) {
      const contact = pairs[0].sensors[sensor],
        reference = references[sensor];
      const baseline = contact.estimated_periodic_rms ?? null;
      reference.baseline_estimated_periodic_rms = baseline;
      if (config.vibration_enabled === false) continue;
      if (contact.on.status !== 'pending' && (baseline === null || baseline === 0)) {
        reference.status = 'invalid';
        reference.reasons = [...new Set([...contact.reasons, 'corrected_reference_unavailable'])];
      }
      for (const pair of pairs) {
        const result = pair.sensors[sensor];
        result.reduction_pct = relativeReduction(result.estimated_periodic_rms ?? null, baseline);
        if (
          reference.status === 'invalid' &&
          !result.reasons.includes('corrected_reference_unavailable')
        )
          result.reasons.push('corrected_reference_unavailable');
      }
    }
  }
  return {
    method: settings.method,
    time_basis: 'session_receive_ms_with_native_sample_intervals',
    frequency_scope: 'observed_sensor_frequency_not_verified_motor_frequency',
    comparison_policy: settings.comparison_policy,
    references,
    pairs,
    release: {
      accelerometer: measured('accelerometer', 31000),
      gyroscope: measured('gyroscope', 31000),
    },
  };
}
