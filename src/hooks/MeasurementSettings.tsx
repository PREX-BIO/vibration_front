import { createContext, useContext, useState, type ReactNode } from 'react';
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import { DEFAULT_MEASUREMENT_ENVIRONMENT } from '@/lib/measurementSetup';
import {
  DEFAULT_ANDROID_VIBRATION_PREFERENCE,
  type AndroidVibrationPreference,
} from '@/lib/androidVibration';
import { DEFAULT_IOS_VIBRATION_PREFERENCE } from '@/lib/iosVibration';
import type { IOSVibrationPreference } from '@/types/damping';

const detectedModel =
  Platform.OS === 'android'
    ? Platform.constants.Model?.trim() || null
    : Platform.OS === 'ios'
      ? requireOptionalNativeModule<Pick<typeof import('expo-device'), 'modelId'>>(
          'ExpoDevice',
        )?.modelId?.trim() || null
      : null;

function useSettingsState() {
  const [environment, setEnvironment] = useState(DEFAULT_MEASUREMENT_ENVIRONMENT);
  const [participantName, setParticipantName] = useState('');
  const [device, setDevice] = useState(detectedModel ?? '');
  const [androidVibrationPreference, setAndroidVibrationPreference] =
    useState<AndroidVibrationPreference>(DEFAULT_ANDROID_VIBRATION_PREFERENCE);
  const [iosVibrationPreference, setIOSVibrationPreference] = useState<IOSVibrationPreference>(
    DEFAULT_IOS_VIBRATION_PREFERENCE,
  );
  return {
    environment,
    setEnvironment,
    participantName,
    setParticipantName,
    device,
    detectedModel,
    setDevice,
    androidVibrationPreference,
    setAndroidVibrationPreference,
    iosVibrationPreference,
    setIOSVibrationPreference,
  };
}

const Settings = createContext<ReturnType<typeof useSettingsState> | null>(null);

export function MeasurementSettingsProvider({ children }: { children: ReactNode }) {
  const settings = useSettingsState();
  return <Settings.Provider value={settings}>{children}</Settings.Provider>;
}

export function useMeasurementSettings() {
  const settings = useContext(Settings);
  if (!settings) throw new Error('Measurement settings provider is missing');
  return settings;
}
