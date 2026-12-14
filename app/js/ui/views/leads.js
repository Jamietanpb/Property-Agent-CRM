// Leads list (spec §6.4 `#/leads`): search, filters and sort kept in the query string.
import { h, icon, setTitle, stageChip, tempChip, emptyState, debounce, fmt } from '../dom.js';
import { getDB, on, emit } from '../state.js';
import { toast } from '../components/toast.js';
import { updateLead, setRemarksForLeads } from '../../core/services.js';
import { openModal } from '../components/modal.js';
import { setQuery, navigate } from '../router.js';
import { callButton, whatsappButton } from '../contact.js';
import { filterLeads, sortLeads, leadsByPhones } from '../../core/query.js';
import { STAGES, LEAD_INTENTS, TEMPERATURES, LEAD_SOURCES } from '../../core/models.js';

export const title = 'Leads';

const SORTS = [
  { value: 'updated', label: 'Recently updated' },
  { value: 'name', label: 'Name A–Z' },
  { value: 'temperature', label: 'Hottest first' },
  { value: 'budget-desc', label: 'Highest budget' },
  { value: 'created', label: 'Newest' },
  { value: 'activity', label: 'Least recently contacted' },
];

function select(testid, label, options, value) {
  const el = h('select', { testid, 'aria-label': label, name: testid },
    options.map((o) => (typeof o === 'string' ? h('option', { value: o }, o) : h('option', { value: o.value }, o.label))));
  el.value = value ?? '';
  if (el.value !== (value ?? '')) el.value = '';
  return el;
}

