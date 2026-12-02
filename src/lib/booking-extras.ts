/** Small helpers for the booking confirmation. */

const pad = (n: number) => String(n).padStart(2, '0');
const utcStamp = (d: Date) =>
  `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}00Z`;

/** "Add to calendar" link (Google Calendar template; opens in the browser or the Google Calendar app). */
export function calendarUrl({ title, start, minutes, location }: { title: string; start: string; minutes: number; location: string | null }) {
  const s = new Date(start);
  const e = new Date(s.getTime() + minutes * 60_000);
  const q = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${utcStamp(s)}/${utcStamp(e)}` });
  if (location) q.set('location', location);
  return `https://calendar.google.com/calendar/render?${q.toString()}`;
}
