import { isRunningInExpoGo } from 'expo';
import Constants from 'expo-constants';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { useFocusEffect } from 'expo-router';
import { Accelerometer, Gyroscope } from 'expo-sensors';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, BackHandler, Platform } from 'react-native';

import {
  dampingProtocolForPlatform,
  isVibrationOnlyProtocol,
  supportsDampingMeasurement,
} from '@/config/dampingProtocol';
import { useMeasurementSettings } from './MeasurementSettings';
import {
  prepareContinuousVibration,
  startContinuousVibration,
  startAndroidWaveform,
  stopContinuousVibration,
  scheduleContinuousVibration,
  subscribeContinuousVibration,
} from '@/lib/continuousVibration';
import { createDampingExample, importDamping } from '@/lib/dampingReplay';
import { DampingController, DAMPING_INITIAL, type DampingSnapshot } from '@/lib/dampingController';
import { pickSessionJson, saveSession, shareSession } from '@/lib/sessionFile';
import type { SavedFile } from '@/lib/sessionJson';
import { reanalyzeDamping } from '@/lib/dampingSignal';
import type { DampingSession, SensorAccess } from '@/types/damping';
import { createMeasurementSetup } from '@/lib/measurementSetup';

const INITIAL: DampingSnapshot = DAMPING_INITIAL;
const supportsLive = supportsDampingMeasurement(Platform.OS);
const defaultProtocol = dampingProtocolForPlatform(Platform.OS);

