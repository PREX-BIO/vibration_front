import { StyleSheet, Text, View } from 'react-native';
import { phaseLabel } from '@/config/dampingProtocol';
import type { ThemeColors } from '@/constants/theme';
import { gripPhaseBands } from '@/lib/dampingChart';
import type { DampingSession } from '@/types/damping';

export function GyroZResults({
  session,
  colors,
}: {
  session: DampingSession;
  colors: ThemeColors;
}) {
  const summary = session.gyro_z_damping;
  if (!summary) return null;
  const referenceLabel =
    session.config.reference_phase_id === 'untouched' ? '무접촉' : '진동 ON 단순 접촉';
  const intervals = gripPhaseBands(session);
  return (
    <View style={styles.group}>
      <Text accessibilityRole="header" style={[styles.heading, { color: colors.text }]}>
        Z축 각속도 감쇠율
      </Text>
      <Text style={{ color: colors.secondaryText }}>
        {referenceLabel} 기준과 각 단계의 AC RMS를 비교합니다. 양수는 감소, 음수는 증가입니다.
      </Text>
      <View style={styles.row}>
        <Text style={[styles.label, { color: colors.secondaryText }]}>단계</Text>
        <Text style={[styles.number, { color: colors.secondaryText }]}>AC RMS (rad/s)</Text>
        <Text style={[styles.number, { color: colors.secondaryText }]}>감쇠율 (%)</Text>
      </View>
      {summary.phases.map((row, i) => {
        const interval = intervals.find((b) => b.id === row.phase_id);
        return (
          <View style={styles.row} key={row.phase_id}>
            <View style={styles.label}>
              <Text style={{ color: colors.text }}>{phaseLabel(session.phases[i])}</Text>
              {interval && (
                <Text style={{ color: colors.secondaryText, fontSize: 12 }}>
                  {(interval.start / 1000).toFixed(1)}–{(interval.end / 1000).toFixed(1)}초
                </Text>
              )}
            </View>
            <Text style={[styles.number, { color: colors.text }]}>
              {row.ac_rms_rad_s.median?.toPrecision(4) ?? '—'}
            </Text>
            <Text style={[styles.number, { color: colors.angularVelocity }]}>
              {row.reduction_pct?.toFixed(1) ?? '—'}
            </Text>
          </View>
        );
      })}
      <Text style={{ color: colors.secondaryText }}>
        {session.session.status === 'recording'
          ? '각 단계가 끝나면 결과가 표시됩니다.'
          : !summary.reference_ac_rms_rad_s
            ? referenceLabel +
              ' 기준이 0이거나 유효한 기준 구간이 부족해 감쇠율을 계산할 수 없습니다.'
            : '진동 ON 단계는 첫 1초를 제외한 2초 창의 중앙값입니다. 미완료 또는 유효 창이 부족한 단계는 —로 표시합니다.'}
      </Text>
    </View>
  );
}
const styles = StyleSheet.create({
  group: { gap: 10 },
  heading: { fontSize: 19, fontWeight: '600' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  label: { flex: 1 },
  number: { flex: 1.3, textAlign: 'right', fontVariant: ['tabular-nums'] },
});
