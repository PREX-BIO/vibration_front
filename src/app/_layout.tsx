import { DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import { MeasurementSettingsProvider } from '@/hooks/MeasurementSettings';
import { StatusBar } from 'expo-status-bar';

import { Colors } from '@/constants/theme';

export default function RootLayout() {
  const colors = Colors.light;
  const baseTheme = DefaultTheme;

  return (
    <ThemeProvider
      value={{
        ...baseTheme,
        colors: {
          ...baseTheme.colors,
          background: colors.background,
          card: colors.background,
          text: colors.text,
          primary: colors.primary,
        },
      }}
    >
      <MeasurementSettingsProvider>
        <Stack>
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen
            name="vibration-only"
            options={{ title: '진동만 측정', headerBackTitle: '메인' }}
          />
          <Stack.Screen name="+not-found" options={{ title: '페이지를 찾을 수 없습니다' }} />
        </Stack>
      </MeasurementSettingsProvider>
      <StatusBar style="dark" />
    </ThemeProvider>
  );
}
