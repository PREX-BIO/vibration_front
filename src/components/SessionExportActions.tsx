import { Platform, StyleSheet, Text } from 'react-native';

import { ActionButton } from '@/components/ActionButton';
import type { ThemeColors } from '@/constants/theme';
import type { usePinchSession } from '@/hooks/usePinchSession';

type ExportFlow = Pick<
  ReturnType<typeof usePinchSession>,
  'file' | 'saveError' | 'busy' | 'share' | 'retrySave' | 'reset'
>;

export function SessionExportActions({ flow, colors }: { flow: ExportFlow; colors: ThemeColors }) {
  return (
    <>
      <Text
        accessibilityLiveRegion="polite"
        style={[styles.status, { color: flow.saveError ? colors.danger : colors.secondaryText }]}
      >
        {flow.saveError
          ? `JSON 저장 실패 · ${flow.saveError}`
          : flow.file
            ? 'JSON을 저장했습니다.'
            : 'JSON 저장 중…'}
      </Text>
      {flow.saveError ? (
        <ActionButton
          title="저장 재시도"
          colors={colors}
          disabled={flow.busy}
          onPress={flow.retrySave}
        />
      ) : (
        <ActionButton
          title={Platform.OS === 'web' ? 'JSON 다운로드' : 'JSON 공유'}
          colors={colors}
          disabled={flow.busy || !flow.file}
          onPress={() => void flow.share()}
        />
      )}
      <ActionButton
        title="다시 측정"
        colors={colors}
        variant="secondary"
        disabled={flow.busy || !flow.file}
        onPress={flow.reset}
      />
    </>
  );
}

const styles = StyleSheet.create({
  status: { fontSize: 15, lineHeight: 22 },
});
