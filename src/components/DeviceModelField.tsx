import { StyleSheet, Text, TextInput, View } from 'react-native';
import { Colors } from '@/constants/theme';
import { useMeasurementSettings } from '@/hooks/MeasurementSettings';

export function DeviceModelField({ disabled }: { disabled: boolean }) {
  const { device, setDevice, detectedModel } = useMeasurementSettings();
  return (
    <View style={styles.group}>
      <Text style={styles.label}>기종 모델 코드</Text>
      <TextInput
        accessibilityLabel="기종 모델 코드"
        value={device}
        onChangeText={setDevice}
        onBlur={() => {
          if (!device.trim() && detectedModel) setDevice(detectedModel);
        }}
        placeholder="예: SM-S928N 또는 iPhone16,1"
        placeholderTextColor={Colors.light.secondaryText}
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={100}
        editable={!disabled}
        style={styles.input}
      />
      <Text style={styles.hint}>
        {detectedModel ? `자동 감지: ${detectedModel}. ` : ''}
        JSON 파일명에 사용할 모델 코드를 수정할 수 있습니다.
      </Text>
    </View>
  );
}

const colors = Colors.light;
const styles = StyleSheet.create({
  group: { gap: 8 },
  label: { fontSize: 14, fontWeight: '600', color: colors.text },
  hint: { fontSize: 13, lineHeight: 20, color: colors.secondaryText },
  input: {
    minHeight: 48,
    padding: 12,
    borderWidth: 1,
    borderRadius: 8,
    fontSize: 15,
    color: colors.text,
    backgroundColor: colors.surface,
    borderColor: colors.border,
  },
});
