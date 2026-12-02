import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { View } from 'react-native';

import { StatusBadge } from '@/components/appointment-card';
import { DateStrip } from '@/components/date-strip';
import { SlotGrid } from '@/components/slot-grid';
import {
  Button,
  Card,
  Divider,
  EmptyState,
  ErrorBox,
  Field,
  Loading,
  Row,
  Screen,
  SectionTitle,
  Txt,
} from '@/components/ui';
import { useBusiness } from '@/context/auth';
import { useFocusData } from '@/hooks/use-focus-data';
import { useSlots } from '@/hooks/use-slots';
import {
  addDays,
  dayOf,
  formatDayLong,
  formatPhone,
  formatPrice,
  isValidTime,
  localToIso,
  timeOf,
  todayIn,
} from '@/lib/dates';
import { confirm } from '@/lib/dialogs';
import { errorMessage } from '@/lib/errors';
import { whatsappUrl, openUrl } from '@/lib/links';
import { supabase } from '@/lib/supabase';
import type { Appointment, AppointmentStatus } from '@/lib/types';
import { colors, spacing } from '@/theme';
import { withOwner } from '@/components/owner-gate';

function AppointmentDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const business = useBusiness();
  const tz = business.timezone;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rescheduling, setRescheduling] = useState(false);

  const { data: appt, loading, reload } = useFocusData(async () => {
    const { data, error: err } = await supabase.from('appointments_view').select('*').eq('id', id).maybeSingle();
    if (err) throw err;
    return data as Appointment | null;
  }, [id]);

  if (loading) return <Loading />;
  if (!appt) return <EmptyState icon="alert-circle-outline" title="התור לא נמצא" />;

  const isPast = new Date(appt.ends_at) < new Date();
  const when = `${formatDayLong(appt.local_date)} בשעה ${timeOf(appt.starts_at, tz)}`;

  async function setStatus(status: AppointmentStatus): Promise<boolean> {
    setError(null);
    setBusy(status);
    const { data, error: err } = await supabase.from('appointments').update({ status }).eq('id', appt!.id).select('id');
    setBusy(null);
    if (err || !data?.length) {
      setError(err ? errorMessage(err) : 'העדכון לא נשמר. נסו שוב.');
      return false;
    }
    reload();
    return true;
  }

  async function cancel() {
    const ok = await confirm('ביטול תור', `לבטל את התור של ${appt!.customer_name}?`, {
      confirmText: 'ביטול התור',
      cancelText: 'חזרה',
      destructive: true,
    });
    if (!ok) return;
    if (!(await setStatus('cancelled'))) return;
    const notify = await confirm('לעדכן את הלקוח/ה?', 'לשלוח הודעת וואטסאפ על ביטול התור?', {
      confirmText: 'שליחה',
      cancelText: 'לא עכשיו',
    });
    if (notify && appt?.customer_phone) {
      openUrl(
        whatsappUrl(appt.customer_phone, `היי ${appt!.customer_name}, התור שלך ב${business.name} ל${when} בוטל.`),
      );
    }
  }

  return (
    <Screen>
      <Card>
        <Row>
          <Txt variant="h2" style={{ flex: 1 }}>
            {appt.customer_name}
          </Txt>
          <StatusBadge status={appt.status} />
        </Row>
        {appt.status === 'cancelled' && appt.late_cancel ? (
          <Txt variant="small" bold color={colors.danger}>
            ביטול מאוחר · יש לגבות 50% מהמחיר
          </Txt>
        ) : null}
        {appt.customer_phone ? <Txt muted>{`\u2066${formatPhone(appt.customer_phone)}\u2069`}</Txt> : null}
        <Row style={{ flexWrap: 'wrap' }}>
          {appt.customer_phone ? (
            <Button small variant="secondary" icon="call-outline" title="חיוג" onPress={() => openUrl(`tel:${appt.customer_phone}`)} />
          ) : null}
          {appt.customer_phone ? (
            <Button
              small
              variant="secondary"
              icon="logo-whatsapp"
              title="וואטסאפ"
              onPress={() =>
                openUrl(
                  whatsappUrl(appt.customer_phone!, `היי ${appt.customer_name}, תזכורת לתור שלך ב${business.name} ${when}.`),
                )
              }
            />
          ) : null}
          <Button
            small
            variant="ghost"
            icon="person-outline"
            title="כרטיס לקוח"
            onPress={() => router.push({ pathname: '/customer/[id]', params: { id: appt.customer_id } })}
          />
        </Row>
      </Card>

      <Card>
        <Detail label="שירות" value={appt.service_name} />
        <Divider />
        <Detail label="מועד" value={when} />
        <Divider />
        <Detail label="עד" value={timeOf(appt.ends_at, tz)} />
        {appt.price !== null ? (
          <>
            <Divider />
            <Detail label="מחיר" value={formatPrice(appt.price)} />
          </>
        ) : null}
        <Divider />
        <Detail label="נקבע" value={appt.source === 'online' ? 'אונליין על ידי הלקוח/ה' : 'ידנית'} />
        {appt.notes ? (
          <>
            <Divider />
            <Detail label="הערות" value={appt.notes} />
          </>
        ) : null}
      </Card>

      <ErrorBox message={error} />

      {appt.status === 'booked' ? (
        rescheduling ? (
          <Reschedule appt={appt} onDone={() => { setRescheduling(false); reload(); }} onCancel={() => setRescheduling(false)} />
        ) : (
          <View style={{ gap: spacing.sm }}>
            {isPast ? (
              <Row>
                <Button
                  style={{ flex: 1 }}
                  title="הגיע/ה ✓"
                  loading={busy === 'completed'}
                  onPress={() => setStatus('completed')}
                />
                <Button
                  style={{ flex: 1 }}
                  variant="secondary"
                  title="לא הגיע/ה"
                  loading={busy === 'no_show'}
                  onPress={() => setStatus('no_show')}
                />
              </Row>
            ) : (
              <Button title="העברה למועד אחר" icon="swap-horizontal" variant="secondary" onPress={() => setRescheduling(true)} />
            )}
            <Button title="ביטול התור" variant="danger" loading={busy === 'cancelled'} onPress={cancel} />
          </View>
        )
      ) : (
        <Button
          title="החזרה לסטטוס ״נקבע״"
          variant="ghost"
          loading={busy === 'booked'}
          onPress={() => setStatus('booked')}
        />
      )}
    </Screen>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <Row style={{ alignItems: 'flex-start' }}>
      <Txt muted style={{ width: 70 }}>
        {label}
      </Txt>
      <Txt style={{ flex: 1 }}>{value}</Txt>
    </Row>
  );
}

