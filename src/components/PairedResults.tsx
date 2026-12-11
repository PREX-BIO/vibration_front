import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { ThemeColors } from '@/constants/theme';
import { nearestFrame, pairedResultAtTime } from '@/lib/dampingChart';
import type {
  Axis3,
  DampingSession,
  FeatureFrame,
  PairedSensorResult,
  SensorName,
} from '@/types/damping';

const number = (value: number | null, scale = 1) =>
  value === null ? '—' : Number((value * scale).toPrecision(4)).toString();
const percentage = (value: number | null) =>
  value === null ? '—' : `${value > 0 ? '+' : ''}${number(value)}%`;
const comparison: Record<PairedSensorResult['comparison'], string> = {
  pending: '구간 수집 중',
  on_higher: 'ON에서 증가',
  on_lower: 'ON에서 감소',
  equal: 'OFF/ON 변화 없음',
  unavailable: 'OFF/ON 비교 자료 부족',
  motor_disabled: '전체 진동 OFF 대조 기록',
};
const reasonLabels: Record<string, string> = {
  sensor_unavailable: '센서를 사용할 수 없음',
  insufficient_samples: '수집 표본 부족',
  short_receive_span: '수집 시간 부족',
  invalid_axis: '센서값 오류',
  invalid_sensor_timestamp: '센서 시각 누락·중복·역순',
  invalid_receive_time: '수신 시각 오류',
  sensor_gap: '센서 표본 간격 초과',
  receive_gap: '수신 간격 초과',
  low_sample_rate: '센서 수집 속도 부족',
  incomplete_window: '분석 구간 수집 미완료',
  frequency_range_unavailable: '수집 속도에 맞는 주파수 탐색 범위 없음',
  zero_reference: '기준 주기 성분이 0이라 감소율 계산 불가',
  periodic_fit_unavailable: '해당 주파수 성분 계산 불가',
  on_power_below_off: 'ON이 같은 힘의 OFF보다 작아 진동량 추정 불가',
  corrected_reference_unavailable: '가벼운 접촉의 보정값이 없거나 0이라 감소율 계산 불가',
};

function AxisTable({
  title,
  rows,
  colors,
}: {
  title: string;
  rows: { label: string; values: Axis3 | null; scale?: number }[];
  colors: ThemeColors;
}) {
  return (
    <View style={[styles.pair, { borderColor: colors.border }]}>
      <Text style={[styles.label, { color: colors.text }]}>{title}</Text>
      <View style={styles.row}>
        <View style={styles.axisLabel} />
        {['X', 'Y', 'Z'].map((axis) => (
          <Text key={axis} style={[styles.axisNumber, { color: colors.secondaryText }]}>
            {axis}
          </Text>
        ))}
      </View>
      {rows.map(({ label, values, scale }) => (
        <View key={label} style={styles.row}>
          <Text style={[styles.axisLabel, { color: colors.text }]}>{label}</Text>
          {[0, 1, 2].map((i) => (
            <Text key={i} style={[styles.axisNumber, { color: colors.text }]}>
              {number(values?.[i] ?? null, scale)}
            </Text>
          ))}
        </View>
      ))}
    </View>
  );
}

