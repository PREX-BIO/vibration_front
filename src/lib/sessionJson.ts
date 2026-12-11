import type { Session } from '../types/session';
import type { DampingSession } from '../types/damping';
import { isVibrationOnlyProtocol } from '../config/dampingProtocol';

export type ExportSession = Session | DampingSession;
export const exportSessionId = (session: ExportSession) =>
  'session' in session ? session.session.id : session.session_id;

function filenameModel(value: string | null | undefined) {
  if (typeof value !== 'string') return '';
  return value
    .normalize('NFKC')
    .replace(/[^A-Za-z0-9,]+/g, '-')
    .replace(/^[-,]+|[-,]+$/g, '');
}

export function sessionFilename(session: ExportSession) {
  const device =
    'session' in session
      ? session.device
      : { os: session.platform, model: session.device_model_note, detected_model: null };
  const model =
    device.os === 'synthetic'
      ? 'synthetic'
      : filenameModel(device.model) || filenameModel(device.detected_model) || 'unknown-model';
  const mode =
    'session' in session && isVibrationOnlyProtocol(session.config) ? 'vibration-only' : 'full';
  const started = 'session' in session ? session.session.started_at_utc : session.started_at_utc;
  const date = new Date(started).toISOString().replace(/[-:.]/g, '');
  return `${model}_${mode}_${date}.json`;
}

export function serializeSession(session: ExportSession) {
  return JSON.stringify(
    session,
    (_key, value: unknown) => (typeof value === 'number' && !Number.isFinite(value) ? null : value),
    2,
  );
}

export type SavedFile = { uri: string; filename: string };
