import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import type { ThemeColors } from '@/constants/theme';
import { motionAxisPoints, type MotionAxis, type MotionChartMode } from '@/lib/dampingChart';
import type { DampingSession, SensorName } from '@/types/damping';
import { ActionButton } from './ActionButton';
import { TimePlot } from './DampingCharts';

type ChartProps = {
  session: DampingSession;
  colors: ThemeColors;
  selectedMs: number | null;
  onSelect?: (ms: number) => void;
};
const axes = ['X', 'Y', 'Z'] as const;
const liveSpanMs = 3000;

function SensorPlot({
  session,
  colors,
  selectedMs,
  onSelect,
  sensor,
  mode,
}: ChartProps & { sensor: SensorName; mode: MotionChartMode }) {
  const gyro = sensor === 'gyroscope';
  const [axis, setAxis] = useState<MotionAxis>(gyro ? 2 : 0);
  const raw = mode === 'raw';
  const elapsed = session.session.actual_duration_ms;
  const live = session.session.status === 'recording';
  const rolling = raw && live;
  const start = rolling ? Math.max(0, elapsed - liveSpanMs) : 0;
  const end = rolling
    ? start + liveSpanMs
    : live
      ? session.session.planned_duration_ms
      : Math.max(1, elapsed);
  const points = motionAxisPoints(session, sensor, axis, mode, start);
  const unit = gyro ? 'rad/s' : raw ? 'g' : 'mg';
  const title = gyro ? '각속도' : '가속도';
  const gap = raw ? session.config.max_receive_gap_ms : session.config.hop_ms;
  const tick = gyro
    ? session.config.requested_gyro_interval_ms
    : session.config.requested_accel_interval_ms;
  const target = live ? elapsed : selectedMs;
  const closest =
    target == null
      ? points.at(-1)
      : points.reduce<(typeof points)[number] | undefined>(
          (best, p) =>
            best == null || Math.abs(p.t - target) < Math.abs(best.t - target) ? p : best,
          undefined,
        );
  const point =
    closest && (target == null || Math.abs(closest.t - target) <= gap) ? closest : undefined;
  const frame = !raw && point && session.features.find((f) => f.window_end_ms === point.t);
  const cursor = point?.t ?? target ?? undefined;
  const readout = point?.value == null ? '—' : Number(point.value.toPrecision(5)).toString();
  let timeLabel = cursor == null ? '' : (cursor / 1000).toFixed(3) + '초';
  if (frame)
    timeLabel =
      (frame.window_start_ms / 1000).toFixed(1) +
      '–' +
      (frame.window_end_ms / 1000).toFixed(1) +
      '초';
  return (
    <View style={styles.group} accessibilityLabel={title + ' 그래프'}>
      <View style={styles.headingRow}>
        <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>
          {title}
        </Text>
        <View style={styles.row} accessibilityLabel={title + ' 표시 축'}>
          {([0, 1, 2] as const).map((index) => (
            <ActionButton
              key={index}
              title={axes[index] + '축'}
              colors={colors}
              variant="secondary"
              selected={index === axis}
              onPress={() => setAxis(index)}
            />
          ))}
        </View>
      </View>
      <TimePlot
        title={axes[axis] + '축 ' + (raw ? '원본' : 'AC RMS') + ' (' + unit + ')'}
        session={session}
        colors={colors}
        lineColor={gyro ? colors.angularVelocity : colors.acceleration}
        points={points}
        timeRange={[start, end]}
        raw={raw}
        fitValues={raw}
        cursor={frame || undefined}
        cursorMs={cursor}
        seekStepMs={raw ? tick : session.config.hop_ms}
        onSelect={onSelect}
        maxGap={gap}
      />
      <Text style={[styles.readout, { color: colors.text }]}>
        {timeLabel}
        {'　' + axes[axis] + '　' + readout + ' ' + unit}
      </Text>
    </View>
  );
}

export function MotionSensorCharts(props: ChartProps) {
  const [mode, setMode] = useState<MotionChartMode>('raw');
  const { colors, session } = props;
  const live = session.session.status === 'recording';
  return (
    <View style={styles.group}>
      <View style={styles.row} accessibilityLabel="그래프 종류">
        {(['raw', 'rms'] as const).map((choice) => (
          <ActionButton
            key={choice}
            title={choice === 'raw' ? '원본' : 'AC RMS'}
            colors={colors}
            variant="secondary"
            selected={mode === choice}
            onPress={() => setMode(choice)}
          />
        ))}
      </View>
      <Text style={{ color: colors.secondaryText }}>
        {mode === 'raw'
          ? (live ? '최근 3초' : '전체 기록') +
            ' · 두 센서의 부호 있는 원본값입니다. 가속도에는 중력이 포함됩니다.'
          : session.config.window_ms / 1000 +
            '초 동안 각 축이 자기 평균에서 벗어난 크기입니다. ' +
            session.config.hop_ms / 1000 +
            '초 간격으로 표시합니다.'}
        {live ? '' : ' 그래프를 눌러 같은 시각의 두 센서 값을 확인하세요.'}
      </Text>
      <SensorPlot {...props} mode={mode} sensor="accelerometer" />
      <SensorPlot {...props} mode={mode} sensor="gyroscope" />
    </View>
  );
}

const styles = StyleSheet.create({
  group: { gap: 10 },
  heading: { fontSize: 18, fontWeight: '600' },
  headingRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  readout: { fontVariant: ['tabular-nums'] },
});
