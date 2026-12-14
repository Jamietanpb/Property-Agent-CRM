// Lead detail (spec §6.4 `#/leads/:id`). Also exports small shared helpers (note / follow-up / snooze /
// lost-reason modals, follow-up rows) used by the other D views, so no extra module is needed for the SW shell.
import { h, icon, setTitle, stageChip, tempChip, outcomeChip, statusChip, chip, emptyState, fmt } from '../dom.js';
import { getDB, on, emit } from '../state.js';
import { navigate } from '../router.js';
import { openModal, confirmDialog } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { field, showErrors, clearErrors } from '../components/form.js';
import { renderTimeline } from '../components/timeline.js';
import { callButton, whatsappButton } from '../contact.js';
import * as services from '../../core/services.js';
import { STAGES, LOST_REASONS } from '../../core/models.js';
import { isOverdue, isDueToday } from '../../core/followups.js';

export const title = 'Lead';

// ---------------------------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------------------------

export function isNotFound(e) {
  return /^Not found/.test(String(e?.message || ''));
}

export function reportError(e, fallback = 'Something went wrong') {
  console.error(e);
  toast(e?.name === 'ValidationError' ? Object.values(e.errors || {}).join(' ') || fallback : `${fallback}: ${e?.message || e}`, { type: 'error' });
}

/** "Not found" block with a link back. */
export function notFoundBlock(what, href, label) {
  return h('div', { class: 'empty', testid: 'not-found' },
    h('h2', {}, `${what} not found`),
    h('p', {}, 'It may have been deleted.'),
    h('a', { class: 'btn btn-primary', href }, label));
}

/** Clear a control's own error as soon as the user edits it. */
export function clearFieldErrorOnInput(form) {
  const handler = (e) => {
    const wrap = e.target.closest?.('.field, fieldset');
    if (!wrap || !wrap.classList.contains('has-error')) return;
    wrap.classList.remove('has-error');
    for (const el of wrap.querySelectorAll('.field-error')) el.remove();
    for (const el of wrap.querySelectorAll('[aria-invalid="true"]')) el.removeAttribute('aria-invalid');
  };
  form.addEventListener('input', handler);
  form.addEventListener('change', handler);
}

/** Section card with a heading (+ optional count / right-side actions). */
export function section({ title: t, testid, count, actions, cls }, ...children) {
  return h('section', { class: ['section', cls], testid },
    h('div', { class: 'section-head' },
      h('h2', { class: 'section-title' }, t, count != null ? h('span', { class: 'count' }, String(count)) : null),
      actions ? h('div', { class: 'cluster' }, actions) : null),
    ...children);
}

/** Modal to log a free-text note on a lead and/or listing. */
export function openNoteModal({ leadId = null, listingId = null } = {}) {
  const ta = h('textarea', { id: 'note-text', name: 'note', rows: 4, testid: 'note-input', placeholder: 'What happened?' });
  const err = h('p', { class: 'field-error', hidden: true, role: 'alert' });
  const body = h('div', { class: 'field' }, h('label', { for: 'note-text' }, 'Note'), ta, err);
  openModal({
    title: 'Log a note',
    body,
    testid: 'note-modal',
    actions: [
      { label: 'Cancel', variant: 'secondary', testid: 'btn-note-cancel' },
      {
        label: 'Save note', variant: 'primary', testid: 'btn-save-note',
        onClick: async () => {
          const text = ta.value.trim();
          if (!text) {
            err.textContent = 'Write a note first';
            err.hidden = false;
            ta.focus();
            return false;
          }
          try {
            await services.logInteraction(getDB(), { type: 'note', leadId, listingId, summary: text });
            emit('data-changed', { type: 'note' });
            toast('Note saved', { type: 'success' });
          } catch (e) {
            reportError(e, 'Could not save note');
            return false;
          }
          return undefined;
        },
      },
    ],
  });
  setTimeout(() => ta.focus(), 30);
}