export function PairedResults({
  session,
  colors,
  cursor,
  onSelect,
}: {
  session: DampingSession;
  colors: ThemeColors;
  cursor?: FeatureFrame;
  onSelect?: (id: number) => void;
}) {
  const analysis = session.paired;
  const pair = pairedResultAtTime(
    session,
    cursor?.window_end_ms ?? session.session.actual_duration_ms,
  );
  if (!analysis || !pair) return null;
  const control = session.config.vibration_enabled === false;
  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text style={[styles.heading, { color: colors.text }]}>
        {control ? '진동 OFF · 대조 기록' : '단계별 최종 감쇠율 (%)'}
      </Text>
      <Text style={[styles.label, { color: colors.text }]}>{pair.label}</Text>
      {!control && (
        <>
          <View style={styles.row}>
            {(['accelerometer', 'gyroscope'] as const).map((sensor) => {
              const result = pair.sensors[sensor];
              const pending =
                result.on.status === 'pending' || analysis.references[sensor].status === 'pending';
              return (
                <View key={sensor} style={styles.metric}>
                  <Text style={[styles.small, { color: colors.secondaryText }]}>
                    {sensor === 'accelerometer' ? '가속도' : '각속도'} 감쇠율
                  </Text>
                  <Text
                    numberOfLines={1}
                    adjustsFontSizeToFit
                    style={[
                      styles.headline,
                      {
                        color:
                          sensor === 'accelerometer' ? colors.acceleration : colors.angularVelocity,
                      },
                    ]}
                  >
                    {pending ? '수집 중' : percentage(result.reduction_pct)}
                  </Text>
                  {!pending && result.reduction_pct === null && (
                    <Text style={[styles.small, { color: colors.danger }]}>
                      {result.reasons.length
                        ? result.reasons.map((reason) => reasonLabels[reason] ?? reason).join(' · ')
                        : '계산에 필요한 값이 없습니다.'}
                    </Text>
                  )}
                </View>
              );
            })}
          </View>
          <Text style={[styles.small, { color: colors.secondaryText }]}>
            가벼운 접촉 0% 기준 · 양수는 감소, 음수는 증가
          </Text>
        </>
      )}
      {(!control || onSelect) && (
        <View style={[styles.pair, { borderColor: colors.border }]}>
          <View style={styles.row}>
            <Text style={[styles.tableCell, { color: colors.secondaryText }]}>손 동작</Text>
            <Text style={[styles.tableNumber, { color: colors.acceleration }]}>
              {control ? '둘째 구간 mg' : '가속도'}
            </Text>
            <Text style={[styles.tableNumber, { color: colors.angularVelocity }]}>
              {control ? '둘째 구간 rad/s' : '각속도'}
            </Text>
          </View>
          {analysis.pairs.map((item) => (
            <Pressable
              key={item.pair_id}
              disabled={
                !onSelect ||
                item.sensors.accelerometer.on.end_ms > session.session.actual_duration_ms
              }
              accessibilityRole={onSelect ? 'button' : 'text'}
              accessibilityState={{ selected: pair.pair_id === item.pair_id }}
              onPress={() => {
                const frame = nearestFrame(session.features, item.sensors.accelerometer.on.end_ms);
                if (frame) onSelect?.(frame.frame_id);
              }}
              style={[
                styles.tableRow,
                {
                  backgroundColor:
                    pair.pair_id === item.pair_id ? colors.surfaceMuted : colors.surface,
                },
              ]}
            >
              <Text style={[styles.tableCell, { color: colors.text }]}>{item.label}</Text>
              {(['accelerometer', 'gyroscope'] as const).map((sensor) => (
                <Text
                  key={sensor}
                  style={[
                    styles.tableNumber,
                    {
                      color:
                        sensor === 'accelerometer' ? colors.acceleration : colors.angularVelocity,
                    },
                  ]}
                >
                  {item.sensors[sensor].on.status === 'pending'
                    ? '수집 중'
                    : control
                      ? number(
                          item.sensors[sensor].on.ac_rms,
                          sensor === 'accelerometer' ? 1000 : 1,
                        )
                      : percentage(item.sensors[sensor].reduction_pct)}
                </Text>
              ))}
            </Pressable>
          ))}
        </View>
      )}
      <Text style={[styles.small, { color: colors.secondaryText }]}>
        {control
          ? '진동을 끈 상태의 전체 변동입니다.'
          : `선택 단계 분석: OFF ${pair.sensors.accelerometer.off.start_ms / 1000}–${pair.sensors.accelerometer.off.end_ms / 1000}초 / ON ${pair.sensors.accelerometer.on.start_ms / 1000}–${pair.sensors.accelerometer.on.end_ms / 1000}초`}
      </Text>
      <Text style={[styles.body, { color: colors.text }]}>
        전체 변동 A {number(cursor?.accel.ac_rms_g ?? null, 1000)} mg · Ω{' '}
        {number(cursor?.gyro.ac_rms_rad_s ?? null)} rad/s
      </Text>
      <Text style={[styles.small, { color: colors.secondaryText }]}>
        {cursor
          ? `전체 변동 구간 ${cursor.window_start_ms / 1000}–${cursor.window_end_ms / 1000}초`
          : '최근 2초의 표본을 모으는 중입니다.'}
      </Text>
      <AxisTable
        title="축별 전체 변동 · AC RMS"
        colors={colors}
        rows={[
          { label: '가속도 (mg)', values: cursor?.accel.axis_ac_rms_g ?? null, scale: 1000 },
          { label: '각속도 (rad/s)', values: cursor?.gyro.axis_ac_rms_rad_s ?? null },
        ]}
      />
      {onSelect &&
        (['accelerometer', 'gyroscope'] as const).map((sensor) => {
          const { off, on } = pair.sensors[sensor];
          const scale = sensor === 'accelerometer' ? 1000 : 1;
          const first = control ? '첫 구간' : 'OFF';
          const second = control ? '둘째 구간' : 'ON';
          const contact = analysis.pairs[0].sensors[sensor].on;
          return (
            <AxisTable
              key={sensor}
              title={
                pair.label + ' · ' + (sensor === 'accelerometer' ? '가속도 (mg)' : '각속도 (rad/s)')
              }
              colors={colors}
              rows={[
                { label: first + ' 전체', values: off.axis_ac_rms, scale },
                { label: second + ' 전체', values: on.axis_ac_rms, scale },
                { label: first + ' 주기', values: off.axis_periodic_rms, scale },
                { label: second + ' 주기', values: on.axis_periodic_rms, scale },
                { label: '접촉 ' + second + ' 주기', values: contact.axis_periodic_rms, scale },
              ]}
            />
          );
        })}
      {onSelect && (
        <Text style={[styles.small, { color: colors.secondaryText }]}>
          전체는 축별 AC RMS, 주기는 센서별 접촉 기준 주파수에서 관측한 RMS입니다. 마지막 행은
          가벼운 접촉 단계의 비교값입니다.
        </Text>
      )}
    </View>
  );
}

