import { useEffect, useState } from 'react';
import { getFacilityConsumption, type FacilityConsumption } from '../../../../api/client';

/** Discard old windows and cancelled responses before showing a new calculation. */
export function useFacilityConsumption(facilityId: string, period: number | { from: string; to: string }, enabled: boolean, pollMs?: number) {
  const [revision, setRevision] = useState(0);
  const hours = typeof period === 'number' ? period : undefined;
  const from = typeof period === 'number' ? '' : period.from;
  const to = typeof period === 'number' ? '' : period.to;
  const requestKey = `${facilityId}:${hours}:${from}:${to}:${revision}:${enabled}`;
  const [result, setResult] = useState<{
    key: string; data: FacilityConsumption | null; error: string;
  } | null>(null);

  useEffect(() => {
    if (!enabled || !pollMs) return;
    const timer = setInterval(() => setRevision(value => value + 1), pollMs);
    return () => clearInterval(timer);
  }, [enabled, pollMs]);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    getFacilityConsumption(facilityId, hours ?? { from, to }, controller.signal)
      .then(data => {
        if (!controller.signal.aborted) setResult({ key: requestKey, data, error: '' });
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setResult({ key: requestKey, data: null, error: error.message });
      });
    return () => controller.abort();
  }, [facilityId, hours, from, to, enabled, requestKey]);

  const current = enabled && result?.key === requestKey ? result : null;
  return {
    data: current?.data ?? null,
    error: current?.error ?? '',
    loading: enabled && !current,
    refresh: () => setRevision(value => value + 1),
  };
}
