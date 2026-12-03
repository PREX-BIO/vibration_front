import type { DampingSession, FeatureFrame, SensorName } from '../types/damping';
import { vibrationIntervals } from '../config/dampingProtocol';
import { displayedReduction, usesBackgroundCorrection } from './dampingSignal';

export type PairedReductionMark = { startMs: number; endMs: number; value: number | null };
export type PlotPoint = { t: number; value: number | null; context: FeatureFrame['context'] };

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
  const segments: { path: string; context: FeatureFrame['context'] }[] = [];
  let path = '',
    context: FeatureFrame['context'] = 'steady',
    previous: PlotPoint | null = null;
  const flush = () => {
    if (path) segments.push({ path, context });
    path = '';
  };
  for (const point of points) {
    if (point.value === null || !Number.isFinite(point.value)) {
      flush();
      previous = null;
      continue;
    }
    if (previous && (point.t - previous.t > maxGap + 1e-6 || point.context !== context)) {
      flush();
      // A style boundary is continuous data; missing data is never bridged.
      if (point.t - previous.t <= maxGap + 1e-6)
        path = `M${x(previous.t).toFixed(2)} ${y(previous.value!).toFixed(2)}`;
    }
    context = point.context;
    path += `${path ? ' L' : 'M'}${x(point.t).toFixed(2)} ${y(point.value).toFixed(2)}`;
    previous = point;
  }
  flush();
  return segments;
}
