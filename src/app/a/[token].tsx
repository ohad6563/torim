import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { StatusBadge } from '@/components/appointment-card';
import { DateStrip } from '@/components/date-strip';
import { SlotGrid } from '@/components/slot-grid';
import { Button, Card, EmptyState, ErrorBox, Loading, Row, Screen, Txt } from '@/components/ui';
import { useSlots } from '@/hooks/use-slots';
import { addDays, dayOf, formatDayLong, formatPhone, formatPrice, timeOf, todayIn } from '@/lib/dates';
import { haptics } from '@/lib/haptics';
import { confirm } from '@/lib/dialogs';
import { errorMessage } from '@/lib/errors';
import { supabase } from '@/lib/supabase';
import type { PublicAppointment } from '@/lib/types';

import { colors, spacing } from '@/theme';

/** Extra fields returned by get_appointment_by_token since migration 0008. */
type Appt = PublicAppointment & {
  business_id?: string;
  service_id?: string | null;
  max_days_ahead?: number;
  late_cancel?: boolean;
};

const HOUR = 3_600_000;

/**
 * Customer's appointment page: view, move or cancel, following the studio's policy:
 * more than 24h before — move to any free time or cancel free; 24h–2h before — cancel
 * costs 50%, or move to another time the same day; under 2h — cancel costs 50%.
 */
