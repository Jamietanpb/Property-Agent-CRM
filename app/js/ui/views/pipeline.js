// Pipeline board (spec §3.4, §6.4): 6 stage columns, move-to select on every card,
// HTML5 drag-and-drop on desktop, Lost requires a reason (modal).
import { h, fmt } from '../dom.js';
import { getDB, on } from '../state.js';
import { navigate, setQuery } from '../router.js';
import { openModal } from '../components/modal.js';
import { toast } from '../components/toast.js';
import * as services from '../../core/services.js';
import { STAGES, LOST_REASONS } from '../../core/models.js';
import { groupByStage } from '../../core/pipeline.js';

export const title = 'Pipeline';

const DESKTOP_MQ = '(min-width: 900px)';

/**
 * Ask for a Lost reason. Resolves to the trimmed reason, or null if cancelled.
 * Modal testid 'lost-modal'; select 'lost-reason'; free text 'lost-reason-other' (when "Other");
 * confirm 'btn-confirm-lost'.
 */
export function askLostReason(leadName = '') {
  return new Promise((resolve) => {
    let result = null;
    const select = h('select', { id: 'lost-reason', name: 'lostReason', testid: 'lost-reason', required: true },
      h('option', { value: '' }, 'Choose a reason…'),
      LOST_REASONS.map((r) => h('option', { value: r }, r)));
    const other = h('input', {
      type: 'text', id: 'lost-reason-other', name: 'lostReasonOther', testid: 'lost-reason-other',
      placeholder: 'Describe the reason', maxlength: '200', autocomplete: 'off',
    });
    const otherField = h('div', { class: 'field', hidden: true },
      h('label', { for: 'lost-reason-other' }, 'Other reason'), other);
    const error = h('p', { class: 'field-error', testid: 'field-error-lostReason', role: 'alert', hidden: true });
    const showError = (msg) => {
      error.textContent = msg || '';
      error.hidden = !msg;
      select.setAttribute('aria-invalid', msg ? 'true' : 'false');
    };
    select.addEventListener('change', () => {
      otherField.hidden = select.value !== 'Other';
      showError('');
      if (select.value === 'Other') other.focus();
    });
    other.addEventListener('input', () => showError(''));

    const body = h('div', { class: 'stack' },
      leadName ? h('p', { class: 'muted', style: 'margin:0' }, `Why was ${leadName} lost?`) : null,
      h('div', { class: 'field' },
        h('label', { for: 'lost-reason' }, 'Lost reason', h('span', { class: 'req', 'aria-hidden': 'true' }, ' *')),
        select),
      otherField,
      error);

    openModal({
      title: 'Mark as Lost',
      body,
      testid: 'lost-modal',
      onClose: () => resolve(result),
      actions: [
        { label: 'Cancel', variant: 'secondary', testid: 'btn-cancel-lost' },
        {
          label: 'Mark as Lost',
          variant: 'danger',
          testid: 'btn-confirm-lost',
          onClick: () => {
            let reason = select.value;
            if (!reason) {
              showError('Lost reason is required');
              select.focus();
              return false;
            }
            if (reason === 'Other') {
              const txt = other.value.trim();
              if (!txt) {
                showError('Please describe the reason');
                other.focus();
                return false;
              }
              reason = txt;
            }
            result = reason;
          },
        },
      ],
    });
  });
}

function nextFollowupByLead(followups) {
  const map = new Map();
  for (const f of followups) {
    if (f.status !== 'open' || !f.leadId) continue;
    const cur = map.get(f.leadId);
    if (!cur || f.dueAt < cur.dueAt) map.set(f.leadId, f);
  }
  return map;
}

