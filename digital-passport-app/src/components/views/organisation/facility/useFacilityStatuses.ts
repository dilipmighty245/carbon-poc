import { useEffect, useRef, useState } from 'react';
import { getFacilityLatest, type TelemetryResponse } from '../../../../api/client';

export interface StatusEntry { response?: TelemetryResponse; error?: string }

const POLL_MS = 10_000;

/** Polls /telemetry/latest for each facility that has a telemetry source. */
export function useFacilityStatuses(facilityIds: string[]): Record<string, StatusEntry> {
  const [entries, setEntries] = useState<Record<string, StatusEntry>>({});
  const key = facilityIds.slice().sort().join('|');
  const idsRef = useRef<string[]>([]);
  idsRef.current = facilityIds;

  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      await Promise.all(idsRef.current.map(async (id) => {
        try {
          const response = await getFacilityLatest(id, controller.signal);
          if (!controller.signal.aborted) setEntries(prev => ({ ...prev, [id]: { response } }));
        } catch (err) {
          if (!controller.signal.aborted) {
            setEntries(prev => ({ ...prev, [id]: { error: err instanceof Error ? err.message : 'Status unavailable' } }));
          }
        }
      }));
      if (!controller.signal.aborted) timer = setTimeout(poll, POLL_MS);
    };
    poll();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [key]);

  return entries;
}