/** Modal to create a follow-up (date + optional time, default 09:00). */
export function openFollowupModal({ leadId = null, listingId = null, defaultTitle = '' } = {}) {
  const tomorrow = fmt.toDateInputValue(fmt.addDays(new Date(), 1));
  const form = h('form', { class: 'form', novalidate: true, onSubmit: (e) => e.preventDefault() },
    field({ label: 'What to do', name: 'title', required: true, value: defaultTitle, placeholder: 'e.g. Send floor plan', testid: 'followup-title' }),
    h('div', { class: 'field-row' },
      field({ label: 'Due date', name: 'date', type: 'date', required: true, value: tomorrow, testid: 'followup-date' }),
      field({ label: 'Time', name: 'time', type: 'time', value: '09:00', hint: 'Optional, defaults to 9:00 am', testid: 'followup-time' })),
    field({ label: 'Notes', name: 'notes', type: 'textarea', testid: 'followup-notes' }));
  openModal({
    title: 'Add follow-up',
    body: form,
    testid: 'followup-modal',
    actions: [
      { label: 'Cancel', variant: 'secondary', testid: 'btn-followup-cancel' },
      {
        label: 'Save follow-up', variant: 'primary', testid: 'btn-save-followup',
        onClick: async () => {
          clearErrors(form);
          const titleV = form.elements.title.value.trim();
          const dateV = form.elements.date.value;
          const timeV = form.elements.time.value || '09:00';
          const errors = {};
          if (!titleV) errors.title = 'Title is required';
          if (!dateV) errors.date = 'Due date is required';
          if (Object.keys(errors).length) {
            showErrors(form, errors);
            return false;
          }
          try {
            await services.createFollowup(getDB(), {
              title: titleV,
              dueAt: fmt.fromDateTimeInputs(dateV, timeV),
              leadId, listingId,
              notes: form.elements.notes.value.trim() || null,
            });
            emit('data-changed', { type: 'followup' });
            toast('Follow-up added', { type: 'success' });
          } catch (e) {
            if (e?.name === 'ValidationError') {
              const { dueAt, ...rest } = e.errors || {};
              showErrors(form, { ...rest, ...(dueAt ? { date: dueAt } : {}) });
            } else reportError(e, 'Could not add follow-up');
            return false;
          }
          return undefined;
        },
      },
    ],
  });
}

/**
 * Snooze: +1 day, +3 days or a picked date. The new date is counted from today (an overdue item
 * snoozed +1 day lands on tomorrow), keeping the follow-up's time of day.
 * SPEC-GAP: §3.11 does not say what "+1 day" is relative to; today is the useful base.
 */
export function openSnoozeModal(followup) {
  const time = fmt.toTimeInputValue(followup.dueAt);
  const dateFromToday = (n) => fmt.fromDateTimeInputs(fmt.toDateInputValue(fmt.addDays(new Date(), n)), time);
  const doSnooze = async (dueAt, close) => {
    try {
      await services.snoozeFollowup(getDB(), followup.id, dueAt);
      emit('data-changed', { type: 'followup' });
      toast(`Moved to ${fmt.formatDate(dueAt)}`, { type: 'success' });
      close();
    } catch (e) {
      reportError(e, 'Could not snooze');
    }
  };
  const dateInput = h('input', { type: 'date', id: 'snooze-date', testid: 'snooze-date', value: fmt.toDateInputValue(fmt.addDays(new Date(), 7)) });
  let modal;
  const body = h('div', { class: 'stack' },
    h('p', { class: 'muted' }, followup.title),
    h('div', { class: 'action-bar' },
      h('button', { type: 'button', class: 'btn btn-secondary', testid: 'btn-snooze-1', onClick: () => doSnooze(dateFromToday(1), modal.close) }, '+1 day'),
      h('button', { type: 'button', class: 'btn btn-secondary', testid: 'btn-snooze-3', onClick: () => doSnooze(dateFromToday(3), modal.close) }, '+3 days')),
    h('div', { class: 'field' },
      h('label', { for: 'snooze-date' }, 'Or pick a date'),
      h('div', { class: 'cluster', style: 'flex-wrap:nowrap' },
        dateInput,
        h('button', {
          type: 'button', class: 'btn btn-primary', testid: 'btn-snooze-date',
          onClick: () => {
            if (!dateInput.value) {
              dateInput.focus();
              return;
            }
            doSnooze(fmt.fromDateTimeInputs(dateInput.value, time), modal.close);
          },
        }, 'Move'))));
  modal = openModal({ title: 'Snooze follow-up', body, testid: 'snooze-modal', actions: [{ label: 'Cancel', variant: 'secondary' }] });
  return modal;
}

