// Pure date helpers. Local-time aware, no Intl, no DOM.

const DAY_MS = 24 * 60 * 60 * 1000;
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DATE_ONLY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const pad2 = (n) => String(n).padStart(2, '0');

/** Date | ISO string | ms -> new Date. Throws on invalid input. */
export function toDate(x) {
  let d;
  if (x instanceof Date) d = new Date(x.getTime());
  else if (typeof x === 'number') d = new Date(x);
  else if (typeof x === 'string') {
    // SPEC-GAP: a bare 'YYYY-MM-DD' is read as LOCAL midnight (not UTC) so date-only values
    // (e.g. consentDate) display on the intended day.
    const m = DATE_ONLY_RE.exec(x.trim());
    d = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(x);
  } else {
    throw new Error(`Invalid date: ${String(x)}`);
  }
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid date: ${String(x)}`);
  return d;
}

export function toISO(x) {
  return toDate(x).toISOString();
}

export function startOfDay(x) {
  const d = toDate(x);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
}

export function endOfDay(x) {
  const d = toDate(x);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
}

export function addMinutes(x, n) {
  return new Date(toDate(x).getTime() + n * 60 * 1000);
}

/** Calendar-day addition in local time (keeps wall-clock time across DST). */
export function addDays(x, n) {
  const d = toDate(x);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n,
    d.getHours(), d.getMinutes(), d.getSeconds(), d.getMilliseconds());
}

export function isSameLocalDay(a, b) {
  const x = toDate(a);
  const y = toDate(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
}

/** Whole local calendar days from a to b (b later -> positive). DST-safe via rounding. */
export function daysBetween(a, b) {
  return Math.round((startOfDay(b).getTime() - startOfDay(a).getTime()) / DAY_MS);
}

export function localDateKey(x) {
  const d = toDate(x);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/** ('2026-12-14', '15:00') -> ISO (UTC) for that local wall-clock time. */
export function fromDateTimeInputs(dateStr, timeStr = '09:00') {
  const dm = DATE_ONLY_RE.exec(String(dateStr ?? '').trim());
  if (!dm) throw new Error(`Invalid date input: ${String(dateStr)}`);
  const t = timeStr == null || String(timeStr).trim() === '' ? '09:00' : String(timeStr).trim();
  const tm = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(t);
  if (!tm) throw new Error(`Invalid time input: ${String(timeStr)}`);
  const h = Number(tm[1]);
  const mi = Number(tm[2]);
  if (h > 23 || mi > 59) throw new Error(`Invalid time input: ${String(timeStr)}`);
  const d = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), h, mi, Number(tm[3] || 0), 0);
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid date input: ${String(dateStr)}`);
  return d.toISOString();
}

export function toDateInputValue(x) {
  return localDateKey(x);
}

export function toTimeInputValue(x) {
  const d = toDate(x);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

/** 'Sat, 14 Dec 2026' */
export function formatDate(x) {
  const d = toDate(x);
  return `${DAY_NAMES[d.getDay()]}, ${d.getDate()} ${MONTH_NAMES[d.getMonth()]} ${d.getFullYear()}`;
}

/** '14 Dec' */
export function formatShortDate(x) {
  const d = toDate(x);
  return `${d.getDate()} ${MONTH_NAMES[d.getMonth()]}`;
}

/** '3:00 pm', '12:00 pm' (noon), '12:05 am' */
export function formatTime(x) {
  const d = toDate(x);
  const h = d.getHours();
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad2(d.getMinutes())} ${h < 12 ? 'am' : 'pm'}`;
}

/** 'Sat, 14 Dec 2026, 3:00 pm' */
export function formatDateTime(x) {
  return `${formatDate(x)}, ${formatTime(x)}`;
}

/** Day granularity: 'today' | 'tomorrow' | 'yesterday' | 'in 3d' | '3d ago' */
export function formatRelative(x, now = new Date()) {
  const d = daysBetween(now, x);
  if (d === 0) return 'today';
  if (d === 1) return 'tomorrow';
  if (d === -1) return 'yesterday';
  return d > 0 ? `in ${d}d` : `${-d}d ago`;
}

export { DAY_MS };