export async function render(root, { query = {} } = {}) {
  const db = getDB();
  const isDesktop = () => window.matchMedia(DESKTOP_MQ).matches;
  let showClosed = query.closed !== 'hide';
  let leads = [];
  let followups = [];
  let busy = false;

  const toggle = h('input', {
    type: 'checkbox', id: 'toggle-closed', testid: 'toggle-won-lost', checked: showClosed,
    onChange: () => {
      showClosed = toggle.checked;
      setQuery({ closed: showClosed ? null : 'hide' });
      draw();
    },
  });
  const summary = h('p', { class: 'muted small', testid: 'pipeline-count', style: 'margin:0' });
  const board = h('div', { class: 'board', testid: 'board', role: 'list', 'aria-label': 'Pipeline board' });

  root.appendChild(h('div', { class: 'page' },
    h('div', { class: 'cluster', style: 'justify-content:space-between' },
      summary,
      h('label', { class: 'check', for: 'toggle-closed' }, toggle, h('span', {}, 'Show Won/Lost'))),
    board,
    h('p', { class: 'small muted', style: 'margin:0' },
      'Use “Move to” on a card to change its stage', isDesktop() ? ' — or drag cards between columns' : null, '.'),
  ));

  async function load() {
    [leads, followups] = await Promise.all([db.getAll('leads'), db.getAll('followups')]);
  }

  async function move(lead, toStage) {
    if (busy || !lead || lead.stage === toStage) return false;
    let lostReason;
    if (toStage === 'Lost') {
      lostReason = await askLostReason(lead.name);
      if (!lostReason) return false;
    }
    busy = true;
    try {
      const updated = await services.moveLeadStage(db, lead.id, toStage, { lostReason });
      toast(`${updated.name} moved to ${toStage}`, { type: 'success' });
      await load();
      draw();
      return true;
    } catch (e) {
      console.error(e);
      toast(e?.errors ? Object.values(e.errors).join(' ') : e?.message || 'Could not move lead', { type: 'error' });
      return false;
    } finally {
      busy = false;
    }
  }

  function card(lead, next) {
    const select = h('select', {
      testid: 'move-to', 'aria-label': `Move ${lead.name} to stage`,
      onClick: (e) => e.stopPropagation(),
      onChange: async (e) => {
        e.stopPropagation();
        const to = select.value;
        const ok = await move(lead, to);
        if (!ok && select.isConnected) select.value = lead.stage;
      },
    }, STAGES.map((s) => h('option', { value: s }, s === lead.stage ? `${s} (current)` : `Move to ${s}`)));
    select.value = lead.stage;

    const el = h('div', {
      class: 'lead-card', testid: 'lead-card', role: 'listitem', dataset: { id: lead.id, stage: lead.stage },
      draggable: isDesktop() ? 'true' : null,
      onClick: (e) => {
        if (e.target.closest('select, a, button')) return;
        navigate('#/leads/' + encodeURIComponent(lead.id));
      },
      onDragstart: (e) => {
        e.dataTransfer.setData('text/plain', lead.id);
        e.dataTransfer.effectAllowed = 'move';
        el.classList.add('dragging');
      },
      onDragend: () => el.classList.remove('dragging'),
    },
    h('div', { class: 'row-title' },
      // No .sr-only child here: an absolutely positioned span would escape the board's horizontal
      // scroll clipping (no positioned ancestor) and widen the page on phones.
      h('span', { class: ['temp-dot', `temp-dot--${(lead.temperature || '').toLowerCase()}`], title: lead.temperature || '', role: 'img', 'aria-label': `${lead.temperature || ''} lead` }),
      h('a', { href: '#/leads/' + encodeURIComponent(lead.id), class: 'lead-card-name' }, lead.name)),
    h('div', { class: 'row-sub' }, `${lead.intent || ''} · ${fmt.formatBudget(lead)}`),
    lead.stage === 'Lost' && lead.lostReason
      ? h('div', { class: 'row-sub', testid: 'lost-reason-text' }, `Lost: ${lead.lostReason}`)
      : null,
    next
      ? h('div', { class: ['row-sub', new Date(next.dueAt) < fmt.startOfDay(new Date()) && 'warnings'] },
        `Next: ${fmt.formatShortDate(next.dueAt)} · ${next.title}`)
      : h('div', { class: 'row-sub muted' }, 'No follow-up'),
    select);
    return el;
  }

  function column(stage, list, nextMap) {
    const cards = h('div', { class: 'kanban-cards' },
      list.length ? list.map((l) => card(l, nextMap.get(l.id))) : h('p', { class: 'small muted', style: 'margin:4px' }, 'No leads'));
    const col = h('section', {
      class: 'kanban-column', testid: `kanban-column-${stage}`, dataset: { stage }, 'aria-label': `${stage} (${list.length})`,
    },
    h('header', { class: 'kanban-header' }, h('span', {}, stage), h('span', { class: 'count', testid: 'column-count' }, String(list.length))),
    cards);

    let depth = 0;
    col.addEventListener('dragenter', (e) => {
      if (!e.dataTransfer?.types?.includes('text/plain')) return;
      e.preventDefault();
      depth++;
      col.classList.add('drag-over');
    });
    col.addEventListener('dragover', (e) => {
      if (!e.dataTransfer?.types?.includes('text/plain')) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
    });
    col.addEventListener('dragleave', () => {
      depth = Math.max(0, depth - 1);
      if (!depth) col.classList.remove('drag-over');
    });
    col.addEventListener('drop', (e) => {
      e.preventDefault();
      depth = 0;
      col.classList.remove('drag-over');
      const id = e.dataTransfer.getData('text/plain');
      const lead = leads.find((l) => l.id === id);
      if (lead) move(lead, stage);
    });
    return col;
  }

  function draw() {
    const groups = groupByStage(leads);
    const nextMap = nextFollowupByLead(followups);
    const stages = showClosed ? STAGES : STAGES.filter((s) => s !== 'Won' && s !== 'Lost');
    const scrollLeft = board.scrollLeft;
    board.replaceChildren(...stages.map((s) => column(s, groups[s], nextMap)));
    board.scrollLeft = scrollLeft;
    const active = leads.filter((l) => l.stage !== 'Won' && l.stage !== 'Lost').length;
    summary.textContent = `${leads.length} lead${leads.length === 1 ? '' : 's'} · ${active} active`;
  }

  await load();
  draw();

  const mq = window.matchMedia(DESKTOP_MQ);
  const onMq = () => draw();
  mq.addEventListener('change', onMq);
  const off = on('data-changed', async () => {
    await load();
    draw();
  });
  return () => {
    off();
    mq.removeEventListener('change', onMq);
  };
}