/** Lost-reason modal (preset select + free text when "Other"). Resolves the reason or null if cancelled. */
export function askLostReason() {
  return new Promise((resolve) => {
    let result = null;
    const select = h('select', { id: 'lost-reason', name: 'lostReason', testid: 'lost-reason' },
      h('option', { value: '' }, 'Choose a reason…'),
      LOST_REASONS.map((r) => h('option', { value: r }, r)));
    const other = h('input', { type: 'text', id: 'lost-reason-other', testid: 'lost-reason-other', placeholder: 'Describe the reason' });
    const otherWrap = h('div', { class: 'field', hidden: true }, h('label', { for: 'lost-reason-other' }, 'Other reason'), other);
    const err = h('p', { class: 'field-error', testid: 'lost-reason-error', role: 'alert', hidden: true });
    select.addEventListener('change', () => {
      otherWrap.hidden = select.value !== 'Other';
      if (!otherWrap.hidden) other.focus();
    });
    const body = h('div', { class: 'stack' },
      h('div', { class: 'field' }, h('label', { for: 'lost-reason' }, 'Why was this lead lost?', h('span', { class: 'req', 'aria-hidden': 'true' }, ' *')), select),
      otherWrap, err);
    openModal({
      title: 'Move to Lost',
      body,
      testid: 'lost-modal',
      onClose: () => resolve(result),
      actions: [
        { label: 'Cancel', variant: 'secondary', testid: 'btn-cancel-lost' },
        {
          label: 'Move to Lost', variant: 'danger', testid: 'btn-confirm-lost',
          onClick: () => {
            const reason = select.value === 'Other' ? other.value.trim() || '' : select.value;
            if (!reason) {
              err.textContent = 'Lost reason is required';
              err.hidden = false;
              (select.value === 'Other' ? other : select).focus();
              return false;
            }
            result = reason;
            return undefined;
          },
        },
      ],
    });
  });
}

/** Move a lead to a stage (asks for the reason for Lost). Returns the updated lead or null. */
export async function moveLeadTo(lead, toStage) {
  if (!toStage || toStage === lead.stage) return null;
  let lostReason;
  if (toStage === 'Lost') {
    lostReason = await askLostReason();
    if (!lostReason) return null;
  }
  try {
    const updated = await services.moveLeadStage(getDB(), lead.id, toStage, { lostReason });
    emit('data-changed', { type: 'stage' });
    toast(`Moved to ${toStage}`, { type: 'success' });
    return updated;
  } catch (e) {
    reportError(e, 'Could not move lead');
    return null;
  }
}

// Rows with several actions wrap on narrow screens: the actions drop onto their own line instead of
// squeezing the text (inline styles because styles.css belongs to the shell package).
export const WRAP_ROW = 'flex-wrap:wrap;row-gap:8px';
export const WRAP_MAIN = 'flex:1 1 190px';
export const WRAP_ACTIONS = 'margin-left:auto;flex-wrap:wrap;justify-content:flex-end';

function dueLabel(f, now) {
  const time = fmt.formatTime(f.dueAt);
  if (isDueToday(f, now)) return `Today, ${time}`;
  return `${fmt.formatDate(f.dueAt)}, ${time}`;
}

/**
 * Follow-up row: title, due, overdue badge, Done + Snooze (+ optional extra nodes such as call/WhatsApp).
 * `context` is an optional line (e.g. lead name / address) under the title.
 */
