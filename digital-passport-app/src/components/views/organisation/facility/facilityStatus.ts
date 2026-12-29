import type { TelemetryResponse } from '../../../../api/client';

export type StatusTone = 'ok' | 'warn' | 'bad' | 'neutral';

export interface FacilityStatus {
  key: string;
  label: string;
  tone: StatusTone;
  detail: string;
}

export interface StatusInput {
  hasSource: boolean;
  /** undefined while the first request is in flight */
  response?: TelemetryResponse;
  error?: string;
  now?: number;
}

function ago(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  return `${Math.round(s / 3600)} h ago`;
}

/**
 * Derives a facility's data status from live telemetry state. Nothing is assumed:
 * a facility without a source has no status, and an unreachable API is reported
 * as unavailable rather than guessed.
 */
export function deriveFacilityStatus({ hasSource, response, error, now = Date.now() }: StatusInput): FacilityStatus {
  if (!hasSource) {
    return { key: 'no-source', label: 'No source', tone: 'neutral', detail: 'No telemetry gateway is configured for this facility.' };
  }
  if (error) {
    return { key: 'unavailable', label: 'Status unavailable', tone: 'neutral', detail: error };
  }
  if (!response) {
    return { key: 'checking', label: 'Checking…', tone: 'neutral', detail: 'Checking telemetry status.' };
  }

  const sub = response.subscription?.state;
  switch (sub) {
    case 'credential_error':
      return { key: 'credential-error', label: 'Credential error', tone: 'bad', detail: 'The broker rejected the saved credentials. Update the gateway password.' };
    case 'facility_unavailable':
      return { key: 'facility-unavailable', label: 'Facility unavailable', tone: 'bad', detail: 'The subscription could not confirm this facility exists.' };
    case 'storage_error':
      return { key: 'storage-error', label: 'Storage error', tone: 'bad', detail: 'Readings are arriving but could not be stored.' };
    case 'disconnected':
      return { key: 'disconnected', label: 'Disconnected', tone: 'bad', detail: 'The connection to the MQTT broker was lost. Reconnecting.' };
    case 'stopped':
      return { key: 'stopped', label: 'Stopped', tone: 'warn', detail: 'The subscription is not running.' };
  }

  const reading = response.readings?.[0];
  if (reading) {
    const age = now - Date.parse(reading.received_at);
    const when = `Last reading ${ago(age)} (server receipt time).`;
    if (reading.parse_error) return { key: 'invalid', label: 'Latest message invalid', tone: 'warn', detail: `${when} Latest message: ${reading.parse_error}. Other meter readings may still be available below.` };
    if (response.status === 'stale' || age > (response.stale_after_seconds || 120) * 1000) {
      return { key: 'stale', label: 'Stale', tone: 'warn', detail: `${when} No data within the stale threshold.` };
    }
    if (reading.retained) return { key: 'retained', label: 'Retained data only', tone: 'warn', detail: `${when} Only a retained broker message has been seen.` };
    return { key: 'receiving', label: 'Receiving', tone: 'ok', detail: when };
  }

  if (sub === 'subscribed' || sub === 'receiving') {
    return { key: 'awaiting-first', label: 'Awaiting first reading', tone: 'warn', detail: 'Subscribed to the broker; no readings have arrived yet.' };
  }
  return { key: 'connecting', label: 'Connecting', tone: 'warn', detail: 'Connecting to the MQTT broker.' };
}
