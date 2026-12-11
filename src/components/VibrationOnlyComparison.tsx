import { StyleSheet, Text, View } from 'react-native';
import type { ThemeColors } from '@/constants/theme';
import type { DampingSession } from '@/types/damping';

export function VibrationOnlyComparison({
  session,
  colors,
}: {
  session: DampingSession;
  colors: ThemeColors;
}) {
  const comparison = session.vibration_only_comparison;
  if (!comparison) return null;
  return (
    <View style={styles.group}>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>
        ON · OFF 축별 비교
      </Text>
      <Text style={{ color: colors.secondaryText }}>
        각 10초 구간 안에 들어오는 유효한 2초 창의 AC RMS 중앙값입니다. 차이가 양수이면 진동 ON에서
        더 크게 흔들린 축입니다.
      </Text>
      {(['accelerometer', 'gyroscope'] as const).map((sensor) => {
        const accel = sensor === 'accelerometer';
        const stats = comparison[sensor];
        const scale = accel ? 1000 : 1;
        return (
          <View
            key={sensor}
            style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <Text
              style={[
                styles.sensor,
                { color: accel ? colors.acceleration : colors.angularVelocity },
              ]}
            >
              {accel ? '가속도 (mg)' : '각속도 (rad/s)'}
            </Text>
            <View style={styles.row}>
              <Text style={[styles.axis, { color: colors.secondaryText }]}>축</Text>
              {['ON', 'OFF', 'ON − OFF'].map((label) => (
                <Text key={label} style={[styles.cell, { color: colors.secondaryText }]}>
                  {label}
                </Text>
              ))}
            </View>
            {['X', 'Y', 'Z'].map((axis, i) => (
              <View key={axis} style={[styles.row, styles.dataRow, { borderColor: colors.border }]}>
                <Text style={[styles.axis, { color: colors.text }]}>{axis}</Text>
                {(['on', 'off', 'difference_on_minus_off'] as const).map((key) => {
                  const value = stats[key]?.[i];
                  return (
                    <Text key={key} style={[styles.cell, { color: colors.text }]}>
                      {value == null
                        ? '—'
                        : (key === 'difference_on_minus_off' && value > 0 ? '+' : '') +
                          Number((value * scale).toPrecision(4))}
                    </Text>
                  );
                })}
              </View>
            ))}
          </View>
        );
      })}
      {Object.values(comparison).some((s) => !s.on || !s.off) && (
        <Text style={{ color: colors.secondaryText }}>
          — 표시는 해당 구간이 미완료이거나 비교할 수 있는 센서 기록이 부족하다는 뜻입니다.
        </Text>
      )}
    </View>
  );
}
const styles = StyleSheet.create({
  group: { gap: 10 },
  heading: { fontSize: 20, fontWeight: '700' },
  sensor: { fontSize: 16, fontWeight: '600' },
  card: { gap: 8, padding: 12, borderRadius: 8, borderWidth: 1 },
  row: { flexDirection: 'row', alignItems: 'center' },
  dataRow: { borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 6 },
  axis: { width: 26, fontWeight: '600' },
  cell: { flex: 1, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