function Reschedule({ appt, onDone, onCancel }: { appt: Appointment; onDone: () => void; onCancel: () => void }) {
  const business = useBusiness();
  const tz = business.timezone;
  const today = todayIn(tz);
  const [useCustomTime, setUseCustomTime] = useState(false);
  const [customTime, setCustomTime] = useState('');
  // Suggested times follow the booking window; a custom time may go up to two months ahead.
  const days = useMemo(
    () => Array.from({ length: useCustomTime ? 61 : business.max_days_ahead + 1 }, (_, i) => addDays(today, i)),
    [today, useCustomTime, business.max_days_ahead],
  );
  const [pickedDay, setDay] = useState(appt.local_date >= today ? appt.local_date : today);
  const day = days.includes(pickedDay) ? pickedDay : today;
  const [slot, setSlot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { slots, loading, error: slotsError } = useSlots(business.id, appt.service_id, day);

  const startsAt = useCustomTime ? (isValidTime(customTime) ? localToIso(day, customTime, tz) : null) : slot;

  async function save() {
    setError(null);
    if (!startsAt) return setError(useCustomTime ? 'הזינו שעה בפורמט 14:30' : 'בחרו שעה חדשה.');
    setBusy(true);
    const duration = new Date(appt.ends_at).getTime() - new Date(appt.starts_at).getTime();
    const { data, error: err } = await supabase
      .from('appointments')
      .update({ starts_at: startsAt, ends_at: new Date(new Date(startsAt).getTime() + duration).toISOString() })
      .eq('id', appt.id)
      .select('id');
    setBusy(false);
    if (err) setError(errorMessage(err));
    else if (!data?.length) setError('העדכון לא נשמר. נסו שוב.');
    else onDone();
  }

  return (
    <Card>
      <SectionTitle>העברה ל{formatDayLong(day)}</SectionTitle>
      <DateStrip days={days} selected={day} onSelect={(d) => { setDay(d); setSlot(null); }} />
      {appt.service_id ? (
        <>
          <SectionTitle
            action={
              <Button
                small
                variant="ghost"
                title={useCustomTime ? 'בחירה מהשעות הפנויות' : 'שעה אחרת'}
                onPress={() => {
                  setUseCustomTime((v) => !v);
                  setSlot(null);
                }}
              />
            }>
            שעה
          </SectionTitle>
          {useCustomTime ? (
            <Field
              label="שעת התחלה"
              value={customTime}
              onChangeText={setCustomTime}
              placeholder="14:30"
              keyboardType="numbers-and-punctuation"
              maxLength={5}
              hint="אפשר לקבוע גם מחוץ לשעות הפעילות. המערכת תמנע רק חפיפה עם תור אחר."
            />
          ) : (
            <SlotGrid error={slotsError} slots={slots} loading={loading} tz={tz} selected={slot} onSelect={setSlot} autoSelect={false} />
          )}
        </>
      ) : (
        <Txt muted>השירות של התור הזה נמחק, לכן אי אפשר להעביר אותו. בטלו וקבעו תור חדש.</Txt>
      )}
      {startsAt ? (
        <Txt variant="small" color={colors.primary}>
          מועד חדש: {formatDayLong(dayOf(startsAt, tz))} בשעה {`\u2066${timeOf(startsAt, tz)}\u2069`}
        </Txt>
      ) : null}
      <ErrorBox message={error} />
      <Row>
        <Button style={{ flex: 1 }} title="שמירה" onPress={save} loading={busy} disabled={!startsAt || !appt.service_id} />
        <Button style={{ flex: 1 }} title="ביטול" variant="ghost" onPress={onCancel} />
      </Row>
    </Card>
  );
}

export default withOwner(AppointmentDetails);