async function sensorAccess(
  sensor: typeof Accelerometer | typeof Gyroscope,
  request = false,
): Promise<SensorAccess> {
  try {
    const available = await sensor.isAvailableAsync();
    let permission = await sensor.getPermissionsAsync();
    if (request && available && permission.status !== 'granted' && permission.canAskAgain)
      permission = await sensor.requestPermissionsAsync();
    return { available, permission: permission.status };
  } catch {
    return { available: false, permission: null };
  }
}
const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function usePinchSession(protocol = defaultProtocol) {
  const vibrationOnly = isVibrationOnlyProtocol(protocol);
  const [snapshot, setSnapshot] = useState(INITIAL);
  const [sensor, setSensor] = useState<'checking' | 'available' | 'unavailable'>(
    supportsLive ? 'checking' : 'unavailable',
  );
  const [file, setFile] = useState<SavedFile | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const {
    environment,
    device,
    detectedModel,
    participantName,
    androidVibrationPreference,
    setAndroidVibrationPreference,
    iosVibrationPreference,
    setIOSVibrationPreference,
  } = useMeasurementSettings();
  const focused = useRef(false);
  const controller = useRef<DampingController | null>(null);
  const sessionRef = useRef<DampingSession | null>(null);
  const mounted = useRef(false);
  const operation = useRef(false);
  const testTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelTest = useCallback(() => {
    const wasTesting = testTimer.current !== null;
    if (testTimer.current) clearTimeout(testTimer.current);
    testTimer.current = null;
    try {
      if (wasTesting) stopContinuousVibration();
    } catch {
      /* The session controller also attempts cancellation. */
    }
    if (mounted.current) setTesting(false);
  }, []);

  const presentShare = useCallback(async (saved: SavedFile, session: DampingSession) => {
    setActionError(null);
    try {
      await shareSession(saved, session);
    } catch (error) {
      if (mounted.current) setActionError(errorMessage(error));
    }
  }, []);

  const persist = useCallback(
    async (session: DampingSession, shareAfterSave = false) => {
      if (mounted.current) {
        setBusy(true);
        setFile(null);
        setSaveError(null);
      }
      operation.current = true;
      sessionRef.current = session;
      try {
        const saved = await saveSession(session);
        if (!mounted.current) return;
        setFile(saved);
        if (shareAfterSave && focused.current && AppState.currentState === 'active') {
          await presentShare(saved, session);
        }
      } catch (error) {
        if (mounted.current) setSaveError(errorMessage(error));
      } finally {
        operation.current = false;
        if (mounted.current) {
          setBusy(false);
          setSnapshot((current) => ({ ...current, stage: 'result', session }));
          controller.current?.settle(session);
        }
      }
    },
    [presentShare],
  );

  useEffect(() => {
    mounted.current = true;
    const instance = new DampingController(
      {
        now: () => performance.now(),
        utcNow: () => new Date().toISOString(),
        every: (callback, ms) => {
          const timer = setInterval(callback, ms);
          return () => clearInterval(timer);
        },
        subscribe: (sensor, callback, interval) => {
          const source = sensor === 'accelerometer' ? Accelerometer : Gyroscope;
          source.setUpdateInterval(interval);
          const subscription = source.addListener(callback);
          return () => subscription.remove();
        },
        vibrate: (pattern, repeat) => {
          if (Array.isArray(pattern)) startAndroidWaveform(pattern, repeat);
          else startContinuousVibration(pattern);
        },
        cancelVibration: stopContinuousVibration,
        scheduleHaptics: scheduleContinuousVibration,
        subscribeHaptics: subscribeContinuousVibration,
        onUpdate: (next) => {
          if (mounted.current) setSnapshot(next);
        },
        onFinish: (session) => {
          void persist(session, session.session.status === 'completed');
        },
      },
      protocol,
    );
    controller.current = instance;
    if (supportsLive) {
      const sensors = vibrationOnly ? [Accelerometer, Gyroscope] : [Gyroscope];
      void Promise.all(sensors.map((source) => sensorAccess(source))).then((access) => {
        if (mounted.current)
          setSensor(access.every((s) => s.available) ? 'available' : 'unavailable');
      });
    }
    const stateListener = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        cancelTest();
        instance.stop('aborted', `app_state:${state}`);
      }
    });
    const backListener = BackHandler.addEventListener('hardwareBackPress', () => {
      const stage = instance.getSnapshot().stage;
      if (stage === 'recording' || stage === 'countdown') {
        instance.stop('aborted', 'android_back');
        return true;
      }
      return false;
    });
    return () => {
      mounted.current = false;
      stateListener.remove();
      backListener.remove();
      cancelTest();
      instance.dispose();
    };
  }, [cancelTest, persist, protocol, vibrationOnly]);

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      return () => {
        focused.current = false;
        cancelTest();
        controller.current?.stop('aborted', 'screen_leave');
      };
    }, [cancelTest]),
  );

  const active = snapshot.stage === 'countdown' || snapshot.stage === 'recording';
  useEffect(() => {
    if (!active) return;
    let released = false;
    const tag = `pinch-session-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    void activateKeepAwakeAsync(tag)
      .then(() => {
        if (released) void deactivateKeepAwake(tag).catch(() => {});
      })
      .catch(() => {
        if (mounted.current)
          setActionError(
            '화면 켜짐을 유지하지 못했습니다. 측정 중 화면이 꺼지지 않도록 해 주세요.',
          );
      });
    return () => {
      released = true;
      void deactivateKeepAwake(tag).catch(() => {});
    };
  }, [active]);

  const start = async () => {
    if (
      !supportsLive ||
      sensor !== 'available' ||
      testing ||
      operation.current ||
      snapshot.stage !== 'ready'
    )
      return;
    const name = participantName.trim();
    if (!name && !vibrationOnly) {
      setActionError('측정할 사람의 이름을 입력해 주세요.');
      return;
    }
    operation.current = true;
    setBusy(true);
    setActionError(null);
    setSaveError(null);
    setFile(null);
    try {
      const [accel, gyro] = await Promise.all([
        sensorAccess(Accelerometer, true),
        sensorAccess(Gyroscope, true),
      ]);
      if (!mounted.current || !focused.current) return;
      if (AppState.currentState !== 'active')
        throw new Error('앱을 화면에 연 상태에서 다시 시작해 주세요.');
      if (
        vibrationOnly &&
        (!accel.available ||
          accel.permission !== 'granted' ||
          !gyro.available ||
          gyro.permission !== 'granted')
      )
        throw new Error('가속도계와 자이로 센서의 접근 권한을 확인해 주세요.');
      if (!gyro.available || gyro.permission !== 'granted')
        throw new Error('Z축 감쇠율 측정에 필요한 자이로 센서 접근 권한을 확인해 주세요.');
      prepareContinuousVibration(iosVibrationPreference);
      const started = controller.current?.start(
        {
          id: `live-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
          participant_name: name,
          data_origin: 'live',
          device: {
            model: device.trim() || detectedModel,
            detected_model: detectedModel,
            os: Platform.OS,
            os_version: String(Platform.Version),
            runtime: isRunningInExpoGo() ? 'expo_go' : __DEV__ ? 'development_build' : 'standalone',
            app_version: Constants.expoConfig?.version ?? null,
            expo_version: Constants.expoConfig?.sdkVersion ?? null,
            sensors: { accelerometer: accel, gyroscope: gyro },
          },
          setup: createMeasurementSetup(environment),
        },
        androidVibrationPreference,
        iosVibrationPreference,
      );
      if (!started) throw new Error('측정을 시작하지 못했습니다. 다시 시도해 주세요.');
    } catch (error) {
      if (mounted.current) setActionError(errorMessage(error));
    } finally {
      operation.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const testVibration = () => {
    if (!supportsLive || snapshot.stage !== 'ready' || testTimer.current || operation.current)
      return;
    setActionError(null);
    try {
      prepareContinuousVibration(iosVibrationPreference);
      startContinuousVibration(
        800,
        protocol.haptic_intensity,
        protocol.haptic_sharpness,
        iosVibrationPreference,
      );
      setTesting(true);
      testTimer.current = setTimeout(cancelTest, 800);
    } catch (error) {
      try {
        stopContinuousVibration();
      } catch {
        /* Report the original test failure. */
      }
      setActionError(errorMessage(error));
    }
  };

  const showReplay = () => {
    if (snapshot.stage !== 'ready' || operation.current) return;
    cancelTest();
    setActionError(null);
    const session = createDampingExample();
    setSnapshot({
      stage: 'saving',
      elapsed_ms: session.session.actual_duration_ms,
      countdown: 0,
      session,
    });
    void persist(session);
  };

  const importReplay = async () => {
    if (snapshot.stage !== 'ready' || operation.current) return;
    operation.current = true;
    cancelTest();
    setBusy(true);
    setActionError(null);
    try {
      const json = await pickSessionJson();
      if (json === null || !mounted.current) return;
      const session = importDamping(JSON.parse(json));
      setSnapshot({
        stage: 'saving',
        elapsed_ms: session.session.actual_duration_ms,
        countdown: 0,
        session,
      });
      await persist(session);
    } catch (error) {
      if (mounted.current) setActionError(errorMessage(error));
    } finally {
      operation.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const updateObservation = (field: 'phone_moved' | 'extra_contact', value: boolean) => {
    if (!sessionRef.current || operation.current) return;
    const updated = reanalyzeDamping({
      ...sessionRef.current,
      observations: { ...sessionRef.current.observations, [field]: value },
    });
    setSnapshot((current) => ({ ...current, session: updated }));
    void persist(updated);
  };

  const share = async () => {
    if (!file || !sessionRef.current || operation.current) return;
    operation.current = true;
    setBusy(true);
    try {
      await presentShare(file, sessionRef.current);
    } finally {
      operation.current = false;
      if (mounted.current) setBusy(false);
    }
  };

  const reset = () => {
    if (operation.current || !file) return;
    cancelTest();
    controller.current?.reset();
    sessionRef.current = null;
    setSnapshot(INITIAL);
    setFile(null);
    setSaveError(null);
    setActionError(null);
  };

  return {
    ...snapshot,
    supportsLive,
    sensor,
    file,
    saveError,
    actionError,
    busy,
    testing,
    androidVibrationPreference,
    setAndroidVibrationPreference,
    iosVibrationPreference,
    setIOSVibrationPreference,
    start,
    testVibration,
    showReplay,
    importReplay,
    updateObservation,
    share,
    reset,
    stop: () => controller.current?.stop(),
    retrySave: () => {
      if (sessionRef.current && !operation.current) void persist(sessionRef.current);
    },
  };
}