// Remarks cell (latest status/action on the lead): shows the text, and becomes a text box on click.
// Enter or leaving the box saves, Escape cancels.
function remarksCell(lead) {
  const cell = h('div', { class: 'row-remarks', testid: 'lead-remarks' });
  const show = () => {
    const text = lead.remarks || '';
    const when = text && lead.remarksUpdatedAt ? fmt.formatShortDate(lead.remarksUpdatedAt) : '';
    cell.replaceChildren(h('button', {
      type: 'button', class: ['remarks-btn', text ? null : 'is-empty'], testid: 'btn-edit-remarks',
      title: 'Edit remarks', 'aria-label': `Remarks for ${lead.name}: ${text || 'none'}. Click to edit.`,
      onClick: edit,
    },
    h('span', { class: 'remarks-label' }, 'Remarks: '),
    h('span', { class: 'remarks-text', testid: 'lead-remarks-text' }, text || 'Add remarks'),
    when ? h('span', { class: 'remarks-when' }, ` · ${when}`) : null));
  };
  function edit() {
    const input = h('input', {
      type: 'text', class: 'remarks-input', testid: 'remarks-input', value: lead.remarks || '',
      placeholder: 'e.g. Called, no answer', 'aria-label': `Remarks for ${lead.name}`, maxlength: 500,
    });
    let done = false;
    const finish = async (save) => {
      if (done) return;
      done = true;
      const next = input.value.trim();
      if (!save || next === (lead.remarks || '')) { show(); return; }
      try {
        const { lead: saved } = await updateLead(getDB(), lead.id, { remarks: next }, { allowDuplicate: true });
        if (saved) Object.assign(lead, saved);
        show();
        toast('Remarks saved', { type: 'success' });
        emit('data-changed', { type: 'edit' });
      } catch (err) {
        console.error(err);
        show();
        toast('Could not save remarks', { type: 'error' });
      }
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
    cell.replaceChildren(input);
    input.focus();
    input.select();
  }
  show();
  return cell;
}

function leadRow(lead, sel = null) {
  const href = `#/leads/${lead.id}`;
  // Select mode (bulk remarks): a checkbox leads the row and tapping the row toggles it.
  const box = sel ? h('input', {
    type: 'checkbox', class: 'row-check', testid: 'lead-select', checked: sel.has(lead.id),
    'aria-label': `Select ${lead.name}`, onChange: (e) => sel.toggle(lead.id, e.target.checked),
  }) : null;
  const sub = [
    `${lead.intent} · ${fmt.formatBudget(lead)}`,
    lead.phone ? fmt.formatPhone(lead.phone) : null,
  ].filter(Boolean).join(' · ');
  return h('li', {
    class: ['row', 'is-link', sel && sel.has(lead.id) && 'is-selected'], testid: 'lead-row', dataset: { id: lead.id },
    onClick: (e) => {
      if (e.target.closest('a, button, select, input, .row-remarks')) return;
      if (sel) { sel.toggle(lead.id, !box.checked); return; }
      navigate(href);
    },
  },
  box,
  h('div', { class: 'row-main' },
    h('div', { class: 'row-title' },
      h('a', { href, testid: 'lead-link' }, lead.name),
      tempChip(lead.temperature)),
    h('div', { class: 'row-sub' }, stageChip(lead.stage), ' ', h('span', { testid: 'lead-row-sub' }, sub))),
  remarksCell(lead),
  h('div', { class: 'row-actions' },
    callButton(lead),
    whatsappButton({ lead })));
}

export async function render(root, { query }) {
  const db = getDB();
  setTitle('Leads', [{ label: 'New lead', icon: 'plus', showLabel: true, href: '#/leads/new', testid: 'btn-new-lead', variant: 'primary' }]);

  const state = {
    q: query.q || '',
    stage: query.stage || '',
    intent: query.intent || '',
    temperature: query.temperature || '',
    source: query.source || '',
    noConsent: query.noConsent === '1' || query.noConsent === 'true',
    sort: query.sort || 'updated',
  };
  let leads = [];

  const search = h('input', {
    type: 'search', class: 'search', testid: 'search', name: 'q', value: state.q,
    placeholder: 'Search name, phone, email, remarks…', 'aria-label': 'Search leads', autocomplete: 'off',
  });
  const fStage = select('filter-stage', 'Stage', [{ value: '', label: 'All stages' }, { value: 'active', label: 'Active (not Won/Lost)' }, ...STAGES], state.stage);
  const fIntent = select('filter-intent', 'Intent', [{ value: '', label: 'Buy & Rent' }, ...LEAD_INTENTS], state.intent);
  const fTemp = select('filter-temperature', 'Temperature', [{ value: '', label: 'Any temperature' }, ...TEMPERATURES], state.temperature);
  const fSource = select('filter-source', 'Source', [{ value: '', label: 'Any source' }, ...LEAD_SOURCES], state.source);
  const fConsent = h('input', { type: 'checkbox', testid: 'filter-no-consent', name: 'noConsent', checked: state.noConsent });
  const sortSel = select('sort', 'Sort', SORTS, state.sort);
  if (!sortSel.value) sortSel.value = 'updated';

  const count = h('span', { class: 'count', testid: 'lead-count', 'aria-live': 'polite' });
  const listBox = h('div', { testid: 'lead-list' });

  function apply() {
    const filtered = sortLeads(filterLeads(leads, {
      q: state.q, stage: state.stage, intent: state.intent, temperature: state.temperature,
      source: state.source, noConsent: state.noConsent,
    }), state.sort);
    count.textContent = `${filtered.length} ${filtered.length === 1 ? 'lead' : 'leads'}`;
    const filtersOn = state.q || state.stage || state.intent || state.temperature || state.source || state.noConsent;
    if (!leads.length) {
      listBox.replaceChildren(emptyState('No leads yet. Add your first lead to start tracking enquiries.',
        h('a', { class: 'btn btn-primary', href: '#/leads/new' }, icon('plus'), 'New lead')));
    } else if (!filtered.length) {
      listBox.replaceChildren(emptyState(filtersOn ? 'No leads match these filters.' : 'No leads.',
        filtersOn ? h('button', { type: 'button', class: 'btn btn-secondary', onClick: resetFilters }, 'Clear filters') : null));
    } else {
      listBox.replaceChildren(h('ul', { class: 'list lead-list' },
        h('li', { class: 'list-head', 'aria-hidden': 'true' },
          h('span', { class: 'list-head-main' }, 'Lead'), h('span', { class: 'list-head-remarks' }, 'Remarks'), h('span', { class: 'list-head-actions' })),
        filtered.map((l) => leadRow(l, selecting ? selApi : null))));
    }
    shown = filtered;
    drawBulkBar();
  }

  // ---- Select mode: set the same Remarks on many leads at once ----
  // A link can open it pre-selected: #/leads?select=6591234567,6598765432&remark=…&wa=Template name
  // (`wa` also ticks "Log a WhatsApp sent", for messages sent outside the app).
  let selecting = false;
  let shown = [];
  const selected = new Set();
  const prefill = { remark: query.remark || '', wa: query.wa || '' };
  const bulkBar = h('div', { class: 'bulk-bar', testid: 'bulk-bar', hidden: true });
  const selectBtn = h('button', { type: 'button', class: 'btn btn-secondary btn-sm', testid: 'btn-select-leads', onClick: () => setSelecting(true) },
    icon('check', { size: 18 }), 'Select');
  const selApi = {
    has: (id) => selected.has(id),
    toggle(id, on) {
      if (on) selected.add(id); else selected.delete(id);
      const row = listBox.querySelector(`[data-testid="lead-row"][data-id="${CSS.escape(id)}"]`);
      if (row) {
        row.classList.toggle('is-selected', on);
        const cb = row.querySelector('[data-testid="lead-select"]');
        if (cb) cb.checked = on;
      }
      drawBulkBar();
    },
  };

  function setSelecting(on) {
    selecting = on;
    if (!on) {
      selected.clear();
      setQuery({ select: null, remark: null, wa: null });
    }
    selectBtn.hidden = on;
    apply();
  }

  function drawBulkBar() {
    bulkBar.hidden = !selecting;
    if (!selecting) return;
    const n = selected.size;
    const allShown = shown.length > 0 && shown.every((l) => selected.has(l.id));
    bulkBar.replaceChildren(
      h('span', { class: 'bulk-count', testid: 'bulk-count', 'aria-live': 'polite' }, `${n} selected`),
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm', testid: 'btn-select-all',
        onClick: () => { for (const l of shown) (allShown ? selected.delete(l.id) : selected.add(l.id)); apply(); } },
      allShown ? 'Clear shown' : `Select all ${shown.length} shown`),
      h('span', { class: 'spacer' }),
      h('button', { type: 'button', class: 'btn btn-primary btn-sm', testid: 'btn-bulk-remarks', disabled: !n, onClick: openBulkRemarks },
        icon('edit', { size: 18 }), 'Set remarks'),
      h('button', { type: 'button', class: 'btn btn-ghost btn-sm', testid: 'btn-select-done', onClick: () => setSelecting(false) }, 'Cancel'));
  }

  function openBulkRemarks() {
    const chosen = leads.filter((l) => selected.has(l.id));
    if (!chosen.length) return;
    const withRemarks = chosen.filter((l) => l.remarks).length;
    const textarea = h('textarea', { id: 'bulk-remarks-text', name: 'remarks', rows: 3, maxlength: 500, testid: 'bulk-remarks-text',
      placeholder: 'e.g. WhatsApped Resale Essentials 14 Dec' });
    textarea.value = prefill.remark;
    const err = h('p', { class: 'field-error', role: 'alert', hidden: true }, 'Type the remarks first.');
    const mode = (value, label, checked) => h('label', { class: 'check' },
      h('input', { type: 'radio', name: 'bulk-mode', value, checked, testid: `bulk-mode-${value}` }), h('span', {}, label));
    const waBox = h('input', { type: 'checkbox', name: 'bulk-wa', testid: 'bulk-log-whatsapp', checked: !!prefill.wa });
    const body = h('div', { class: 'stack' },
      h('p', { class: 'muted' }, `Sets the same Remarks on ${chosen.length} ${chosen.length === 1 ? 'lead' : 'leads'}. Each lead's old remark stays on its timeline.`),
      h('div', { class: 'field' }, h('label', { for: 'bulk-remarks-text' }, 'Remarks'), textarea, err),
      withRemarks
        ? h('fieldset', { class: 'field' },
          h('legend', {}, `${withRemarks} of these already ${withRemarks === 1 ? 'has' : 'have'} remarks`),
          mode('replace', 'Replace their remarks (Remarks shows the latest status)', true),
          mode('empty', 'Keep their remarks, only fill leads with none', false))
        : null,
      h('div', { class: 'field field-check' },
        h('label', { class: 'check' }, waBox, h('span', {}, prefill.wa ? `Also log "WhatsApp sent (${prefill.wa})" on each lead's timeline` : 'Also log a WhatsApp sent on each lead\'s timeline')),
        h('p', { class: 'field-hint' }, 'Tick this if you messaged them outside the app. New leads move to Contacted.')));
    openModal({
      title: 'Set remarks',
      body,
      testid: 'bulk-remarks-modal',
      actions: [
        { label: 'Cancel', variant: 'secondary', testid: 'btn-bulk-cancel' },
        {
          label: `Save for ${chosen.length}`,
          variant: 'primary',
          testid: 'btn-bulk-save',
          onClick: async () => {
            const text = textarea.value.trim();
            if (!text) { err.hidden = false; textarea.focus(); return false; }
            const onlyEmpty = body.querySelector('input[name="bulk-mode"]:checked')?.value === 'empty';
            const res = await setRemarksForLeads(db, chosen.map((l) => l.id), text, {
              onlyEmpty,
              logWhatsApp: waBox.checked,
              whatsappSummary: prefill.wa ? `WhatsApp sent (${prefill.wa})` : undefined,
            });
            const n = res.updated.length;
            toast(`Remarks saved on ${n} ${n === 1 ? 'lead' : 'leads'}${res.skipped.length ? ` · ${res.skipped.length} skipped` : ''}`, { type: 'success' });
            setSelecting(false);
            emit('data-changed', { type: 'edit' });
          },
        },
      ],
    });
  }

  function syncQuery() {
    setQuery({
      q: state.q.trim() || null,
      stage: state.stage || null,
      intent: state.intent || null,
      temperature: state.temperature || null,
      source: state.source || null,
      noConsent: state.noConsent ? '1' : null,
      sort: state.sort !== 'updated' ? state.sort : null,
    });
  }

  function resetFilters() {
    Object.assign(state, { q: '', stage: '', intent: '', temperature: '', source: '', noConsent: false });
    search.value = '';
    fStage.value = fIntent.value = fTemp.value = fSource.value = '';
    fConsent.checked = false;
    syncQuery();
    apply();
  }

  const onSearch = debounce(() => {
    state.q = search.value;
    syncQuery();
    apply();
  }, 200);
  search.addEventListener('input', onSearch);
  const bind = (el, key, read = () => el.value) => el.addEventListener('change', () => {
    state[key] = read();
    syncQuery();
    apply();
  });
  bind(fStage, 'stage');
  bind(fIntent, 'intent');
  bind(fTemp, 'temperature');
  bind(fSource, 'source');
  bind(fConsent, 'noConsent', () => fConsent.checked);
  bind(sortSel, 'sort');

  root.replaceChildren(h('div', { class: 'page' },
    h('div', { class: 'toolbar', role: 'search' },
      search, fStage, fIntent, fTemp, fSource,
      h('label', { class: 'check' }, fConsent, h('span', {}, 'No consent')),
      sortSel),
    h('div', { class: 'cluster' },
      count,
      h('span', { class: 'spacer' }),
      selectBtn,
      h('a', { class: 'btn btn-ghost btn-sm', href: '#/settings', testid: 'link-csv' }, icon('upload', { size: 18 }), 'Import/Export CSV')),
    bulkBar,
    listBox));

  async function load() {
    leads = await db.getAll('leads');
    apply();
  }
  leads = await db.getAll('leads');
  if (query.select) {
    const { leads: found, unmatched } = leadsByPhones(leads, query.select);
    for (const l of found) selected.add(l.id);
    selecting = true;
    selectBtn.hidden = true;
    if (unmatched.length) toast(`${unmatched.length} ${unmatched.length === 1 ? 'number is' : 'numbers are'} not in your leads`, { type: 'error' });
  }
  apply();
  const off = on('data-changed', () => load().catch((e) => console.error(e)));
  return () => {
    onSearch.cancel();
    off();
  };
}