export function followupRow(f, { now = new Date(), context, extra, href } = {}) {
  const overdue = isOverdue(f, now);
  const days = overdue ? fmt.daysBetween(f.dueAt, now) : 0;
  const titleEl = href ? h('a', { href }, f.title) : h('span', {}, f.title);
  return h('li', { class: ['row', overdue && 'is-overdue'], testid: 'followup-row', dataset: { id: f.id }, style: WRAP_ROW },
    h('div', { class: 'row-main', style: WRAP_MAIN },
      h('div', { class: 'row-title' }, titleEl),
      h('div', { class: 'row-sub' },
        overdue ? h('span', { class: 'badge is-overdue', testid: 'overdue-badge' }, `Overdue · ${days}d`) : null,
        overdue ? ' ' : null,
        dueLabel(f, now),
        context ? ` · ${context}` : null)),
    h('div', { class: 'row-actions', style: WRAP_ACTIONS },
      extra || null,
      h('button', {
        type: 'button', class: 'btn btn-secondary btn-sm', testid: 'btn-followup-snooze', title: 'Snooze',
        onClick: () => openSnoozeModal(f),
      }, icon('clock', { size: 18 }), h('span', { class: 'sr-only' }, 'Snooze'), h('span', { class: 'snooze-label', 'aria-hidden': 'true' }, 'Snooze')),
      h('button', {
        type: 'button', class: 'btn btn-primary btn-sm', testid: 'btn-followup-done', title: 'Mark done',
        onClick: async (e) => {
          e.currentTarget.disabled = true;
          try {
            await services.completeFollowup(getDB(), f.id);
            emit('data-changed', { type: 'followup_done' });
            toast('Follow-up done', {
              type: 'success',
              undo: async () => {
                try {
                  await services.reopenFollowup(getDB(), f.id);
                  emit('data-changed', { type: 'followup' });
                } catch (err) {
                  reportError(err, 'Could not undo');
                }
              },
            });
          } catch (err) {
            reportError(err, 'Could not complete follow-up');
          }
        },
      }, icon('check', { size: 18 }), 'Done')));
}

/** Match row used by lead detail (listing matches) and listing detail (lead matches). */
export function matchRow({ score, reasons = [], warnings = [] }, { title: t, href, sub, chips, actions }) {
  return h('li', { class: 'row match-row', testid: 'match-row', style: 'align-items:flex-start' },
    h('span', { class: 'score', testid: 'match-score', title: 'Match score' }, String(score)),
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title' }, h('a', { href }, t), chips || null),
      sub ? h('div', { class: 'row-sub' }, sub) : null,
      h('ul', { class: 'reasons', testid: 'match-reasons' },
        reasons.map((r) => h('li', {}, r)),
        warnings.filter((w) => !reasons.includes(w)).map((w) => h('li', { class: 'warnings' }, `⚠ ${w}`))),
      h('div', { class: 'cluster', style: 'margin-top:8px' }, actions)));
}

// ---------------------------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------------------------

function kv(pairs) {
  return h('dl', { class: 'kv' }, pairs.filter(Boolean).map(([k, v]) => [h('dt', {}, k), h('dd', {}, v ?? '—')]));
}

function moveToSelect(lead, onMoved) {
  const sel = h('select', { id: 'move-to-select', testid: 'move-to', 'aria-label': 'Move to stage', class: 'move-to' },
    STAGES.map((s) => h('option', { value: s }, s === lead.stage ? `Stage: ${s}` : `Move to ${s}`)));
  sel.value = lead.stage;
  sel.addEventListener('change', async () => {
    const to = sel.value;
    sel.value = lead.stage; // revert until the move is confirmed
    const updated = await moveLeadTo(lead, to);
    if (updated) onMoved(updated);
  });
  return sel;
}

