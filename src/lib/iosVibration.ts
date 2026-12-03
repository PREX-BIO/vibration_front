import type { IOSHapticPattern, IOSVibrationPreference } from '../types/damping';

export const DEFAULT_IOS_VIBRATION_PREFERENCE: IOSVibrationPreference = 'standard';
export const IOS_WAVEFORM_SEGMENT_MS = 8000;
export function buildPairedIOSHapticPattern(): IOSHapticPattern {
  return {
    mode: 'paired',
    events: [0, 7000, 14000, 21000].map((relative_time_ms) => ({
      relative_time_ms,
      duration_ms: 4000,
    })),
  };
}

export function resolveIOSVibrationPreference(value: unknown): IOSVibrationPreference {
  return value === 'waveform_once' ? value : DEFAULT_IOS_VIBRATION_PREFERENCE;
}

export function buildIOSHapticPattern(
  mode: IOSVibrationPreference,
  durationMs: number,
): IOSHapticPattern {
  if (
    (mode !== 'standard' && mode !== 'waveform_once') ||
    !Number.isFinite(durationMs) ||
    durationMs <= 0 ||
    durationMs > 25000
  )
    throw new Error('Invalid iOS haptic pattern');
  const events: IOSHapticPattern['events'] = [];
  for (let start = 0; start < durationMs;) {
    const duration =
      mode === 'waveform_once' ? Math.min(IOS_WAVEFORM_SEGMENT_MS, durationMs - start) : durationMs;
    events.push({ relative_time_ms: start, duration_ms: duration });
    start += duration;
  }
  return { mode, events };
}

/** Check imported JSON/native receipts without relying on object key order. */
export function matchesIOSHapticPattern(value: unknown, expected: IOSHapticPattern): boolean {
  if (!value || typeof value !== 'object') return false;
  const pattern = value as Partial<IOSHapticPattern>;
  return (
    pattern.mode === expected.mode &&
    Array.isArray(pattern.events) &&
    pattern.events.length === expected.events.length &&
    pattern.events.every(
      (event, i) =>
        event != null &&
        event.relative_time_ms === expected.events[i].relative_time_ms &&
        event.duration_ms === expected.events[i].duration_ms,
    )
  );
}