export function PairedDetails({
  session,
  colors,
}: {
  session: DampingSession;
  colors: ThemeColors;
}) {
  const analysis = session.paired;
  if (!analysis) return null;
  const corrected = analysis.comparison_policy === 'matched_off_power_difference';
  const control = corrected && session.config.vibration_enabled === false;
  return (
    <View style={styles.group}>
      <Text style={[styles.heading, { color: colors.text }]}>같은 힘의 OFF / ON 비교</Text>
      <Text style={[styles.small, { color: colors.secondaryText }]}>
        {control
          ? '모두 진동을 끈 대조 기록입니다. 같은 힘을 유지한 두 구간의 떨림을 비교합니다.'
          : corrected
            ? '같은 힘의 OFF/ON으로 남은 진동 성분을 추정하고, 가벼운 접촉에서의 추정값과 비교합니다.'
            : '이전 분석 기록입니다. 감소율은 각 단계 ON과 가벼운 접촉 ON의 주기 성분을 비교한 값입니다.'}
      </Text>
      {(['accelerometer', 'gyroscope'] as const).map((sensor: SensorName) => {
        const reference = analysis.references[sensor],
          scale = sensor === 'accelerometer' ? 1000 : 1,
          unit = sensor === 'accelerometer' ? 'mg' : 'rad/s';
        return (
          <View
            key={sensor}
            style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
          >
            <Text
              style={[
                styles.heading,
                {
                  color: sensor === 'accelerometer' ? colors.acceleration : colors.angularVelocity,
                },
              ]}
            >
              {sensor === 'accelerometer' ? '가속도' : '각속도'} 주기 성분
            </Text>
            <Text style={[styles.small, { color: colors.secondaryText }]}>
              {reference.status === 'pending'
                ? '가벼운 접촉 ON 수집 중 · 7초에 기준 확정'
                : reference.frequency_hz === null
                  ? '기준 주파수 계산 불가'
                  : `고정 관측 주파수 ${number(reference.frequency_hz)} Hz`}
              {!control &&
                reference.frequency_hz !== null &&
                (corrected
                  ? ` · 보정 기준 ${number(reference.baseline_estimated_periodic_rms ?? null, scale)} ${unit}`
                  : ` · 기준 ON ${number(reference.baseline_periodic_rms, scale)} ${unit}`)}
            </Text>
            {analysis.pairs.map((pair) => {
              const result = pair.sensors[sensor];
              return (
                <View key={pair.pair_id} style={[styles.pair, { borderColor: colors.border }]}>
                  <View style={styles.row}>
                    <Text style={[styles.label, { color: colors.text }]}>{pair.label}</Text>
                    <Text style={[styles.value, { color: colors.primary }]}>
                      {control ? '대조 기록' : percentage(result.reduction_pct)}
                    </Text>
                  </View>
                  <Text style={[styles.small, { color: colors.secondaryText }]}>
                    {control ? '첫 구간' : '분석 OFF'} {result.off.start_ms / 1000}–
                    {result.off.end_ms / 1000}초 / {control ? '둘째 구간' : 'ON'}{' '}
                    {result.on.start_ms / 1000}–{result.on.end_ms / 1000}초
                  </Text>
                  <Text style={[styles.body, { color: colors.text }]}>
                    주기 성분 {control ? '첫 구간' : 'OFF'} {number(result.off.periodic_rms, scale)}{' '}
                    / {control ? '둘째 구간' : 'ON'} {number(result.on.periodic_rms, scale)} {unit}
                  </Text>
                  <Text style={[styles.body, { color: colors.text }]}>
                    {control ? '둘째 − 첫 구간' : 'ON − OFF'}{' '}
                    {result.periodic_difference !== null && result.periodic_difference > 0
                      ? '+'
                      : ''}
                    {number(result.periodic_difference, scale)} {unit} ·{' '}
                    {comparison[result.comparison]}
                  </Text>
                  {corrected && !control && (
                    <Text style={[styles.body, { color: colors.text }]}>
                      남은 진동 성분 추정값 {number(result.estimated_periodic_rms ?? null, scale)}{' '}
                      {unit}
                    </Text>
                  )}
                  <Text style={[styles.small, { color: colors.secondaryText }]}>
                    집은 상태 OFF 전체 변동 {number(result.off.ac_rms, scale)} {unit}
                  </Text>
                  {result.on.status === 'pending' && (
                    <Text style={[styles.small, { color: colors.secondaryText }]}>
                      {result.on.end_ms / 1000}초까지 같은 힘으로 유지하면 결과가 표시됩니다.
                    </Text>
                  )}
                  {result.reasons.length > 0 && result.on.status !== 'pending' && (
                    <Text style={[styles.small, { color: colors.danger }]}>
                      자료 확인 필요:{' '}
                      {result.reasons.map((reason) => reasonLabels[reason] ?? reason).join(' · ')}
                    </Text>
                  )}
                </View>
              );
            })}
            <Text style={[styles.small, { color: colors.secondaryText }]}>
              힘 풀기 기록 · 마지막 2초 전체 변동 {number(analysis.release[sensor].ac_rms, scale)}{' '}
              {unit}
            </Text>
          </View>
        );
      })}
      <Text style={[styles.small, { color: colors.secondaryText }]}>
        {control
          ? '표시 주파수는 센서에서 관찰된 값입니다.'
          : '양수는 가벼운 접촉 기준보다 감소, 음수는 증가입니다. 표시 주파수는 센서에서 관찰된 값입니다.'}
      </Text>
    </View>
  );
}
const styles = StyleSheet.create({
  group: { gap: 12 },
  card: { borderWidth: 1, borderRadius: 18, padding: 16, gap: 8 },
  pair: { borderTopWidth: 1, paddingTop: 12, marginTop: 4, gap: 5 },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  heading: { fontSize: 18, fontWeight: '700' },
  label: { fontSize: 16, fontWeight: '600' },
  value: { fontSize: 23, fontWeight: '700' },
  headline: { fontSize: 34, fontWeight: '700', marginVertical: 4 },
  metric: { flex: 1, alignSelf: 'flex-start' },
  tableRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 8,
    paddingVertical: 10,
  },
  tableCell: { flex: 1.2, fontSize: 13, paddingLeft: 4 },
  axisLabel: { flex: 1.7, fontSize: 13 },
  axisNumber: { flex: 1, fontSize: 13, textAlign: 'right', fontVariant: ['tabular-nums'] },
  tableNumber: { flex: 1, fontSize: 15, fontWeight: '600', textAlign: 'right', paddingRight: 4 },
  body: { fontSize: 14, lineHeight: 21 },
  small: { fontSize: 12, lineHeight: 18 },
});