export default function MyAppointment() {
  const { token } = useLocalSearchParams<{ token: string }>();
  const [appt, setAppt] = useState<Appt | null>(null);
  const [moving, setMoving] = useState(false);
  const [pickedDay, setPickedDay] = useState('');
  const [slot, setSlot] = useState<string | null>(null);
  // Time of the last load; the policy window is measured from it (no clock reads during render).
  const [now, setNow] = useState(() => Date.now());
  const validToken = /^[0-9a-f-]{36}$/i.test(String(token));
  const [loading, setLoading] = useState(validToken);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [version, setVersion] = useState(0);
  const load = () => setVersion((v) => v + 1);

  useEffect(() => {
    if (!validToken) return;
    let cancelled = false;
    supabase.rpc('get_appointment_by_token', { p_token: token }).then(({ data, error: err }) => {
      if (cancelled) return;
      if (err) {
        setError(errorMessage(err));
        setLoading(false);
        return;
      }
      setAppt(((Array.isArray(data) ? data[0] : data) as Appt | undefined) ?? null);
      setNow(Date.now());
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [token, validToken, version]);

  const tz = appt?.timezone ?? 'Asia/Jerusalem';
  const msLeft = appt ? new Date(appt.starts_at).getTime() - now : 0;
  const sameDayOnly = msLeft < 24 * HOUR;
  const apptDay = appt ? dayOf(appt.starts_at, tz) : '';
  const days = useMemo(() => {
    if (!appt) return [];
    if (sameDayOnly) return [apptDay];
    const today = todayIn(tz);
    return Array.from({ length: (appt.max_days_ahead ?? 30) + 1 }, (_, i) => addDays(today, i));
  }, [appt, sameDayOnly, apptDay, tz]);
  const day = pickedDay || apptDay;
  const { slots, loading: slotsLoading, error: slotsError } = useSlots(
    moving ? appt?.business_id : undefined,
    appt?.service_id ?? null,
    day,
  );
  // The appointment's own time isn't a "move".
  const freeSlots = slots?.filter((s) => appt && new Date(s).getTime() !== new Date(appt.starts_at).getTime()) ?? null;

  if (loading) return <Loading />;
  if (!appt) {
    return (
      <Screen>
        <EmptyState
          icon={error ? 'cloud-offline-outline' : 'search-outline'}
          title={error ? 'אין חיבור כרגע' : 'התור לא נמצא'}
          message={error ?? 'ייתכן שהקישור שגוי.'}
          action={error ? <Button title="נסו שוב" onPress={load} /> : undefined}
        />
      </Screen>
    );
  }

  const isFuture = msLeft > 0;
  const active = appt.status === 'booked' && isFuture;
  const lateFee = msLeft < 24 * HOUR;
  const canMove = active && msLeft >= 2 * HOUR && !!appt.service_id;
  const fee = appt.price !== null ? formatPrice(Math.round(appt.price / 2)) : '50% ממחיר הטיפול';

  async function cancel() {
    const ok = lateFee
      ? await confirm(
          'ביטול פחות מ־24 שעות לפני התור',
          `לפי מדיניות הסטודיו, ביטול בשלב הזה כרוך בתשלום חצי ממחיר הטיפול (${fee}).${canMove ? ' אפשר במקום זה להעביר את התור לשעה אחרת היום.' : ''}`,
          { confirmText: `ביטול בתשלום ${fee}`, cancelText: 'חזרה', destructive: true },
        )
      : await confirm('ביטול התור', 'בטוח לבטל את התור? הביטול ללא עלות.', {
          confirmText: 'ביטול התור',
          cancelText: 'חזרה',
          destructive: true,
        });
    if (!ok) return;
    setBusy(true);
    const { data, error: err } = await supabase.rpc('cancel_appointment_with_policy', { p_token: token, p_accept_fee: lateFee });
    setBusy(false);
    if (err) setError(errorMessage(err));
    else if (!data) setError('אי אפשר לבטל את התור הזה. צרו קשר עם העסק.');
    else load();
  }

  async function move() {
    if (!slot) return;
    setBusy(true);
    const { error: err } = await supabase.rpc('reschedule_appointment_by_token', { p_token: token, p_starts_at: slot });
    setBusy(false);
    if (err) return setError(errorMessage(err));
    haptics.success();
    setMoving(false);
    setSlot(null);
    load();
  }

  return (
    <Screen>
      <Card style={{ gap: spacing.md }}>
        <Row>
          <Txt variant="h2" style={{ flex: 1 }}>
            {appt.business_name}
          </Txt>
          <StatusBadge status={appt.status} />
        </Row>
        <Row gap={spacing.sm}>
          <Ionicons name="sparkles-outline" size={18} color={colors.primary} />
          <Txt>
            {appt.service_name}
            {appt.price !== null ? ` · ${formatPrice(appt.price)}` : ''}
          </Txt>
        </Row>
        <Row gap={spacing.sm}>
          <Ionicons name="calendar-outline" size={18} color={colors.primary} />
          <Txt>
            {formatDayLong(dayOf(appt.starts_at, tz))} בשעה {timeOf(appt.starts_at, tz)}
          </Txt>
        </Row>
        {appt.business_address ? (
          <Row gap={spacing.sm}>
            <Ionicons name="location-outline" size={18} color={colors.primary} />
            <Txt style={{ flex: 1 }}>{appt.business_address}</Txt>
          </Row>
        ) : null}
      </Card>

      {active ? (
        <Card style={styles.policy}>
          <Txt variant="small">
            {!lateFee
              ? 'אפשר להזיז או לבטל את התור ללא עלות עד 24 שעות לפניו.'
              : canMove
                ? `נשארו פחות מ־24 שעות לתור: ביטול כרוך בתשלום ${fee}. אפשר במקום זה להעביר את התור לשעה אחרת היום, עד שעתיים לפניו.`
                : `נשארו פחות משעתיים לתור: אי אפשר להזיז אותו, וביטול כרוך בתשלום ${fee}.`}
          </Txt>
        </Card>
      ) : appt.status === 'cancelled' && appt.late_cancel ? (
        <Card style={styles.policy}>
          <Txt variant="small">התור בוטל פחות מ־24 שעות לפני מועדו, ולכן יש לשלם {fee} לפי מדיניות הסטודיו.</Txt>
        </Card>
      ) : null}

      {moving ? (
        <Card style={{ gap: spacing.md }}>
          <Txt bold>{sameDayOnly ? 'שעה אחרת היום' : 'מועד חדש'}</Txt>
          {days.length > 1 ? (
            <DateStrip
              days={days}
              selected={day}
              onSelect={(d) => {
                setPickedDay(d);
                setSlot(null);
              }}
            />
          ) : null}
          <SlotGrid
            slots={freeSlots}
            loading={slotsLoading}
            error={slotsError}
            tz={tz}
            selected={slot}
            onSelect={setSlot}
            autoSelect={false}
            emptyText={sameDayOnly ? 'אין שעה פנויה אחרת היום.' : 'אין שעות פנויות ביום הזה.'}
          />
          <Button title={slot ? `העברה לשעה ${timeOf(slot, tz)}` : 'בחרו שעה'} disabled={!slot} onPress={move} loading={busy} />
          <Button title="חזרה" variant="ghost" onPress={() => setMoving(false)} />
        </Card>
      ) : null}

      <ErrorBox message={error} />

      <View style={styles.actions}>
        {appt.business_phone ? (
          <Button
            variant="secondary"
            icon="call-outline"
            title={`התקשרות לעסק · ${formatPhone(appt.business_phone)}`}
            onPress={() => Linking.openURL(`tel:${appt.business_phone}`).catch(() => {})}
          />
        ) : null}
        {appt.business_address ? (
          <Button
            variant="ghost"
            icon="navigate-outline"
            title="ניווט בוויז"
            onPress={() => Linking.openURL(`https://waze.com/ul?q=${encodeURIComponent(appt.business_address!)}`).catch(() => {})}
          />
        ) : null}
        {canMove && !moving ? (
          <Button variant="secondary" icon="time-outline" title={sameDayOnly ? 'העברה לשעה אחרת היום' : 'שינוי מועד'} onPress={() => setMoving(true)} />
        ) : null}
        {active && !moving ? (
          <Button variant="danger" title={lateFee ? `ביטול (בתשלום ${fee})` : 'ביטול התור'} onPress={cancel} loading={busy} />
        ) : null}
        <Button
          variant="ghost"
          title="קביעת תור נוסף"
          onPress={() => router.push({ pathname: '/b/[slug]', params: { slug: appt.business_slug } })}
        />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: { gap: spacing.sm },
  policy: { backgroundColor: colors.surfaceRaised },
});