export async function render(root, { params }) {
  const db = getDB();
  let seq = 0;

  async function draw() {
    const my = ++seq;
    let bundle;
    let listings;
    try {
      [bundle, listings] = await Promise.all([services.getLeadBundle(db, params.id), db.getAll('listings')]);
    } catch (e) {
      if (my !== seq) return;
      if (isNotFound(e)) {
        setTitle('Lead');
        root.replaceChildren(notFoundBlock('Lead', '#/leads', 'Back to leads'));
        return;
      }
      throw e;
    }
    if (my !== seq) return;
    const { lead, viewings, followups, activities, matches } = bundle;
    const listingById = new Map(listings.map((l) => [l.id, l]));
    const now = new Date();

    setTitle(lead.name, [{ label: 'Edit', icon: 'edit', href: `#/leads/${lead.id}/edit`, testid: 'btn-edit-top' }]);

    // Header
    const head = h('section', { class: 'section detail-head', testid: 'lead-header' },
      h('h2', { testid: 'lead-name' }, lead.name),
      h('div', { class: 'cluster' },
        stageChip(lead.stage),
        tempChip(lead.temperature),
        chip(lead.intent, lead.intent === 'Buy' ? 'sale' : 'rent'),
        h('span', { class: 'muted small', testid: 'lead-budget' }, fmt.formatBudget(lead))),
      lead.phone ? h('div', { class: 'muted', testid: 'lead-phone' }, fmt.formatPhone(lead.phone)) : null,
      lead.stage === 'Lost' && lead.lostReason
        ? h('div', { class: 'alert alert-info', testid: 'lost-reason-text' }, `Lost: ${lead.lostReason}`)
        : null,
      h('div', { class: 'action-bar' },
        callButton(lead, { label: 'Call' }),
        whatsappButton({ lead, label: 'WhatsApp' }),
        h('button', { type: 'button', class: 'btn btn-secondary', testid: 'btn-log-note', onClick: () => openNoteModal({ leadId: lead.id }) }, icon('note'), 'Note'),
        h('a', { class: 'btn btn-secondary', href: `#/viewings/new?leadId=${encodeURIComponent(lead.id)}`, testid: 'btn-schedule-viewing' }, icon('calendar'), 'Schedule viewing'),
        h('button', { type: 'button', class: 'btn btn-secondary', testid: 'btn-add-followup', onClick: () => openFollowupModal({ leadId: lead.id }) }, icon('bell'), 'Follow-up'),
        h('a', { class: 'btn btn-secondary', href: `#/leads/${lead.id}/edit`, testid: 'btn-edit' }, icon('edit'), 'Edit')),
      h('div', { class: 'field' },
        h('label', { class: 'sr-only', for: 'move-to-select' }, 'Pipeline stage'),
        moveToSelect(lead, () => draw())));

    // Details
    const details = section({ title: 'Details', testid: 'lead-details' },
      kv([
        ['Phone', lead.phone ? fmt.formatPhone(lead.phone) : null],
        ['Email', lead.email],
        ['Source', lead.source],
        ['Intent', lead.intent],
        [lead.intent === 'Rent' ? 'Budget (monthly)' : 'Budget', fmt.formatBudget(lead)],
        ['Min bedrooms', lead.minBedrooms != null ? fmt.formatBedrooms(lead.minBedrooms) + (lead.minBedrooms > 0 ? '+' : '') : 'Any'],
        ['Property types', lead.propertyTypes?.length ? lead.propertyTypes.join(', ') : 'Any'],
        ['Temperature', lead.temperature],
        ['Stage', lead.stage + (lead.stageChangedAt ? ` (since ${fmt.formatShortDate(lead.stageChangedAt)})` : '')],
        lead.stage === 'Lost' ? ['Lost reason', lead.lostReason] : null,
        ['Remarks', lead.remarks ? lead.remarks + (lead.remarksUpdatedAt ? ` (updated ${fmt.formatShortDate(lead.remarksUpdatedAt)})` : '') : null],
        ['PDPA consent', lead.consentGiven
          ? `Yes — ${lead.consentMethod || '?'}${lead.consentDate ? `, ${fmt.formatDate(lead.consentDate + 'T00:00:00')}` : ''}`
          : h('span', { class: 'badge badge-warn', testid: 'no-consent' }, 'No consent recorded')],
        lead.consentGiven && lead.consentNotes ? ['Consent notes', lead.consentNotes] : null,
        ['Created', fmt.formatDate(lead.createdAt)],
      ]));

    // Follow-ups
    const open = followups.filter((f) => f.status === 'open');
    const fuSection = section({
      title: 'Open follow-ups', testid: 'lead-followups', count: open.length,
      actions: h('button', { type: 'button', class: 'btn btn-ghost btn-sm', onClick: () => openFollowupModal({ leadId: lead.id }) }, icon('plus', { size: 18 }), 'Add'),
    }, open.length
      ? h('ul', { class: 'list' }, open.map((f) => followupRow(f, {
        now,
        context: f.listingId ? listingById.get(f.listingId)?.address : null,
      })))
      : emptyState('No open follow-ups.'));

    // Viewings
    const vSection = section({
      title: 'Viewings', testid: 'lead-viewings', count: viewings.length,
      actions: h('a', { class: 'btn btn-ghost btn-sm', href: `#/viewings/new?leadId=${encodeURIComponent(lead.id)}` }, icon('plus', { size: 18 }), 'Schedule'),
    }, viewings.length
      ? h('ul', { class: 'list' }, viewings.map((v) => h('li', {},
        h('a', { class: 'row', href: `#/viewings/${v.id}`, testid: 'lead-viewing-row' },
          h('div', { class: 'row-main' },
            h('div', { class: 'row-title' }, h('span', {}, listingById.get(v.listingId)?.address || '(deleted listing)')),
            h('div', { class: 'row-sub' }, fmt.formatDateTime(v.startAt), v.feedback ? ` · ★${v.feedback.rating}` : '')),
          h('div', { class: 'row-meta' }, outcomeChip(v.outcome))))))
      : emptyState('No viewings yet.'));

    // Matches
    const mSection = section({ title: 'Matching listings', testid: 'matches', count: matches.length },
      matches.length
        ? h('ul', { class: 'list' }, matches.map((m) => matchRow(m, {
          title: m.listing.address + (m.listing.unit ? ` ${m.listing.unit}` : ''),
          href: `#/listings/${m.listing.id}`,
          sub: [fmt.formatPrice(m.listing), fmt.formatBedrooms(m.listing.bedrooms), m.listing.propertyType].filter(Boolean).join(' · '),
          chips: m.listing.status !== 'Available' ? statusChip(m.listing.status) : null,
          actions: [
            h('a', {
              class: 'btn btn-secondary btn-sm', testid: 'btn-match-schedule',
              href: `#/viewings/new?leadId=${encodeURIComponent(lead.id)}&listingId=${encodeURIComponent(m.listing.id)}`,
            }, icon('calendar', { size: 18 }), 'Schedule viewing'),
            whatsappButton({ lead, listing: m.listing, templateName: 'New listing match', label: 'WhatsApp listing', testid: 'btn-match-whatsapp' }),
          ],
        })))
        : emptyState(lead.stage === 'Won' || lead.stage === 'Lost'
          ? 'This lead is closed, so no matches are shown.'
          : 'No listings match this lead yet.'));

    // Timeline
    const tSection = section({ title: 'Timeline', testid: 'lead-timeline' }, renderTimeline(activities));

    // Danger zone
    const danger = h('section', { class: 'danger-zone', testid: 'lead-danger-zone' },
      h('h2', { class: 'section-title' }, 'Danger zone'),
      h('p', { class: 'small muted' }, 'Deleting removes this lead and all of its viewings, follow-ups and activity history. Nothing is kept (PDPA).'),
      h('button', {
        type: 'button', class: 'btn btn-danger', testid: 'btn-delete-lead',
        onClick: async () => {
          const ok = await confirmDialog({
            title: 'Delete lead permanently?',
            message: `This deletes ${lead.name} and every linked viewing, follow-up and activity. Type the lead's name or DELETE to confirm.`,
            confirmLabel: 'Delete permanently',
            danger: true,
            typeToConfirm: [lead.name.trim(), 'DELETE'],
          });
          if (!ok) return;
          try {
            await services.deleteLeadFully(db, lead.id);
            toast('Lead deleted', { type: 'success' });
            emit('data-changed', { type: 'delete' });
            navigate('#/leads', { replace: true });
          } catch (e) {
            reportError(e, 'Could not delete lead');
          }
        },
      }, icon('trash'), 'Delete lead'));

    root.replaceChildren(
      h('div', { class: 'page' },
        head,
        h('div', { class: 'two-col' },
          h('div', { class: 'col-main' }, details, fuSection, vSection, mSection),
          h('div', { class: 'col-side' }, tSection)),
        danger));
  }

  await draw();
  const off = on('data-changed', () => draw().catch((e) => console.error(e)));
  return () => {
    seq++;
    off();
  };
}
