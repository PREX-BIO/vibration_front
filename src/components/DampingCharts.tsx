import { useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { ActionButton } from './ActionButton';
import { phaseLabel, vibrationIntervals, isPairedProtocol } from '@/config/dampingProtocol';
import type { ThemeColors } from '@/constants/theme';
import {
  gripPhaseBands,
  nearestFrame,
  pairedReductionMarks,
  plotSegments,
  reductionPlotPoints,
  vibrationPlotBands,
  type PairedReductionMark,
  type PlotPoint,
} from '@/lib/dampingChart';
import {
  displayedAcceleration,
  displayedBaseline,
  usesBackgroundCorrection,
} from '@/lib/dampingSignal';
import type { DampingSession, FeatureFrame, SensorName } from '@/types/damping';

export function TimePlot({
  title,
  points,
  session,
  colors,
  cursor,
  cursorMs = cursor?.window_end_ms,
  seekStepMs = session.config.hop_ms,
  reference,
  referenceLabel = '고정 기준 A₀',
  onSelect,
  maxGap = 100,
  raw = false,
  timeRange,
  fitValues = false,
  lineColor = colors.primary,
  markers,
  stageTicks,
}: {
  title: string;
  points: PlotPoint[];
  session: DampingSession;
  colors: ThemeColors;
  cursor?: FeatureFrame;
  cursorMs?: number;
  seekStepMs?: number;
  reference?: number | null;
  referenceLabel?: string;
  onSelect?: (ms: number) => void;
  maxGap?: number;
  raw?: boolean;
  timeRange?: readonly [number, number];
  fitValues?: boolean;
  lineColor?: string;
  markers?: PairedReductionMark[];
  stageTicks?: { time: number; label: string }[];
}) {
  const [width, setWidth] = useState(342);
  const duration = Math.max(
    session.session.planned_duration_ms,
    session.session.actual_duration_ms,
    1,
  );
  const gripBands = gripPhaseBands(session);
  const left = 52,
    right = 350,
    top = gripBands.length ? 43 : 30,
    bottom = 138;
  const [startMs, endMs] = timeRange ?? [0, duration];
  const clampTime = (t: number) => Math.max(startMs, Math.min(endMs, t));
  const x = (t: number) => left + ((t - startMs) / (endMs - startMs)) * (right - left);
  const bands = vibrationPlotBands(session);
  const seconds = (ms: number) => Number((ms / 1000).toFixed(1));
  const ranges = bands
    .filter((band) => band.on)
    .map((band) => `${seconds(band.start)}–${seconds(band.end)}초`);
  const motorDescription = ranges.length
    ? `진동 ON ${ranges.join(', ')}. 나머지 기록 구간은 OFF.`
    : bands.length
      ? '기록 구간 전체 진동 OFF.'
      : '';
  let min = Infinity,
    max = -Infinity;
  for (const p of [...points, ...(markers ?? [])]) {
    if (p.value !== null && Number.isFinite(p.value)) {
      min = Math.min(min, p.value);
      max = Math.max(max, p.value);
    }
  }
  if (reference != null) {
    min = Math.min(min, reference);
    max = Math.max(max, reference);
  }
  const hasValues = Number.isFinite(min);
  let low = fitValues && hasValues ? min : Math.min(0, min);
  let high = fitValues && hasValues ? max : Math.max(0, max);
  const span = high - low || (fitValues ? Math.abs(low) * 0.01 || 0.001 : 1);
  if (fitValues || low < 0) low -= span * 0.08;
  high += span * 0.08;
  const tickDecimals = fitValues
    ? Math.min(8, Math.max(0, Math.ceil(-Math.log10((high - low) / 2)) + 1))
    : undefined;
  const y = (n: number) => bottom - ((n - low) / (high - low)) * (bottom - top);
  const segments = plotSegments(points, x, y, maxGap);
  const select = (locationX: number) => {
    // SVG centers the viewBox when the device and plot aspect ratios differ.
    const scale = Math.min(width / 366, 178 / 170);
    if (scale <= 0) return;
    const svgX = (locationX - (width - 366 * scale) / 2) / scale;
    onSelect?.(clampTime(startMs + ((svgX - left) / (right - left)) * (endMs - startMs)));
  };
  const selectedMark =
    cursor &&
    markers?.find(
      (mark) =>
        mark.startMs <= (gripBands.length ? cursor.window_start_ms : cursor.window_end_ms) &&
        cursor.window_end_ms <= mark.endMs,
    );
  const boundaries = [...bands.map((band) => band.start), duration];
  const showSwitchTimes =
    session.session.status === 'completed' &&
    bands.length > 1 &&
    boundaries.every((t, i) => i === 0 || x(t) - x(boundaries[i - 1]) >= 25);
  const tickTimes =
    showSwitchTimes && !timeRange
      ? boundaries
      : [0, 0.25, 0.5, 0.75, 1].map((fraction) => startMs + fraction * (endMs - startMs));
  const ticks = stageTicks ?? tickTimes.map((time) => ({ time, label: `${seconds(time)}초` }));
  return (
    <View style={[styles.plot, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text style={[styles.label, { color: lineColor }]}>{title}</Text>
      <View
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => !!onSelect}
        onMoveShouldSetResponder={() => !!onSelect}
        onResponderGrant={(e) => select(e.nativeEvent.locationX)}
        onResponderMove={(e) => select(e.nativeEvent.locationX)}
        accessibilityRole={onSelect ? 'adjustable' : 'image'}
        accessibilityLabel={`${title}. ${motorDescription} ${gripBands.map((b) => b.label + ' ' + seconds(b.start) + '–' + seconds(b.end) + '초').join(', ')} ${onSelect ? '누르거나 드래그해 같은 시간창을 선택합니다.' : '시간에 따른 관측값.'}`}
        accessibilityActions={
          onSelect
            ? [
                { name: 'increment', label: '다음 창' },
                { name: 'decrement', label: '이전 창' },
              ]
            : undefined
        }
        onAccessibilityAction={(e) =>
          onSelect?.(
            clampTime(
              (cursorMs ?? startMs) +
                (e.nativeEvent.actionName === 'increment' ? seekStepMs : -seekStepMs),
            ),
          )
        }
      >
        <Svg width="100%" height={178} viewBox="0 0 366 170" pointerEvents="none">
          {bands.map((band) => {
            const startX = x(clampTime(band.start)),
              bandWidth = x(clampTime(band.end)) - startX;
            if (bandWidth <= 0) return null;
            return (
              <G key={band.start}>
                <Rect
                  x={startX}
                  y={2}
                  width={bandWidth}
                  height={gripBands.length ? 15 : bottom - 2}
                  fill={band.on ? colors.vibrationOnBackground : colors.surfaceMuted}
                />
                <Line
                  x1={startX}
                  x2={startX}
                  y1={2}
                  y2={bottom}
                  stroke={colors.border}
                  strokeWidth={0.8}
                />
                {bandWidth >= 23 && (
                  <SvgText
                    x={startX + bandWidth / 2}
                    y={14}
                    textAnchor="middle"
                    fontSize={10}
                    fontWeight="bold"
                    fill={band.on ? colors.primary : colors.secondaryText}
                  >
                    {band.on ? 'ON' : 'OFF'}
                  </SvgText>
                )}
              </G>
            );
          })}
          {gripBands.map((band, i) => {
            const start = x(clampTime(band.start));
            const width = x(clampTime(band.end)) - start;
            if (width <= 0) return null;
            return (
              <G key={band.id}>
                <Rect
                  x={start}
                  y={18}
                  width={width}
                  height={bottom - 18}
                  fill={i % 2 ? colors.accentSoft : colors.surfaceMuted}
                />
                <Line
                  x1={start}
                  x2={start}
                  y1={18}
                  y2={bottom}
                  stroke={colors.secondaryText}
                  strokeDasharray="3 3"
                />
                {width >= 30 && (
                  <SvgText
                    x={start + width / 2}
                    y={32}
                    textAnchor="middle"
                    fontSize={width < 34 ? 9 : 11}
                    fontWeight="bold"
                    fill={colors.text}
                  >
                    {band.label}
                  </SvgText>
                )}
              </G>
            );
          })}
          {[low, (low + high) / 2, high].map((tick, i) => (
            <ViewTick
              key={i}
              value={tick}
              decimals={tickDecimals}
              x={left}
              y={y(tick)}
              colors={colors}
            />
          ))}
          {low < 0 && high > 0 && (
            <SvgText
              x={left - 5}
              y={y(0) + 3}
              fill={colors.secondaryText}
              fontSize={11}
              textAnchor="end"
            >
              0
            </SvgText>
          )}
          {low <= 0 && high >= 0 && (
            <Line
              x1={left}
              x2={right}
              y1={y(0)}
              y2={y(0)}
              stroke={colors.secondaryText}
              strokeWidth={0.8}
            />
          )}
          {reference != null && (
            <>
              <Line
                x1={left}
                x2={right}
                y1={y(reference)}
                y2={y(reference)}
                stroke={colors.danger}
                strokeDasharray="4 3"
              />
              <SvgText
                x={right}
                y={Math.max(26, y(reference) - 4)}
                fill={colors.danger}
                textAnchor="end"
                fontSize={11}
              >
                {referenceLabel}
              </SvgText>
            </>
          )}
          {cursor && (
            <Rect
              x={x(cursor.window_start_ms)}
              y={top}
              width={x(cursor.window_end_ms) - x(cursor.window_start_ms)}
              height={bottom - top}
              fill={colors.primary}
              opacity={0.1}
            />
          )}
          {segments.map((segment, i) =>
            segment.single && segment.single.value !== null ? (
              <Circle
                key={i}
                cx={x(segment.single.t)}
                cy={y(segment.single.value)}
                r={2}
                fill={lineColor}
              />
            ) : (
              <Path
                key={i}
                d={segment.path}
                fill="none"
                stroke={segment.context === 'motor_off' && !raw ? colors.secondaryText : lineColor}
                strokeWidth={2}
                strokeDasharray={
                  !raw && ['phase_transition', 'motor_settle'].includes(segment.context)
                    ? '4 3'
                    : undefined
                }
              />
            ),
          )}
          <Line
            x1={x(clampTime(cursorMs ?? session.session.actual_duration_ms))}
            x2={x(clampTime(cursorMs ?? session.session.actual_duration_ms))}
            y1={top}
            y2={bottom}
            stroke={colors.danger}
            strokeWidth={1}
          />
          {markers?.map((point) =>
            point.value !== null && Number.isFinite(point.value) ? (
              <G key={point.endMs}>
                <Line
                  x1={x(point.startMs)}
                  x2={x(point.endMs)}
                  y1={y(point.value)}
                  y2={y(point.value)}
                  stroke={lineColor}
                  strokeWidth={2}
                />
                <Circle
                  cx={x(point.endMs)}
                  cy={y(point.value)}
                  r={4}
                  fill={colors.surface}
                  stroke={lineColor}
                  strokeWidth={2}
                />
                <SvgText
                  x={x(point.endMs)}
                  y={Math.max(26, y(point.value) - 9)}
                  fill={lineColor}
                  fontSize={12}
                  fontWeight="bold"
                  textAnchor="middle"
                >
                  {`${Number(point.value.toPrecision(4))}%`}
                </SvgText>
              </G>
            ) : null,
          )}
          {ticks.map(({ time: t, label }) => (
            <SvgText
              key={t}
              x={x(t)}
              y={159}
              fill={colors.secondaryText}
              fontSize={11}
              textAnchor="middle"
            >
              {label}
            </SvgText>
          ))}
        </Svg>
      </View>
      {onSelect && markers && cursor && (
        <Text style={[styles.small, { color: colors.text }]}>
          {selectedMark
            ? `${seconds(selectedMark.startMs)}–${seconds(selectedMark.endMs)}초 · 감쇠율 ${selectedMark.value == null ? '—' : `${Number(selectedMark.value.toFixed(2))}%`}`
            : `${seconds(cursor.window_end_ms)}초 · 감쇠율 분석 구간 밖`}
        </Text>
      )}
      {!hasValues && (
        <Text style={[styles.small, { color: colors.secondaryText }]}>
          {markers ? '표시할 단계별 감쇠율이 없습니다.' : '유효값 없음 · 누락은 선을 끊어 표시'}
        </Text>
      )}
    </View>
  );
}
function ViewTick({
  value,
  decimals,
  x,
  y,
  colors,
}: {
  value: number;
  decimals?: number;
  x: number;
  y: number;
  colors: ThemeColors;
}) {
  return (
    <>
      <Line x1={x} x2={350} y1={y} y2={y} stroke={colors.border} strokeWidth={0.6} />
      <SvgText x={x - 5} y={y + 3} fill={colors.secondaryText} fontSize={11} textAnchor="end">
        {decimals !== undefined
          ? Number(value.toFixed(decimals)).toString()
          : Number(value.toPrecision(3)).toString()}
      </SvgText>
    </>
  );
}

export function PairedReductionCharts({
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
  const ticks = (session.paired?.pairs ?? []).map((pair, i) => {
    const label = ['접촉', '약', '중', '강'][i];
    const time = pair.sensors.accelerometer.on.end_ms;
    return { time, label: `${label} ${time / 1000}초` };
  });
  const select = onSelect
    ? (time: number) => {
        const frame = nearestFrame(session.features, time);
        if (frame) onSelect(frame.frame_id);
      }
    : undefined;
  return (
    <View style={styles.group}>
      {(['accelerometer', 'gyroscope'] as const).map((sensor) => (
        <TimePlot
          key={sensor}
          title={`${sensor === 'accelerometer' ? '가속도' : '각속도'} 감쇠율 (%) · 가벼운 접촉 기준`}
          lineColor={sensor === 'accelerometer' ? colors.acceleration : colors.angularVelocity}
          session={session}
          colors={colors}
          cursor={cursor}
          onSelect={select}
          points={[]}
          markers={pairedReductionMarks(session, sensor)}
          stageTicks={ticks}
        />
      ))}
      <Text style={[styles.small, { color: colors.secondaryText }]}>
        ─○의 선은 각 ON 구간의 마지막 2초, 원의 높이는 그 단계의 최종 감쇠율입니다.
      </Text>
    </View>
  );
}

export function DampingCharts({
  session,
  colors,
  cursor,
  onSelect,
  detail,
}: {
  session: DampingSession;
  colors: ThemeColors;
  cursor?: FeatureFrame;
  onSelect?: (id: number) => void;
  detail?: FeatureFrame[];
}) {
  const [axis, setAxis] = useState<0 | 1 | 2 | null>(null);
  const axisLabel = axis === null ? '합성' : ['X', 'Y', 'Z'][axis];
  const corrected = usesBackgroundCorrection(session);
  const baseline = displayedBaseline(session);
  const select = onSelect
    ? (time: number) => {
        const frame = nearestFrame(session.features, time);
        if (frame) onSelect(frame.frame_id);
      }
    : undefined;
  const points = (read: (f: FeatureFrame) => number | null, frames = session.features) =>
    frames.map((f) => ({ t: f.window_end_ms, value: read(f), context: f.context }));
  return (
    <View style={styles.group}>
      {!isPairedProtocol(session.config) && (
        <TimePlot
          title={
            session.config.vibration_enabled === false
              ? '진동 OFF · 기준 대비 감소율 (%)'
              : corrected
                ? '배경 보정 후 기준 대비 감소율 (%) · 관측값'
                : '진동 ON 접촉 기준 대비 감소율 (%)'
          }
          session={session}
          colors={colors}
          cursor={cursor}
          onSelect={select}
          points={reductionPlotPoints(session)}
        />
      )}
      <View style={styles.axisPicker} accessibilityLabel="가속도·각속도 그래프 표시 축">
        {([null, 0, 1, 2] as const).map((choice) => {
          const label = choice === null ? '합성' : ['X', 'Y', 'Z'][choice];
          return (
            <ActionButton
              key={label}
              title={label}
              colors={colors}
              variant="secondary"
              selected={axis === choice}
              onPress={() => setAxis(choice)}
            />
          );
        })}
      </View>
      <TimePlot
        title={
          axis !== null
            ? `가속도 ${axisLabel}축 · AC RMS (mg)`
            : corrected
              ? '배경 보정 가속도 A · mg'
              : '가속도 변동 A · mg (가속도 단위)'
        }
        lineColor={colors.acceleration}
        session={session}
        colors={colors}
        cursor={cursor}
        onSelect={select}
        reference={axis !== null || baseline === null ? null : baseline * 1000}
        referenceLabel={corrected ? '보정 기준 A₀' : '고정 기준 A₀'}
        points={points((f) => {
          const a =
            axis === null
              ? displayedAcceleration(session, f)
              : (f.accel.axis_ac_rms_g?.[axis] ?? null);
          return a === null ? null : a * 1000;
        })}
      />
      {corrected && axis === null && (
        <TimePlot
          title="보정 전 가속도 A · mg (기준선: 초기 OFF 배경)"
          referenceLabel="초기 OFF 배경"
          lineColor={colors.acceleration}
          session={session}
          colors={colors}
          cursor={cursor}
          onSelect={select}
          reference={
            session.background?.accel_ac_rms_g == null
              ? null
              : session.background.accel_ac_rms_g * 1000
          }
          points={points((f) => (f.accel.ac_rms_g === null ? null : f.accel.ac_rms_g * 1000))}
        />
      )}
      <TimePlot
        title={
          axis !== null
            ? `각속도 ${axisLabel}축 · AC RMS (rad/s)`
            : corrected
              ? '각속도 크기 Ω · 평균 포함 RMS (rad/s, 배경 보정 전)'
              : '각속도 크기 Ω · 평균 포함 RMS (rad/s)'
        }
        lineColor={colors.angularVelocity}
        session={session}
        colors={colors}
        cursor={cursor}
        onSelect={select}
        points={points((f) =>
          axis === null ? f.gyro.rms_magnitude_rad_s : (f.gyro.axis_ac_rms_rad_s?.[axis] ?? null),
        )}
      />
      <CommandTimeline session={session} colors={colors} />
      <Text style={[styles.small, { color: colors.secondaryText }]}>
        {corrected
          ? '파란 배경: 진동 ON · 회색 배경: OFF · 점선: 준비·전환 또는 비교 보류 참고값\n감소율 공백: 진동 OFF, 센서·보정 계산 불가 또는 배경과 구분되지 않는 값'
          : '파란 배경: 진동 ON · 회색 배경: OFF · 점선: 준비·전환 참고값 · 공백: 센서값 또는 기준값 계산 불가'}
      </Text>
      {detail && (
        <TimePlot
          title={
            corrected
              ? '상세 0.5초 가속도 AC RMS · mg (배경 보정 전)'
              : '상세 0.5초 가속도 AC RMS · mg'
          }
          lineColor={colors.acceleration}
          session={session}
          colors={colors}
          cursor={cursor}
          onSelect={select}
          points={points(
            (f) => (f.accel.ac_rms_g === null ? null : f.accel.ac_rms_g * 1000),
            detail,
          )}
        />
      )}
    </View>
  );
}
function CommandTimeline({ session, colors }: { session: DampingSession; colors: ThemeColors }) {
  const duration = Math.max(
    session.session.planned_duration_ms,
    session.session.actual_duration_ms,
  );
  const x = (n: number) => 52 + (n / duration) * 298;
  const intervals = vibrationIntervals(session);
  const interruptions = (session.vibration.native_events ?? []).filter((e) =>
    ['engine_stopped', 'engine_reset', 'playback_error'].includes(e.type),
  );
  return (
    <View>
      <Text style={[styles.small, { color: colors.secondaryText }]}>
        {session.config.vibration_enabled === false
          ? '동작 안내 / 진동 OFF · 대조 측정'
          : '동작 / 연속 진동 예약 · 엔진 상태'}
      </Text>
      <Svg width="100%" height={55} viewBox="0 0 366 55">
        {session.phases
          .filter((p) => p.actual_start_ms !== null)
          .map((p, i) => (
            <Rect
              key={p.phase_id}
              x={x(p.actual_start_ms!)}
              y={4}
              width={Math.max(
                0,
                x(p.actual_end_ms ?? session.session.actual_duration_ms) - x(p.actual_start_ms!),
              )}
              height={12}
              fill={i % 2 ? colors.primary : colors.border}
            />
          ))}
        <Rect x={52} y={24} width={298} height={9} fill={colors.border} />
        {intervals.map((interval, index) => (
          <Rect
            key={index}
            x={x(interval.on)}
            y={24}
            width={Math.max(
              0,
              x(Math.min(interval.off, session.session.actual_duration_ms, duration)) -
                x(interval.on),
            )}
            height={9}
            fill={colors.primary}
          />
        ))}
        {interruptions.map((e, i) => (
          <Line
            key={`engine-${i}`}
            x1={x(e.received_ms)}
            x2={x(e.received_ms)}
            y1={20}
            y2={37}
            stroke={colors.danger}
            strokeWidth={2}
          />
        ))}
        <SvgText x={52} y={49} fontSize={10} fill={colors.secondaryText}>
          {session.config.vibration_enabled === false
            ? '전체 구간 진동 OFF · 진동 요청 없음'
            : '예약·명령 시간 · 물리적 모터 시작은 미검증'}
        </SvgText>
      </Svg>
      {interruptions.length > 0 && (
        <Text style={[styles.small, { color: colors.danger }]}>
          엔진 중단·오류 통지 수신:{' '}
          {interruptions.map((e) => `${(e.received_ms / 1000).toFixed(1)}초`).join(', ')}
        </Text>
      )}
      <Text style={[styles.small, { color: colors.secondaryText }]}>
        {session.phases
          .filter((p) => p.actual_start_ms !== null)
          .map((p) => `${(p.actual_start_ms! / 1000).toFixed(1)}초 ${phaseLabel(p)}`)
          .join(' · ')}
      </Text>
    </View>
  );
}

export function RawSensorPlots({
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
  const series = useMemo(
    () =>
      (['accelerometer', 'gyroscope'] as SensorName[]).flatMap((sensor) =>
        (['x', 'y', 'z'] as const).map((axis) => {
          // Only rendering is thinned. Invalid samples and gap boundaries are retained; raw storage is untouched.
          const raw = session.raw[sensor],
            stride = Math.max(1, Math.floor(raw.length / 1400));
          const points = raw
            .filter(
              (s, i) =>
                i % stride === 0 ||
                !s.valid ||
                (i > 0 && s.t_receive_ms - raw[i - 1].t_receive_ms > 250),
            )
            .map((s) => ({
              t: s.t_receive_ms,
              value: s.valid ? s[axis] : null,
              context: 'steady' as const,
            }));
          return {
            title: `${sensor === 'accelerometer' ? '가속도' : '각속도'} 원본 ${axis} · ${sensor === 'accelerometer' ? 'g' : 'rad/s'}`,
            points,
            maxGap: 250,
          };
        }),
      ),
    [session],
  );
  return (
    <View style={styles.group}>
      {series.map((series) => (
        <TimePlot
          key={series.title}
          {...series}
          lineColor={
            series.title.startsWith('가속도') ? colors.acceleration : colors.angularVelocity
          }
          session={session}
          colors={colors}
          cursor={cursor}
          raw
          onSelect={
            onSelect
              ? (time) => {
                  const frame = nearestFrame(session.features, time);
                  if (frame) onSelect(frame.frame_id);
                }
              : undefined
          }
        />
      ))}
    </View>
  );
}
const styles = StyleSheet.create({
  axisPicker: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  group: { gap: 16 },
  plot: { gap: 8, padding: 12, borderWidth: 1, borderRadius: 12 },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
  small: { fontSize: 13, lineHeight: 20 },
});
