// Viewing detail (spec §3.5, §3.6, §6.4): details, call/WhatsApp, outcomes (Done, No-show,
// Reschedule, Cancel), feedback form that creates/updates the linked follow-up.
import { h, fmt, setTitle, outcomeChip, emptyState, stageChip, icon } from '../dom.js';
import { getDB } from '../state.js';
import { navigate, refresh } from '../router.js';
import { formValues, showErrors, clearErrors, field } from '../components/form.js';
import { confirmDialog } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { callButton, whatsappButton, openWhatsApp } from '../contact.js';
import * as services from '../../core/services.js';
import { needsOutcome } from '../../core/viewings.js';
import { isOverdue } from '../../core/followups.js';
import { conflictWarning } from './viewing-form.js';

export const title = 'Viewing';

function errText(e) {
  return e?.errors ? Object.values(e.errors).join(' ') : e?.message || 'Something went wrong';
}

export async function render(root, { params = {}, query = {} } = {}) {
  const db = getDB();
  const viewing = await db.get('viewings', params.id);
  if (!viewing) {
    setTitle('Viewing not found');
    root.appendChild(emptyState('This viewing does not exist (it may have been deleted).',
      h('a', { class: 'btn btn-primary', href: '#/viewings' }, 'All viewings')));
    return undefined;
  }
  const [lead, listing, followups, allLeads, allListings] = await Promise.all([
    db.get('leads', viewing.leadId),
    db.get('listings', viewing.listingId),
    db.getAllByIndex('followups', 'leadId', viewing.leadId),
    db.getAll('leads'),
    db.getAll('listings'),
  ]);
  const leadMap = new Map(allLeads.map((l) => [l.id, l]));
  const listingMap = new Map(allListings.map((l) => [l.id, l]));
  const linked = followups
    .filter((f) => f.viewingId === viewing.id || (viewing.followupId && f.id === viewing.followupId))
    .sort((a, b) => (a.dueAt < b.dueAt ? -1 : 1));
  const now = new Date();
  const scheduled = viewing.outcome === 'Scheduled';
  const pending = needsOutcome(viewing, now);

  setTitle(lead ? `Viewing · ${lead.name}` : 'Viewing');

  const page = h('div', { class: 'page' });
  root.appendChild(page);

  // ---- Just scheduled: offer the confirmation message ----
  if (query.scheduled && scheduled && lead) {
    page.appendChild(h('div', { class: 'alert alert-info', testid: 'scheduled-confirm' },
      h('p', { class: 'alert-title' }, 'Viewing scheduled'),
      h('p', { style: 'margin:0' }, `Send ${lead.name} a confirmation for ${fmt.formatDateTime(viewing.startAt)}?`),
      h('div', { class: 'action-bar' },
        h('button', {
          type: 'button', class: 'btn btn-primary btn-wa-confirm', testid: 'btn-send-confirmation',
          onClick: () => openWhatsApp(db, { lead, listing, viewing, templateName: 'Viewing confirmation' }),
        }, icon('whatsapp'), ' Send confirmation via WhatsApp'))));
  }

  // ---- Header ----
  page.appendChild(h('section', { class: 'section detail-head', testid: 'viewing-head' },
    h('div', { class: 'cluster' }, outcomeChip(viewing.outcome),
      pending ? h('span', { class: 'badge badge-warn', testid: 'needs-outcome' }, 'Needs outcome') : null),
    h('h2', {}, fmt.formatDateTime(viewing.startAt)),
    h('p', { class: 'muted', style: 'margin:0' },
      `${fmt.formatTime(viewing.startAt)} – ${fmt.formatTime(viewing.endAt)} · ${viewing.durationMin} min`),
    lead
      ? h('div', { class: 'action-bar' },
        callButton(lead, { listingId: viewing.listingId, viewingId: viewing.id, label: 'Call' }),
        whatsappButton({ lead, listing, viewing, label: 'WhatsApp', templateName: scheduled ? 'Viewing reminder' : (viewing.outcome === 'Done' ? 'Post-viewing follow-up' : undefined) }))
      : null));

  const two = h('div', { class: 'two-col' });
  const main = h('div', { class: 'col-main' });
  const side = h('div', { class: 'col-side' });
  two.append(main, side);
  page.appendChild(two);

  // ---- Details ----
  const kv = h('dl', { class: 'kv', testid: 'viewing-details' },
    h('dt', {}, 'Lead'),
    h('dd', {}, lead
      ? h('span', { class: 'cluster' }, h('a', { href: '#/leads/' + encodeURIComponent(lead.id), testid: 'viewing-lead-link' }, lead.name), stageChip(lead.stage))
      : '(deleted lead)'),
    h('dt', {}, 'Phone'), h('dd', {}, lead?.phone ? fmt.formatPhone(lead.phone) : '—'),
    h('dt', {}, 'Listing'),
    h('dd', {}, listing
      ? h('a', { href: '#/listings/' + encodeURIComponent(listing.id), testid: 'viewing-listing-link' },
        `${listing.address}${listing.unit ? ' ' + listing.unit : ''}`)
      : '(deleted listing)'),
    listing ? [h('dt', {}, 'Price'), h('dd', {}, `${fmt.formatPrice(listing)} · ${fmt.formatBedrooms(listing.bedrooms)}`)] : null,
    h('dt', {}, 'Outcome'), h('dd', { testid: 'viewing-outcome' }, viewing.outcome,
      viewing.outcomeAt && !scheduled ? h('span', { class: 'muted small' }, ` · ${fmt.formatDateTime(viewing.outcomeAt)}`) : null),
    viewing.rescheduledFromId ? [h('dt', {}, 'Rescheduled from'),
      h('dd', {}, h('a', { href: '#/viewings/' + encodeURIComponent(viewing.rescheduledFromId), testid: 'link-rescheduled-from' }, 'Previous viewing'))] : null,
    viewing.rescheduledToId ? [h('dt', {}, 'Rescheduled to'),
      h('dd', {}, h('a', { href: '#/viewings/' + encodeURIComponent(viewing.rescheduledToId), testid: 'link-rescheduled-to' }, 'New viewing'))] : null,
  );
  main.appendChild(h('section', { class: 'section' }, h('h2', { class: 'section-title' }, 'Details'), kv));

  // ---- Outcome ----
  const outcomeSection = h('section', { class: 'section', testid: 'outcome-section' });
  main.appendChild(outcomeSection);
  const reschedSlot = h('div', { class: 'stack' });

  async function setOutcome(outcome, extra = {}) {
    try {
      const res = await services.recordViewingOutcome(db, viewing.id, outcome, extra);
      return res;
    } catch (e) {
      console.error(e);
      toast(errText(e), { type: 'error' });
      return null;
    }
  }

  if (scheduled) {
    outcomeSection.append(
      h('h2', { class: 'section-title' }, 'Record outcome'),
      h('div', { class: 'action-bar' },
        h('button', {
          type: 'button', class: 'btn btn-primary', testid: 'btn-outcome-done',
          onClick: async () => {
            const res = await setOutcome('Done');
            if (!res) return;
            toast('Marked as done — add feedback', { type: 'success' });
            await refresh();
            const f = document.querySelector('[data-testid="feedback-form"]');
            f?.scrollIntoView({ block: 'start', behavior: 'smooth' });
            f?.querySelector('input[name="rating"]')?.focus({ preventScroll: true });
          },
        }, icon('check'), ' Done'),
        h('button', {
          type: 'button', class: 'btn btn-secondary', testid: 'btn-outcome-noshow',
          onClick: async () => {
            const res = await setOutcome('No-show');
            if (!res) return;
            toast(`No-show recorded. Follow-up due ${fmt.formatDate(res.followup.dueAt)}`, { type: 'success' });
            refresh();
          },
        }, 'No-show'),
        h('button', {
          type: 'button', class: 'btn btn-secondary', testid: 'btn-outcome-reschedule',
          onClick: () => openReschedule(),
        }, icon('clock'), ' Reschedule'),
        h('button', {
          type: 'button', class: 'btn btn-ghost', testid: 'btn-outcome-cancel',
          onClick: async () => {
            const ok = await confirmDialog({
              title: 'Cancel this viewing?',
              message: 'It will be marked as Cancelled and no longer count for double-booking.',
              confirmLabel: 'Cancel viewing', cancelLabel: 'Keep', danger: true,
            });
            if (!ok) return;
            if (await setOutcome('Cancelled')) {
              toast('Viewing cancelled', { type: 'success' });
              refresh();
            }
          },
        }, 'Cancel viewing')),
      reschedSlot);
  } else {
    const correction = viewing.outcome === 'Done' ? 'No-show' : viewing.outcome === 'No-show' ? 'Done' : null;
    outcomeSection.append(
      h('h2', { class: 'section-title' }, 'Outcome'),
      h('p', { style: 'margin:0' }, 'Recorded as ', outcomeChip(viewing.outcome),
        viewing.outcomeAt ? ` on ${fmt.formatDateTime(viewing.outcomeAt)}` : ''),
      correction
        ? h('div', { class: 'action-bar', style: 'margin-top:12px' },
          h('button', {
            type: 'button', class: 'btn btn-secondary btn-sm', testid: 'btn-outcome-correct',
            onClick: async () => {
              const ok = await confirmDialog({
                title: `Change to ${correction}?`,
                message: correction === 'No-show'
                  ? 'Use this to correct a mistake. A no-show follow-up will be created.'
                  : 'Use this to correct a mistake. You can then add feedback.',
                confirmLabel: `Mark as ${correction}`,
              });
              if (!ok) return;
              if (await setOutcome(correction)) {
                toast(`Changed to ${correction}`, { type: 'success' });
                refresh();
              }
            },
          }, `Change to ${correction}`))
        : null);
  }

  function openReschedule() {
    if (reschedSlot.firstChild) {
      reschedSlot.querySelector('input')?.focus();
      return;
    }
    const start = new Date(viewing.startAt);
    const next = new Date(Math.max(start.getTime() + 86_400_000, Date.now()));
    next.setHours(start.getHours(), start.getMinutes(), 0, 0);
    const warn = h('div');
    const form = h('form', {
      class: 'form', novalidate: true, testid: 'reschedule-form',
      onSubmit: (e) => {
        e.preventDefault();
        submit(false);
      },
    },
    h('div', { class: 'field-row' },
      field({ label: 'New date', name: 'newDate', type: 'date', value: fmt.toDateInputValue(next), required: true, testid: 'reschedule-date' }),
      field({ label: 'New time', name: 'newTime', type: 'time', value: fmt.toTimeInputValue(next), required: true, testid: 'reschedule-time' })),
    warn,
    h('div', { class: 'action-bar' },
      h('button', { type: 'button', class: 'btn btn-ghost', testid: 'btn-cancel-reschedule', onClick: () => reschedSlot.replaceChildren() }, 'Back'),
      h('button', { type: 'submit', class: 'btn btn-primary', testid: 'btn-confirm-reschedule' }, 'Confirm new time')));
    for (const n of ['newDate', 'newTime']) form.elements[n].addEventListener('change', () => warn.replaceChildren());

    async function submit(force) {
      clearErrors(form);
      const v = formValues(form);
      const errors = {};
      if (!v.newDate) errors.newDate = 'Date is required';
      if (!v.newTime) errors.newTime = 'Time is required';
      let newStartAt = null;
      if (!Object.keys(errors).length) {
        try {
          newStartAt = fmt.fromDateTimeInputs(v.newDate, v.newTime);
        } catch {
          errors.newTime = 'Invalid date or time';
        }
      }
      if (Object.keys(errors).length) return showErrors(form, errors);
      let res;
      try {
        res = await services.recordViewingOutcome(db, viewing.id, 'Rescheduled', { newStartAt, force });
      } catch (e) {
        if (e?.errors?.newStartAt) return showErrors(form, { newTime: e.errors.newStartAt });
        console.error(e);
        toast(errText(e), { type: 'error' });
        return undefined;
      }
      if (!res.newViewing) {
        warn.replaceChildren(conflictWarning(res.conflicts, {
          leads: leadMap,
          listings: listingMap,
          onChangeTime: () => {
            warn.replaceChildren();
            form.elements.newTime.focus();
          },
          onSaveAnyway: () => submit(true),
        }));
        return undefined;
      }
      toast(`Rescheduled to ${fmt.formatDateTime(res.newViewing.startAt)}`, { type: 'success' });
      navigate('#/viewings/' + encodeURIComponent(res.newViewing.id));
      return undefined;
    }

    reschedSlot.replaceChildren(h('div', { class: 'card', style: 'margin-top:12px' },
      h('h3', { class: 'section-title' }, 'Reschedule to'), form));
    form.elements.newDate.focus();
  }

  // ---- Feedback ----
  // Scheduled viewings get the form once the day of the viewing has come (saving it marks Done).
  const canFeedback = viewing.outcome === 'Done'
    || (scheduled && new Date(viewing.startAt).getTime() <= fmt.endOfDay(now).getTime());
  if (canFeedback) main.appendChild(feedbackSection());

  function feedbackSection() {
    const fb = viewing.feedback || null;
    const due = fb?.nextActionDueAt ? new Date(fb.nextActionDueAt) : fmt.addDays(fmt.startOfDay(new Date()), 2);
    const dueTime = fb?.nextActionDueAt ? fmt.toTimeInputValue(fb.nextActionDueAt) : '09:00';
    const ratingSet = h('fieldset', { class: 'field' },
      h('legend', {}, 'Rating', h('span', { class: 'req', 'aria-hidden': 'true' }, ' *')),
      h('div', { class: 'rating', role: 'radiogroup', 'aria-label': 'Rating from 1 to 5' },
        [1, 2, 3, 4, 5].map((n) => h('label', { title: `${n} of 5` },
          h('input', { type: 'radio', name: 'rating', value: String(n), testid: `rating-${n}`, checked: fb?.rating === n }),
          h('span', {}, `${n}★`)))));
    const saveBtn = h('button', { type: 'submit', class: 'btn btn-primary', testid: 'btn-save-feedback' }, fb ? 'Update feedback' : 'Save feedback');
    const form = h('form', {
      class: 'form', novalidate: true, testid: 'feedback-form',
      onSubmit: async (e) => {
        e.preventDefault();
        clearErrors(form);
        const v = formValues(form);
        const errors = {};
        if (!v.rating) errors.rating = 'Choose a rating from 1 to 5';
        if (!v.nextAction) errors.nextAction = 'Next action is required';
        if (!v.nextActionDate) errors.nextActionDate = 'Due date is required';
        let nextActionDueAt = null;
        if (!errors.nextActionDate) {
          try {
            nextActionDueAt = fmt.fromDateTimeInputs(v.nextActionDate, v.nextActionTime || '09:00');
          } catch {
            errors.nextActionDate = 'Invalid date or time';
          }
        }
        if (Object.keys(errors).length) return showErrors(form, errors);
        saveBtn.disabled = true;
        try {
          const res = await services.recordFeedback(db, viewing.id, {
            rating: Number(v.rating), objections: v.objections, nextAction: v.nextAction, nextActionDueAt, notes: v.notes,
          });
          toast(`Feedback saved · follow-up due ${fmt.formatDate(res.followup.dueAt)}`, { type: 'success' });
          await refresh();
          document.querySelector('[data-testid="linked-followups"]')?.scrollIntoView({ block: 'nearest' });
        } catch (err) {
          if (err?.errors) {
            const { nextActionDueAt: d, outcome, ...rest } = err.errors;
            showErrors(form, { ...rest, ...(d ? { nextActionDate: d } : {}), ...(outcome ? { _form: outcome } : {}) });
          } else {
            console.error(err);
            toast(errText(err), { type: 'error' });
          }
        } finally {
          if (saveBtn.isConnected) saveBtn.disabled = false;
        }
        return undefined;
      },
    },
    ratingSet,
    field({ label: 'Objections', name: 'objections', type: 'textarea', value: fb?.objections, placeholder: 'Price, layout, noise…', testid: 'feedback-objections' }),
    field({ label: 'Next action', name: 'nextAction', value: fb?.nextAction, required: true, placeholder: 'e.g. Send floor plan', testid: 'feedback-next-action' }),
    h('div', { class: 'field-row' },
      field({ label: 'Due date', name: 'nextActionDate', type: 'date', value: fmt.toDateInputValue(due), required: true, testid: 'feedback-due-date' }),
      field({ label: 'Due time', name: 'nextActionTime', type: 'time', value: dueTime, testid: 'feedback-due-time' })),
    field({ label: 'Notes', name: 'notes', type: 'textarea', value: fb?.notes, testid: 'feedback-notes' }),
    h('div', { class: 'action-bar' }, saveBtn));

    return h('section', { class: 'section', id: 'feedback' },
      h('div', { class: 'section-head' },
        h('h2', { class: 'section-title' }, 'Feedback'),
        fb ? h('span', { class: 'small muted', testid: 'feedback-recorded' }, `★${fb.rating} · recorded ${fmt.formatDateTime(fb.recordedAt)}`) : null),
      scheduled ? h('p', { class: 'small muted', style: 'margin-top:0' }, 'Saving feedback marks this viewing as Done.') : null,
      form);
  }

  // ---- Linked follow-ups ----
  const fuSection = h('section', { class: 'section', testid: 'linked-followups' },
    h('h2', { class: 'section-title' }, 'Follow-ups'));
  if (!linked.length) {
    fuSection.appendChild(h('p', { class: 'muted small', style: 'margin:0' },
      'None yet. Feedback creates one automatically; a no-show does too.'));
  } else {
    fuSection.appendChild(h('ul', { class: 'list' }, linked.map((f) => {
      const overdue = isOverdue(f, now);
      return h('li', { class: ['row', overdue && 'is-overdue'], testid: 'followup-row', dataset: { id: f.id, status: f.status } },
        h('div', { class: 'row-main' },
          h('div', { class: 'row-title' }, h('span', {}, f.title)),
          h('div', { class: 'row-sub' },
            f.status === 'done' ? `Done ${f.doneAt ? fmt.formatShortDate(f.doneAt) : ''}` : `Due ${fmt.formatDateTime(f.dueAt)}`,
            overdue ? h('span', { class: 'badge badge-danger is-overdue', style: 'margin-left:6px' }, 'Overdue') : null)),
        h('div', { class: 'row-actions' },
          f.status === 'open'
            ? h('button', {
              type: 'button', class: 'btn btn-secondary btn-sm', testid: 'btn-followup-done',
              onClick: async () => {
                try {
                  await services.completeFollowup(db, f.id);
                  toast('Follow-up done', { type: 'success' });
                  refresh();
                } catch (e) {
                  toast(errText(e), { type: 'error' });
                }
              },
            }, icon('check', { size: 18 }), ' Done')
            : h('span', { class: 'chip' }, 'Done')));
    })));
  }
  side.appendChild(fuSection);

  // ---- Notes ----
  const notesArea = h('textarea', { id: 'viewing-notes', rows: 3, testid: 'viewing-notes-input', value: viewing.notes ?? '' });
  side.appendChild(h('section', { class: 'section' },
    h('h2', { class: 'section-title' }, h('label', { for: 'viewing-notes' }, 'Viewing notes')),
    h('div', { class: 'stack' },
      notesArea,
      h('div', {},
        h('button', {
          type: 'button', class: 'btn btn-secondary btn-sm', testid: 'btn-save-notes',
          onClick: async () => {
            try {
              await services.updateViewingNotes(db, viewing.id, notesArea.value);
              toast('Notes saved', { type: 'success' });
            } catch (e) {
              toast(errText(e), { type: 'error' });
            }
          },
        }, 'Save notes')))));

  return undefined;
}
