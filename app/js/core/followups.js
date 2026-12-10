// Follow-up due logic, stale listings, backup due, dashboard and reminders (§3.7, §3.8, §3.11, §3.12). Pure.
import { toDate, startOfDay, endOfDay, daysBetween, localDateKey, formatTime, formatDate, DAY_MS } from './dates.js';
import { createFollowup } from './models.js';
import { needsOutcome, viewingsOnDay } from './viewings.js';

const ms = (x) => toDate(x).getTime();
const byDue = (a, b) => ms(a.dueAt) - ms(b.dueAt);

export function isOverdue(f, now = new Date()) {
  return f?.status === 'open' && ms(f.dueAt) < startOfDay(now).getTime();
}

export function isDueToday(f, now = new Date()) {
  if (f?.status !== 'open') return false;
  const t = ms(f.dueAt);
  return t >= startOfDay(now).getTime() && t <= endOfDay(now).getTime();
}

export function followupsDue(followups, now = new Date()) {
  const list = followups || [];
  return {
    overdue: list.filter((f) => isOverdue(f, now)).sort(byDue),
    today: list.filter((f) => isDueToday(f, now)).sort(byDue),
  };
}

export function followupFromFeedback(viewing, feedback, now = new Date()) {
  return createFollowup({
    title: feedback.nextAction,
    dueAt: feedback.nextActionDueAt,
    leadId: viewing.leadId,
    listingId: viewing.listingId,
    viewingId: viewing.id,
    source: 'feedback',
  }, now);
}

export function followupForNoShow(viewing, listing, now = new Date()) {
  const d = startOfDay(now);
  const due = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, 9, 0, 0, 0);
  return createFollowup({
    title: `Follow up no-show: ${listing?.address ?? 'viewing'}`,
    dueAt: due.toISOString(),
    leadId: viewing.leadId,
    listingId: viewing.listingId,
    viewingId: viewing.id,
    source: 'no-show',
  }, now);
}

/** Active listings whose last activity (or createdAt) is older than staleDays*24h. Oldest first. */
export function staleListings(listings, now = new Date(), staleDays = 14) {
  const days = typeof staleDays === 'number' && Number.isFinite(staleDays) ? staleDays : 14;
  const t = ms(now);
  const cutoff = t - days * DAY_MS;
  const out = [];
  for (const listing of listings || []) {
    if (listing?.status !== 'Available' && listing?.status !== 'Under offer') continue;
    const ref = listing.lastActivityAt ?? listing.createdAt;
    if (!ref) continue;
    const r = ms(ref);
    if (r < cutoff) out.push({ listing, daysSince: Math.floor((t - r) / DAY_MS), _r: r });
  }
  return out.sort((a, b) => a._r - b._r).map(({ listing, daysSince }) => ({ listing, daysSince }));
}

