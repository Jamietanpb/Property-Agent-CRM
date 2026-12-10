// Viewing windows, double-booking, outcomes and feedback (§3.5, §3.6, §5.8). Pure.
import { toDate, toISO, isSameLocalDay } from './dates.js';
import { ValidationError, createViewing } from './models.js';

const MIN = 60 * 1000;

export function viewingWindow(v) {
  const start = toDate(v.startAt).getTime();
  const end = v.endAt ? toDate(v.endAt).getTime() : start + (v.durationMin ?? 30) * MIN;
  return { start, end };
}

/** Half-open intervals: touching edges do not overlap. */
export function overlaps(a, b) {
  const x = viewingWindow(a);
  const y = viewingWindow(b);
  return x.start < y.end && y.start < x.end;
}

const byStart = (a, b) => toDate(a.startAt).getTime() - toDate(b.startAt).getTime();

export function findConflicts(candidate, viewings) {
  return (viewings || [])
    .filter((v) => v && !(candidate.id != null && v.id === candidate.id) && v.outcome === 'Scheduled' && overlaps(candidate, v))
    .sort(byStart);
}

const CORRECTIONS = { Done: 'No-show', 'No-show': 'Done' };
const FROM_SCHEDULED = ['Done', 'No-show', 'Rescheduled', 'Cancelled'];

/** -> { viewing, newViewing|null }. Throws ValidationError on invalid transitions. */
export function applyOutcome(viewing, outcome, { now = new Date(), newStartAt } = {}) {
  const from = viewing.outcome;
  if (!FROM_SCHEDULED.includes(outcome)) {
    throw new ValidationError({ outcome: `Invalid outcome: ${outcome}` });
  }
  if (from === 'Scheduled') {
    // any of FROM_SCHEDULED is fine
  } else if (CORRECTIONS[from] !== outcome) {
    // SPEC-GAP: setting the same non-Scheduled outcome again (e.g. Done -> Done) is also rejected.
    throw new ValidationError({ outcome: `Cannot change outcome from ${from} to ${outcome}` });
  }
  const at = toISO(now);
  let newViewing = null;
  let updated = { ...viewing, outcome, outcomeAt: at, updatedAt: at };
  if (outcome === 'Rescheduled') {
    if (newStartAt == null || newStartAt === '') {
      throw new ValidationError({ newStartAt: 'New date and time is required' });
    }
    newViewing = createViewing({
      leadId: viewing.leadId,
      listingId: viewing.listingId,
      startAt: newStartAt,
      durationMin: viewing.durationMin,
      notes: viewing.notes,
      rescheduledFromId: viewing.id,
    }, now);
    updated = { ...updated, rescheduledToId: newViewing.id };
  }
  return { viewing: updated, newViewing };
}

export function validateFeedback(feedback) {
  const e = {};
  const rating = feedback?.rating == null || feedback.rating === '' ? NaN : Number(feedback.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) e.rating = 'Rating must be 1–5';
  if (feedback?.nextAction == null || String(feedback.nextAction).trim() === '') e.nextAction = 'Next action is required';
  if (feedback?.nextActionDueAt == null || feedback.nextActionDueAt === '') e.nextActionDueAt = 'Due date is required';
  else {
    try { toDate(feedback.nextActionDueAt); } catch { e.nextActionDueAt = 'Invalid due date'; }
  }
  return { ok: Object.keys(e).length === 0, errors: e };
}

/** Stores normalised feedback; Scheduled -> Done. Only Scheduled/Done viewings accept feedback. */
export function applyFeedback(viewing, feedback, now = new Date()) {
  if (viewing.outcome !== 'Scheduled' && viewing.outcome !== 'Done') {
    throw new ValidationError({ outcome: `Feedback cannot be recorded for a ${viewing.outcome} viewing` });
  }
  const v = validateFeedback(feedback);
  if (!v.ok) throw new ValidationError(v.errors);
  const at = toISO(now);
  const clean = (s) => (s == null || String(s).trim() === '' ? null : String(s).trim());
  const fb = {
    rating: Number(feedback.rating),
    objections: clean(feedback.objections),
    nextAction: String(feedback.nextAction).trim(),
    nextActionDueAt: toISO(feedback.nextActionDueAt),
    notes: clean(feedback.notes),
    recordedAt: at,
  };
  const updated = { ...viewing, feedback: fb, updatedAt: at };
  if (viewing.outcome === 'Scheduled') {
    updated.outcome = 'Done';
    updated.outcomeAt = at;
  }
  return updated;
}

export function needsOutcome(viewing, now = new Date()) {
  return viewing?.outcome === 'Scheduled' && viewingWindow(viewing).end < toDate(now).getTime();
}

export function viewingsOnDay(viewings, day = new Date()) {
  return (viewings || [])
    .filter((v) => v && v.outcome !== 'Rescheduled' && v.outcome !== 'Cancelled' && isSameLocalDay(v.startAt, day))
    .sort(byStart);
}

export function upcomingViewings(viewings, now = new Date()) {
  const t = toDate(now).getTime();
  return (viewings || [])
    .filter((v) => v && v.outcome === 'Scheduled' && toDate(v.startAt).getTime() >= t)
    .sort(byStart);
}
