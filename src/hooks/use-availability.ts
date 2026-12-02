import { useEffect, useState } from 'react';

import { supabase } from '@/lib/supabase';

type DayRow = { day: string; first_slot: string | null; slot_count: number };

/**
 * Which of the given days have no free time at all for a service ("full"), plus the
 * first free slot across them, in one `get_day_availability` call (migration 0008).
 * Closed days are never "full". Used to mark full days in the day strip and for
 * "the next free time" on home. Bump `refreshKey` to load again.
 */
export function useAvailability(
  businessId: string | undefined,
  serviceId: string | null | undefined,
  days: string[],
  closed: Set<string>,
  refreshKey = 0,
) {
  const open = days.filter((d) => !closed.has(d));
  const from = open[0];
  const to = open[open.length - 1];
  const key = businessId && serviceId && open.length ? `${businessId}|${serviceId}|${open.join(',')}|${refreshKey}` : null;
  const [result, setResult] = useState<{ key: string; full: Set<string>; first: string | null } | null>(null);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    const openSet = new Set(key.split('|')[2].split(','));
    supabase
      .rpc('get_day_availability', { p_business_id: businessId, p_service_id: serviceId, p_from: from, p_to: to })
      .then(({ data, error }) => {
        if (cancelled) return;
        // On failure every day is unknown, not full.
        const rows = error ? [] : ((data as DayRow[] | null) ?? []).filter((r) => openSet.has(r.day));
        rows.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
        const full = new Set(rows.filter((r) => Number(r.slot_count) === 0).map((r) => r.day));
        const first = rows.find((r) => r.first_slot)?.first_slot ?? null;
        setResult({ key, full, first });
      });
    return () => {
      cancelled = true;
    };
  }, [key, businessId, serviceId, from, to]);

  const current = key && result?.key === key ? result : null;
  return { full: current?.full ?? EMPTY, first: current?.first ?? null, loading: !!key && !current };
}

const EMPTY = new Set<string>();