export function isBackupDue(settings, counts = {}, now = new Date()) {
  const last = settings?.lastBackupAt;
  if (!last) {
    return { due: ((counts.leads || 0) + (counts.listings || 0)) > 0, daysSince: null };
  }
  const diff = ms(now) - ms(last);
  const days = settings?.backupReminderDays ?? 7;
  return { due: diff >= days * DAY_MS, daysSince: Math.floor(diff / DAY_MS) };
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** '2 viewings today · 3 follow-ups due (1 overdue) · 1 stale listing' | 'All clear today' */
export function digestLine(counts = {}) {
  const viewingsToday = counts.viewingsToday || 0;
  const overdue = counts.overdue || 0;
  const dueToday = counts.dueToday || 0;
  const stale = counts.stale || 0;
  const parts = [];
  if (viewingsToday) parts.push(`${plural(viewingsToday, 'viewing')} today`);
  const fu = overdue + dueToday;
  if (fu) parts.push(`${plural(fu, 'follow-up')} due${overdue ? ` (${overdue} overdue)` : ''}`);
  if (stale) parts.push(plural(stale, 'stale listing'));
  // SPEC-GAP: pendingOutcomes is counted but not part of the line (spec format has 3 parts).
  return parts.length ? parts.join(' · ') : 'All clear today';
}

export function buildDashboard({ leads = [], listings = [], viewings = [], followups = [], settings = {} } = {}, now = new Date()) {
  const leadById = new Map(leads.map((l) => [l.id, l]));
  const listingById = new Map(listings.map((l) => [l.id, l]));
  const leadOf = (id) => (id != null && leadById.get(id)) || null;
  const listingOf = (id) => (id != null && listingById.get(id)) || null;

  const todayViewings = viewingsOnDay(viewings, now)
    .map((viewing) => ({ viewing, lead: leadOf(viewing.leadId), listing: listingOf(viewing.listingId) }));
  const pendingOutcomes = viewings.filter((v) => needsOutcome(v, now))
    .sort((a, b) => ms(a.startAt) - ms(b.startAt))
    .map((viewing) => ({ viewing, lead: leadOf(viewing.leadId), listing: listingOf(viewing.listingId) }));
  const due = followupsDue(followups, now);
  const overdue = due.overdue.map((followup) => ({
    followup, lead: leadOf(followup.leadId), listing: listingOf(followup.listingId),
    daysOverdue: daysBetween(followup.dueAt, now),
  }));
  const dueToday = due.today.map((followup) => ({
    followup, lead: leadOf(followup.leadId), listing: listingOf(followup.listingId),
  }));
  const stale = staleListings(listings, now, settings?.staleDays ?? 14);
  const backup = isBackupDue(settings, { leads: leads.length, listings: listings.length }, now);
  const counts = {
    viewingsToday: todayViewings.length,
    overdue: overdue.length,
    dueToday: dueToday.length,
    stale: stale.length,
    pendingOutcomes: pendingOutcomes.length,
  };
  return { todayViewings, pendingOutcomes, overdue, dueToday, stale, backup, digest: { line: digestLine(counts), counts } };
}

/** -> [{ key, title, body, tag }] not yet in settings.notifiedKeys */
export function computeDueReminders({ viewings = [], followups = [], leads = [], listings = [], settings = {} } = {}, now = new Date()) {
  const notified = new Set(settings?.notifiedKeys || []);
  const t = ms(now);
  const mins = settings?.viewingReminderMinutes ?? 60;
  const leadById = new Map(leads.map((l) => [l.id, l]));
  const listingById = new Map(listings.map((l) => [l.id, l]));
  const out = [];
  const add = (key, title, body) => { if (!notified.has(key)) out.push({ key, title, body, tag: key }); };

  const upcoming = viewings
    .filter((v) => v?.outcome === 'Scheduled')
    .filter((v) => { const s = ms(v.startAt); return s - mins * 60000 <= t && t < s; })
    .sort((a, b) => ms(a.startAt) - ms(b.startAt));
  for (const v of upcoming) {
    const lead = leadById.get(v.leadId);
    const listing = listingById.get(v.listingId);
    add(`viewing:${v.id}`, `Viewing at ${formatTime(v.startAt)}`,
      `${lead?.name ?? 'Unknown lead'} · ${listing?.address ?? 'Unknown listing'}`);
  }

  const dayKey = localDateKey(now);
  const due = followupsDue(followups, now);
  const dueList = [...due.overdue, ...due.today];
  if (dueList.length) {
    // SPEC-GAP: body = first 3 titles (overdue first) joined with ', '.
    add(`followups:${dayKey}`, `${plural(dueList.length, 'follow-up')} due`,
      dueList.slice(0, 3).map((f) => f.title).join(', '));
  }

  // SPEC-GAP: digest title is 'Today: <formatDate(now)>'; body is the digest line.
  const dash = buildDashboard({ leads, listings, viewings, followups, settings }, now);
  add(`digest:${dayKey}`, `Today: ${formatDate(now)}`, dash.digest.line);
  return out;
}
