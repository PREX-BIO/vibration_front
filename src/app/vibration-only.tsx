import { Platform, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ActionButton } from '@/components/ActionButton';
import { DeviceModelField } from '@/components/DeviceModelField';
import { SessionExportActions } from '@/components/SessionExportActions';
import { vibrationOnlyProtocolForPlatform, vibrationInterval } from '@/config/dampingProtocol';
import { Colors } from '@/constants/theme';
import { usePinchSession } from '@/hooks/usePinchSession';
import { useMeasurementSettings } from '@/hooks/MeasurementSettings';
import { createMeasurementSetup, describeMeasurementSetup } from '@/lib/measurementSetup';

const protocol = vibrationOnlyProtocolForPlatform(Platform.OS);
const colors = Colors.light;

export default function VibrationOnlyScreen() {
  const flow = usePinchSession(protocol);
  const { environment } = useMeasurementSettings();
  const { stage, session, elapsed_ms: elapsed } = flow;
  const recording = stage === 'recording';
  const result = stage === 'result' || stage === 'saving';
  const motor = session && vibrationInterval(session);
  const on = motor?.on != null && elapsed >= motor.on && (motor.off == null || elapsed < motor.off);
  const preference =
    Platform.OS === 'ios' ? flow.iosVibrationPreference : flow.androidVibrationPreference;
  return (
    <SafeAreaView style={styles.safe} edges={['left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        {stage === 'ready' && (
          <>
            <Text accessibilityRole="header" style={styles.title}>
              진동 ON과 OFF 비교
            </Text>
            <Text style={styles.body}>
              시작을 누르고 준비 3초 동안 휴대폰을 받침에 놓은 뒤 손을 떼세요. 같은 자세에서 두
              센서를 20초 동안 기록합니다.
            </Text>
            <View style={styles.sequence}>
              {protocol.phases.map((p) => (
                <View
                  key={p.phase_id}
                  style={[
                    styles.phase,
                    {
                      backgroundColor: p.motor_on
                        ? colors.vibrationOnBackground
                        : colors.surfaceMuted,
                    },
                  ]}
                >
                  <Text style={styles.label}>{p.cue}</Text>
                  <Text style={styles.body}>
                    {p.planned_start_ms / 1000}–{p.planned_end_ms / 1000}초
                  </Text>
                </View>
              ))}
            </View>
            <Text style={styles.body}>
              {describeMeasurementSetup(createMeasurementSetup(environment))} ·{' '}
              {preference === 'waveform_once' ? '파형 1회' : '기본 진동'}
            </Text>
            <DeviceModelField disabled={flow.busy} />
            {flow.sensor !== 'available' && (
              <Text style={styles.body}>
                {flow.sensor === 'checking'
                  ? '센서 확인 중…'
                  : '가속도계와 자이로 센서를 사용할 수 있는 iPhone 또는 Android에서 실행하세요.'}
              </Text>
            )}
            <ActionButton
              title="20초 측정 시작"
              colors={colors}
              disabled={flow.busy || flow.sensor !== 'available' || !flow.supportsLive}
              onPress={() => void flow.start()}
            />
          </>
        )}
        {stage === 'countdown' && (
          <>
            <Text accessibilityRole="header" style={styles.title}>
              {flow.countdown}초 후 진동 ON
            </Text>
            <Text style={styles.body}>휴대폰을 받침에 놓고 손을 떼세요.</Text>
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
            <Text accessibilityRole="header" style={styles.title}>
              {on ? '진동 ON' : '진동 OFF'}
            </Text>
            <Text style={styles.body}>
              {(elapsed / 1000).toFixed(1)} / 20초 · 휴대폰을 그대로 두세요.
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
            <Text accessibilityRole="header" style={styles.title}>
              {session.session.status === 'completed' ? '측정 완료' : '측정이 중단되었습니다'}
            </Text>
            <SessionExportActions flow={flow} colors={colors} />
          </>
        )}
        {flow.actionError && (
          <Text accessibilityLiveRegion="polite" style={styles.error}>
            {flow.actionError}
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}
const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  page: { padding: 20, gap: 16, width: '100%', maxWidth: 650, alignSelf: 'center' },
  title: { fontSize: 24, fontWeight: '700', color: colors.text },
  label: { fontSize: 17, fontWeight: '600', color: colors.text },
  body: { fontSize: 15, lineHeight: 22, color: colors.secondaryText },
  sequence: { flexDirection: 'row', gap: 8 },
  phase: { flex: 1, borderRadius: 8, gap: 4, padding: 14 },
  error: { color: colors.danger },
});
