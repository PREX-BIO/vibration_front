import type { Axis3, DampingConfig, SensorQuality, SensorSample } from '../types/damping';
import { fitPeriodicComponent } from './pairedSignal';

export function axisComponents<Bin>(
  { samples, quality }: { samples: SensorSample[]; quality: SensorQuality },
  grid: NonNullable<DampingConfig['component_analysis']>,
  includeSpectrum: boolean,
  makeBin: (hz: number, rms: Axis3) => Bin,
) {
  if (!quality.valid || !quality.sensor_rate_hz) return { peakToPeak: null, spectrum: null };
  const axes = ['x', 'y', 'z'] as const;
  const peakToPeak = axes.map((axis) => {
    const values = samples.map((s) => s[axis]!);
    return Math.max(...values) - Math.min(...values);
  }) as Axis3;
  if (!includeSpectrum) return { peakToPeak };

  const series = samples as (SensorSample & {
    x: number;
    y: number;
    z: number;
    sensor_timestamp_s: number;
  })[];
  const span = series[series.length - 1].sensor_timestamp_s - series[0].sensor_timestamp_s;
  const nyquist = Math.min(quality.sensor_rate_hz, (series.length - 1) / span) / 2;
  const spectrum: Bin[] = [];
  for (let hz = grid.start_hz; hz <= grid.max_hz && hz < nyquist; hz += grid.step_hz) {
    const fit = fitPeriodicComponent(series, hz);
    if (fit) spectrum.push(makeBin(hz, fit.axis_periodic_rms));
  }
  return { peakToPeak, spectrum };
}
