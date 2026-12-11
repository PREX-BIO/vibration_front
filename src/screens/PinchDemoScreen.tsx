import { router } from 'expo-router';
import { useMeasurementSettings } from '@/hooks/MeasurementSettings';
import { useState } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ActionButton } from '@/components/ActionButton';
import { ContactGuide } from '@/components/ContactGuide';
import { DeviceModelField } from '@/components/DeviceModelField';
import { MeasurementSetupForm, SetupChoices } from '@/components/MeasurementSetupForm';
import { SessionExportActions } from '@/components/SessionExportActions';
import {
  DAMPING_PROTOCOL,
  phaseLabel,
  phaseSettle,
  recordingDuration,
  isPairedProtocol,
  isGyroZProtocol,
  isVibrationOnlyProtocol,
  usesAxisComponents,
  PAIRED_LEVELS,
} from '@/config/dampingProtocol';
import { Colors } from '@/constants/theme';
import { usePinchSession } from '@/hooks/usePinchSession';
import { phaseAtActual } from '@/lib/dampingSignal';
import { createMeasurementSetup, describeMeasurementSetup } from '@/lib/measurementSetup';

export default function PinchDemoScreen() {
  const colors = Colors.light;
  const flow = usePinchSession();
  const { environment, setEnvironment, participantName, setParticipantName } =
    useMeasurementSettings();
  const [instructions, setInstructions] = useState(false);
  const [felt, setFelt] = useState<boolean | null>(null),
    [tested, setTested] = useState(false);
  const { stage, session, elapsed_ms: elapsed } = flow;
  const protocol = session?.config ?? DAMPING_PROTOCOL;
  const axisComponents = usesAxisComponents(protocol);
  const gyroZ = isGyroZProtocol(protocol);
  const pairedMode = isPairedProtocol(protocol);
  const vibrationOnly = isVibrationOnlyProtocol(protocol);
  const duration = recordingDuration(protocol);
  const recording = stage === 'recording',
    result = stage === 'saving' || stage === 'result';
  const phase = recording && session ? phaseAtActual(session.phases, elapsed) : undefined;
  const vibrationPreference =
    Platform.OS === 'ios' ? flow.iosVibrationPreference : flow.androidVibrationPreference;
  const vibrationStatus =
    vibrationPreference === 'waveform_once' ? '파형 1회 선택됨' : '기본 방식 선택됨';
  const motorDisabled = session?.config.vibration_enabled === false;
  const title =
    stage === 'ready'
      ? 'Z축 각속도 감쇠율 측정'
      : stage === 'countdown'
        ? '자세를 잡아 주세요'
        : recording
          ? pairedMode && motorDisabled && phase?.motor_on
            ? `${PAIRED_LEVELS.find((p) => p.id === phase.pair_id)?.label ?? '현재 자세'} · 같은 힘 유지 · 진동 OFF`
            : (phase?.cue ?? '그대로 유지')
          : session?.session.status === 'completed'
            ? '기록을 마쳤습니다'
            : '측정이 중단되었습니다';
  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.background }]}>
      <ScrollView
        key={stage === 'ready' ? 'ready' : result ? 'result' : 'active'}
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.page}>
          <View style={styles.row}>
            <Text style={[styles.brand, { color: colors.text }]}>Vibration</Text>
            <Text
              style={[
                styles.badge,
                { color: colors.secondaryText, backgroundColor: colors.surfaceMuted },
              ]}
            >
              {session?.data_origin === 'synthetic_test'
                ? '합성 시험'
                : session?.data_origin === 'replay'
                  ? session.source_data_origin === 'synthetic_test'
                    ? '합성 기록 재생'
                    : '기록 재생'
                  : stage === 'ready'
                    ? '준비'
                    : '실측'}
            </Text>
          </View>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
            {title}
          </Text>
          {motorDisabled && stage !== 'ready' && (
            <Text style={[styles.body, { color: colors.primary }]}>
              진동 OFF · 전체 구간에서 진동 없이 센서만 기록합니다.
            </Text>
          )}
          {stage === 'ready' && (
            <>
              <Text style={[styles.body, { color: colors.secondaryText }]}>
                엄지와 검지를 휴대폰 양옆에 가볍게 대세요. 진동이 켜져도 접촉을 유지하고, 이후
                안내에 맞춰 약하게, 중간, 강하게 집으세요.
              </Text>
              <Text style={[styles.small, { color: colors.secondaryText }]}>
                무진동 3초를 먼저 기록합니다. 이후 진동이 켜진 상태에서 각 단계를 6초씩 유지하세요.
              </Text>
              <ContactGuide
                colors={colors}
                orientation={environment.orientation}
                surfaceType={environment.surface_type}
              />
              <View
                style={[
                  styles.protocolStrip,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <View style={styles.protocolItem}>
                  <Text style={[styles.small, { color: colors.secondaryText }]}>준비</Text>
                  <Text style={[styles.protocolValue, { color: colors.text }]}>
                    {DAMPING_PROTOCOL.countdown_ms / 1000}초
                  </Text>
                </View>
                <View
                  style={[
                    styles.protocolItem,
                    styles.protocolMiddle,
                    { borderColor: colors.border },
                  ]}
                >
                  <Text style={[styles.small, { color: colors.secondaryText }]}>측정</Text>
                  <Text style={[styles.protocolValue, { color: colors.text }]}>
                    {recordingDuration(DAMPING_PROTOCOL) / 1000}초
                  </Text>
                </View>
                <View style={styles.protocolItem}>
                  <Text style={[styles.small, { color: colors.secondaryText }]}>진동</Text>
                  <Text style={[styles.protocolValue, { color: colors.primary }]}>3초 후 ON</Text>
                </View>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: instructions }}
                aria-expanded={instructions}
                onPress={() => setInstructions(!instructions)}
                style={[styles.row, styles.disclosure, { borderColor: colors.border }]}
              >
                <Text style={[styles.label, { color: colors.text }]}>측정 자세와 진행 방법</Text>
                <Text style={[styles.small, { color: colors.primary }]}>
                  {instructions ? '접기' : '펼치기'}
                </Text>
              </Pressable>
              {instructions && (
                <View style={styles.group}>
                  <Text style={[styles.small, { color: colors.secondaryText }]}>
                    준비 중부터 가볍게 접촉하세요. 기록 시작 후 0~3초는 무진동, 3~9초는 진동을 켠 채
                    같은 접촉을 유지합니다. 9~15초는 약하게, 15~21초는 중간, 21~27초는 강하게
                    집습니다.
                  </Text>
                  <Text style={[styles.small, { color: colors.secondaryText }]}>
                    준비할 때 댄 오른손 엄지·검지의 위치는 끝까지 유지하세요. 전완은 편하게 지지하고
                    다른 손가락·손바닥은 휴대폰에서 떨어뜨립니다. 아래로 누르거나 들어 올리지 말고,
                    불편하면 중단하세요.
                  </Text>
                </View>
              )}
              <Text style={[styles.label, { color: colors.text }]}>측정자 이름 (필수)</Text>
              <TextInput
                value={participantName}
                onChangeText={setParticipantName}
                maxLength={100}
                autoCorrect={false}
                placeholder="측정할 사람의 이름"
                accessibilityLabel="측정자 이름 (필수)"
                placeholderTextColor={colors.secondaryText}
                editable={!flow.busy && !flow.testing}
                style={[
                  styles.input,
                  {
                    color: colors.text,
                    borderColor: colors.border,
                    backgroundColor: colors.surface,
                  },
                ]}
              />
              <Text style={[styles.small, { color: colors.secondaryText }]}>
                입력한 이름은 측정 결과 JSON에 함께 저장됩니다.
              </Text>
              <Text style={[styles.section, { color: colors.text }]}>측정 환경</Text>
              <Text style={[styles.small, { color: colors.secondaryText }]}>
                지금 측정할 조건을 선택해 주세요. 선택한 환경은 측정 결과와 함께 저장됩니다.
              </Text>
              <MeasurementSetupForm
                value={environment}
                onChange={setEnvironment}
                colors={colors}
                disabled={flow.busy || flow.testing}
              />
              <DeviceModelField disabled={flow.busy || flow.testing} />
              {(Platform.OS === 'android' || Platform.OS === 'ios') && (
                <>
                  <Text style={[styles.label, { color: colors.text }]}>진동 방식</Text>
                  <SetupChoices
                    label="진동 방식"
                    options={[
                      { value: 'standard', label: '기본 방식' },
                      { value: 'waveform_once', label: '파형 1회' },
                    ]}
                    value={vibrationPreference}
                    onChange={(value) => {
                      setTested(false);
                      setFelt(null);
                      if (Platform.OS === 'ios') flow.setIOSVibrationPreference(value);
                      else flow.setAndroidVibrationPreference(value);
                    }}
                    colors={colors}
                    disabled={flow.busy || flow.testing}
                  />
                  <Text style={[styles.small, { color: colors.secondaryText }]}>
                    {vibrationStatus}
                  </Text>
                  <Text style={[styles.small, { color: colors.secondaryText }]}>
                    단순 접촉 기준부터 강하게 집기까지 24초 동안 연속으로 진동합니다.
                  </Text>
                </>
              )}
              <Text style={[styles.small, { color: colors.secondaryText }]}>
                {!flow.supportsLive
                  ? '새 측정은 iPhone 또는 Android 휴대폰에서 실행합니다. 이 화면에서는 합성 JSON 생성과 기존 JSON 불러오기을 사용할 수 있습니다.'
                  : flow.sensor === 'checking'
                    ? '센서 확인 중…'
                    : flow.sensor !== 'available'
                      ? '자이로 센서를 사용할 수 없습니다. 실제 iPhone 또는 Android 휴대폰에서 열어 주세요.'
                      : '자이로 센서 사용 가능'}
              </Text>
              {!motorDisabled && (
                <ActionButton
                  title={flow.testing ? '진동 시험 중…' : '진동 시험'}
                  colors={colors}
                  variant="secondary"
                  disabled={!flow.supportsLive || flow.testing || flow.busy}
                  onPress={() => {
                    setTested(true);
                    setFelt(null);
                    flow.testVibration();
                  }}
                />
              )}
              {!motorDisabled && tested && !flow.testing && (
                <>
                  <Text style={[styles.body, { color: colors.text }]}>진동이 느껴졌나요?</Text>
                  <View style={styles.choices}>
                    {[true, false].map((v) => (
                      <ActionButton
                        key={String(v)}
                        title={v ? '네, 느껴졌어요' : '아니요'}
                        selected={felt === v}
                        colors={colors}
                        variant="secondary"
                        onPress={() => setFelt(v)}
                      />
                    ))}
                  </View>
                </>
              )}
              <View style={[styles.setupSummary, { backgroundColor: colors.surfaceMuted }]}>
                <Text style={[styles.label, { color: colors.text }]}>이번 측정 조건</Text>
                <Text style={[styles.small, { color: colors.secondaryText }]}>
                  측정자: {participantName.trim() || '이름을 입력해 주세요'}
                </Text>
                <Text style={[styles.small, { color: colors.secondaryText }]}>
                  {describeMeasurementSetup(createMeasurementSetup(environment))}
                </Text>
                <Text style={[styles.small, { color: colors.secondaryText }]}>
                  {vibrationStatus}
                </Text>
              </View>
              <ActionButton
                title="진동만 측정"
                colors={colors}
                variant="secondary"
                disabled={flow.busy || flow.testing}
                onPress={() => router.push('./vibration-only')}
              />
              <ActionButton
                title="측정 시작"
                colors={colors}
                disabled={
                  !flow.supportsLive ||
                  flow.sensor !== 'available' ||
                  (!motorDisabled && felt !== true) ||
                  !participantName.trim() ||
                  flow.testing ||
                  flow.busy
                }
                onPress={() => void flow.start()}
              />
              {!motorDisabled && felt !== true && flow.supportsLive && (
                <Text style={[styles.small, { color: colors.secondaryText }]}>
                  진동 시험 후 ‘네, 느껴졌어요’를 선택해 주세요.
                </Text>
              )}
              <ActionButton
                title="합성 JSON 생성"
                colors={colors}
                variant="quiet"
                disabled={flow.busy}
                onPress={flow.showReplay}
              />
              <ActionButton
                title={flow.busy ? '불러오는 중…' : '저장한 JSON 불러오기'}
                colors={colors}
                variant="quiet"
                disabled={flow.busy}
                onPress={() => void flow.importReplay()}
              />
            </>
          )}
          {stage === 'countdown' && (
            <>
              <Text style={[styles.countdown, { color: colors.primary }]}>{flow.countdown}</Text>
              <Text style={[styles.body, { color: colors.secondaryText }]}>
                {environment.orientation === 'screen_down_top_away'
                  ? '화면이 아래로 향하도록 놓고 엄지와 검지를 양옆에 가볍게 대세요. 진동이 켜져도 그대로 유지하세요.'
                  : '휴대폰을 받침에 놓고 엄지와 검지를 양옆에 가볍게 대세요. 진동이 켜져도 그대로 유지하세요.'}
              </Text>
              <ActionButton
                title="준비 취소"
                colors={colors}
                variant="secondary"
                onPress={flow.stop}
              />
            </>
          )}
          {recording && (
            <>
              <Text style={[styles.action, { color: colors.primary }]}>
                {axisComponents
                  ? motorDisabled || !phase?.motor_on
                    ? '진동 OFF · 기록 중'
                    : '진동 ON · 기록 중'
                  : pairedMode
                    ? motorDisabled
                      ? '진동 OFF · 안내한 힘으로 유지'
                      : phase?.motor_on
                        ? '같은 힘 유지 · 진동 ON'
                        : '진동 OFF · 안내한 힘으로 유지'
                    : phase && elapsed - phase.actual_start_ms! < phaseSettle(protocol, phase)
                      ? phase.target_level === 'off'
                        ? '그대로 유지'
                        : phase.phase_id === protocol.reference_phase_id
                          ? motorDisabled
                            ? '기준 자세 유지'
                            : '진동 안정화'
                          : '힘 바꾸기'
                      : '그대로 유지'}{' '}
                · {Math.max(0, Math.ceil(((phase?.planned_end_ms ?? duration) - elapsed) / 1000))}초
              </Text>
              <Text style={[styles.body, { color: colors.secondaryText }]}>
                {phase?.effort_cue}
              </Text>
              {gyroZ && (
                <View style={styles.gripSteps}>
                  {protocol.phases.map((step) => {
                    const current = step.phase_id === phase?.phase_id;
                    return (
                      <View
                        key={step.phase_id}
                        style={[
                          styles.gripStep,
                          { backgroundColor: current ? colors.primary : colors.surfaceMuted },
                        ]}
                      >
                        <Text
                          accessibilityLabel={phaseLabel(step) + (current ? ' · 현재 단계' : '')}
                          style={[
                            styles.gripLabel,
                            { color: current ? colors.onPrimary : colors.text },
                          ]}
                        >
                          {phaseLabel(step)}
                        </Text>
                        <Text
                          style={{
                            fontSize: 11,
                            color: current ? colors.onPrimary : colors.secondaryText,
                          }}
                        >
                          {step.planned_start_ms / 1000}–{step.planned_end_ms / 1000}초
                        </Text>
                      </View>
                    );
                  })}
                </View>
              )}
              {axisComponents && !gyroZ && (
                <View style={styles.row}>
                  <Text style={[styles.small, { color: colors.secondaryText }]}>가벼운 접촉</Text>
                  <Text style={[styles.small, { color: colors.secondaryText }]}>강한 집기</Text>
                </View>
              )}
              <View
                accessibilityRole="progressbar"
                accessibilityValue={{
                  min: 0,
                  max: duration / 1000,
                  now: Math.min(duration / 1000, Math.floor(elapsed / 1000)),
                }}
                style={[styles.track, { backgroundColor: colors.border }]}
              >
                <View
                  style={{
                    height: 6,
                    width: `${Math.min(100, (elapsed / duration) * 100)}%`,
                    backgroundColor: colors.primary,
                  }}
                />
              </View>
              <Text style={[styles.small, { color: colors.secondaryText }]}>
                {(elapsed / 1000).toFixed(1)} / {duration / 1000}초 · 두 센서 연속 기록
              </Text>
              <ActionButton
                title="측정 중단"
                colors={colors}
                variant="secondary"
                onPress={flow.stop}
              />
            </>
          )}
          {result && session && (
            <>
              <SessionExportActions flow={flow} colors={colors} />
              {!vibrationOnly && (
                <Text style={[styles.small, { color: colors.secondaryText }]}>
                  아래 관찰 내용을 추가한 경우 JSON을 다시 공유해 주세요.
                </Text>
              )}
              {!vibrationOnly &&
                (['phone_moved', 'extra_contact'] as const).map((field) => (
                  <View key={field} style={styles.group}>
                    <Text style={[styles.body, { color: colors.text }]}>
                      {field === 'phone_moved'
                        ? '휴대폰이 밀리거나 들렸나요?'
                        : '다른 손가락이나 손바닥이 닿았나요?'}
                    </Text>
                    <View style={styles.choices}>
                      {[true, false].map((v) => (
                        <ActionButton
                          key={String(v)}
                          title={v ? '예' : '아니요'}
                          colors={colors}
                          variant="secondary"
                          disabled={flow.busy}
                          selected={session.observations[field] === v}
                          onPress={() => flow.updateObservation(field, v)}
                        />
                      ))}
                    </View>
                  </View>
                ))}
            </>
          )}
          {flow.actionError && (
            <Text accessibilityLiveRegion="polite" style={[styles.small, { color: colors.danger }]}>
              {flow.actionError}
            </Text>
          )}
          <Text style={[styles.footer, { color: colors.secondaryText }]}>
            {vibrationOnly ? '진동만 측정' : '엄지–검지 · 오른손'} ·{' '}
            {(session?.setup.surface_type ?? environment.surface_type) === 'floor'
              ? '바닥'
              : '책상'}{' '}
            지지
          </Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  gripSteps: { flexDirection: 'row', gap: 4 },
  gripStep: { flex: 1, borderRadius: 6, alignItems: 'center', paddingVertical: 6 },
  gripLabel: { fontSize: 13, fontWeight: '600' },
  safe: { flex: 1 },
  scroll: { flexGrow: 1 },
  page: {
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
    padding: 20,
    paddingBottom: 40,
    gap: 16,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12 },
  brand: { fontSize: 18, fontWeight: '600' },
  badge: { fontSize: 12, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 8 },
  title: { fontSize: 28, fontWeight: '600', lineHeight: 40 },
  action: { fontSize: 26, fontWeight: '600' },
  body: { fontSize: 15, lineHeight: 24 },
  small: { fontSize: 13, lineHeight: 20 },
  label: { fontSize: 14, fontWeight: '600' },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  group: { gap: 12 },
  input: { borderWidth: 1, borderRadius: 8, padding: 12, minHeight: 48, fontSize: 15 },
  countdown: { fontSize: 104, textAlign: 'center', padding: 32, fontVariant: ['tabular-nums'] },
  protocolStrip: { flexDirection: 'row', borderWidth: 1, borderRadius: 12, paddingVertical: 16 },
  protocolItem: { flex: 1, alignItems: 'center', gap: 4 },
  protocolMiddle: { borderLeftWidth: 1, borderRightWidth: 1 },
  protocolValue: { fontSize: 20, lineHeight: 28, fontWeight: '600', fontVariant: ['tabular-nums'] },
  setupSummary: { padding: 16, borderRadius: 12, gap: 8 },
  track: { height: 6, overflow: 'hidden', borderRadius: 3 },
  section: { fontSize: 20, fontWeight: '600', paddingTop: 16 },
  disclosure: { borderBottomWidth: 1, paddingVertical: 16 },
  footer: { textAlign: 'center', fontSize: 12, paddingVertical: 16 },
});
