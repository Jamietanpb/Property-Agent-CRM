// Lead stage moves, auto-moves and board grouping (§3.4, §5.7). Pure.
import { toISO } from './dates.js';
import { STAGES, ValidationError } from './models.js';

export const STAGE_ORDER = STAGES;

const TEMP_RANK = { Hot: 0, Warm: 1, Cold: 2 };
const trimOrNull = (v) => (v == null ? null : String(v).trim() || null);

export function isActiveLead(lead) {
  return !!lead && lead.stage !== 'Won' && lead.stage !== 'Lost';
}

export function validateStageMove(lead, toStage, { lostReason } = {}) {
  const errors = {};
  if (!STAGES.includes(toStage)) errors.stage = 'Invalid stage';
  else if (toStage === 'Lost' && lead?.stage !== 'Lost' && !trimOrNull(lostReason)) errors.lostReason = 'Lost reason is required';
  return { ok: Object.keys(errors).length === 0, errors };
}

/** -> { lead, changed, summary }. Same-stage move is a no-op. Throws ValidationError. */
export function moveStage(lead, toStage, { lostReason, now = new Date(), auto = false } = {}) {
  void auto; // auto-ness is recorded by services in activity meta ({auto:true})
  const v = validateStageMove(lead, toStage, { lostReason });
  if (!v.ok) throw new ValidationError(v.errors);
  if (lead.stage === toStage) return { lead, changed: false, summary: null };
  const at = toISO(now);
  const reason = toStage === 'Lost' ? trimOrNull(lostReason) : null;
  const updated = {
    ...lead,
    stage: toStage,
    stageHistory: [...(lead.stageHistory || []), { stage: toStage, at, reason }],
    stageChangedAt: at,
    lostReason: reason,
    updatedAt: at,
  };
  const summary = `Stage: ${lead.stage} → ${toStage}${reason ? ` — ${reason}` : ''}`;
  return { lead: updated, changed: true, summary };
}

export function autoStageFor(lead, event) {
  const s = lead?.stage;
  if (event === 'contacted' && s === 'New') return 'Contacted';
  if (event === 'viewing_scheduled' && (s === 'New' || s === 'Contacted')) return 'Viewing';
  return null;
}

export function groupByStage(leads) {
  const groups = {};
  for (const s of STAGES) groups[s] = [];
  for (const lead of leads || []) if (groups[lead?.stage]) groups[lead.stage].push(lead);
  const ts = (l) => String(l.updatedAt ?? '');
  for (const s of STAGES) {
    groups[s].sort((a, b) =>
      (TEMP_RANK[a.temperature] ?? 3) - (TEMP_RANK[b.temperature] ?? 3) ||
      (ts(a) < ts(b) ? 1 : ts(a) > ts(b) ? -1 : 0));
  }
  return groups;
}
