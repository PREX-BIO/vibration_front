import type { DampingSession, FeatureFrame, SensorName } from '../types/damping';
import { isGyroZProtocol, phaseLabel, vibrationIntervals } from '../config/dampingProtocol';
import { displayedReduction, usesBackgroundCorrection } from './dampingSignal';

export type PairedReductionMark = { startMs: number; endMs: number; value: number | null };
export type PlotPoint = {
  t: number;
  value: number | null;
  context: FeatureFrame['context'];
  breakBefore?: boolean;
};
export type MotionChartMode = 'raw' | 'rms';
export type MotionAxis = 0 | 1 | 2;

export function motionAxisPoints(
  session: DampingSession,
  sensor: SensorName,
  axis: MotionAxis,
  mode: MotionChartMode,
  startMs = 0,
): PlotPoint[] {
  if (mode === 'rms') {
    return session.features.map((frame) => {
      const g = frame.accel.axis_ac_rms_g?.[axis];
      const value =
        sensor === 'gyroscope' ? frame.gyro.axis_ac_rms_rad_s?.[axis] : g == null ? null : g * 1000;
      return { t: frame.window_end_ms, value: value ?? null, context: frame.context };
    });
  }
  const key = (['x', 'y', 'z'] as const)[axis];
  const samples = session.raw[sensor];
  const points: PlotPoint[] = [];
  for (let i = 0; i < samples.length; i++) {
    const sample = samples[i];
    if (sample.t_receive_ms < startMs) continue;
    const stamp = sample.sensor_timestamp_s;
    const previous = samples[i - 1]?.sensor_timestamp_s;
    points.push({
      t: sample.t_receive_ms,
      value: sample[key],
      context: 'steady',
      breakBefore:
        i > 0 &&
        (previous == null ||
          stamp == null ||
          stamp <= previous ||
          (stamp - previous) * 1000 > session.config.max_sensor_gap_ms + 1e-6),
    });
  }
  return points;
}

export function gripPhaseBands(session: DampingSession) {
  if (!isGyroZProtocol(session.config)) return [];
  const elapsed = session.session.actual_duration_ms;
  return session.phases.flatMap((phase) => {
    const start = phase.actual_start_ms;
    const end = Math.min(phase.actual_end_ms ?? elapsed, elapsed);
    return start !== null && start < end
      ? [{ id: phase.phase_id, label: phaseLabel(phase), start, end }]
      : [];
  });
}

export function gripWindowLabel(session: DampingSession, frame: FeatureFrame) {
  return gripPhaseBands(session)
    .filter((band) => band.start < frame.window_end_ms && frame.window_start_ms < band.end)
    .map((band) => band.label)
    .join(' → ');
}

/** Color only elapsed recording time, using the same commands as the vibration timeline. */
export function vibrationPlotBands(session: DampingSession) {
  const end = session.session.actual_duration_ms;
  const bands: { start: number; end: number; on: boolean }[] = [];
  let position = 0;
  for (const interval of vibrationIntervals(session)) {
    const start = Math.max(position, interval.on);
    const stop = Math.min(end, interval.off);
    if (stop <= start) continue;
    if (start > position) bands.push({ start: position, end: start, on: false });
    bands.push({ start, end: stop, on: true });
    position = stop;
  }
  if (position < end) bands.push({ start: position, end, on: false });
  return bands;
}

/** One measured result per OFF/ON pair; never invent values between pairs. */
export function pairedReductionMarks(
  session: DampingSession,
  sensor: SensorName,
): PairedReductionMark[] {
  return (session.paired?.pairs ?? []).map(({ sensors }) => {
    const { on, reduction_pct } = sensors[sensor];
    return { startMs: on.start_ms, endMs: on.end_ms, value: reduction_pct };
  });
}
export function pairedResultAtTime(session: DampingSession, time: number) {
  const pairs = session.paired?.pairs ?? [];
  return pairs.find((pair) => time <= pair.sensors.accelerometer.on.end_ms) ?? pairs.at(-1);
}

export function reductionPlotPoints(session: DampingSession): PlotPoint[] {
  return session.features.map((frame) => {
    const value = displayedReduction(session, frame);
    const referenceOnly =
      usesBackgroundCorrection(session) &&
      value !== null &&
      frame.background_corrected?.reduction_pct == null;
    return {
      t: frame.window_end_ms,
      value,
      // Reuse the dashed style for calculable observations excluded from comparison.
      // Only plot style changes; the recorded window context stays untouched.
      context: referenceOnly && frame.context === 'steady' ? 'phase_transition' : frame.context,
    };
  });
}
export function nearestFrame(frames: FeatureFrame[], ms: number): FeatureFrame | undefined {
  return frames.reduce<FeatureFrame | undefined>(
    (best, f) =>
      !best || Math.abs(f.window_end_ms - ms) < Math.abs(best.window_end_ms - ms) ? f : best,
    undefined,
  );
}
export function plotSegments(
  points: PlotPoint[],
  x: (n: number) => number,
  y: (n: number) => number,
  maxGap: number,
) {
  const segments: { path: string; context: FeatureFrame['context']; single?: PlotPoint }[] = [];
  let path = '',
    context: FeatureFrame['context'] = 'steady',
    previous: PlotPoint | null = null;
  const flush = () => {
    if (path)
      segments.push({
        path,
        context,
        single: path.includes(' L') ? undefined : (previous ?? undefined),
      });
    path = '';
  };
  for (const point of points) {
    if (point.value === null || !Number.isFinite(point.value)) {
      flush();
      previous = null;
      continue;
    }
    if (
      previous &&
      (point.breakBefore || point.t - previous.t > maxGap + 1e-6 || point.context !== context)
    ) {
      flush();
      // A style boundary is continuous data; missing data is never bridged.
      if (!point.breakBefore && point.t - previous.t <= maxGap + 1e-6)
        path = `M${x(previous.t).toFixed(2)} ${y(previous.value!).toFixed(2)}`;
    }
    context = point.context;
    path += `${path ? ' L' : 'M'}${x(point.t).toFixed(2)} ${y(point.value).toFixed(2)}`;
    previous = point;
  }
  flush();
  return segments;
}
