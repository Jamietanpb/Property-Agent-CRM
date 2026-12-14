// Leads list (spec §6.4 `#/leads`): search, filters and sort kept in the query string.
import { h, icon, setTitle, stageChip, tempChip, emptyState, debounce, fmt } from '../dom.js';
import { getDB, on, emit } from '../state.js';
import { toast } from '../components/toast.js';
import { updateLead } from '../../core/services.js';
import { setQuery, navigate } from '../router.js';
import { callButton, whatsappButton } from '../contact.js';
import { filterLeads, sortLeads } from '../../core/query.js';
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

function leadRow(lead) {
  const href = `#/leads/${lead.id}`;
  const sub = [
    `${lead.intent} · ${fmt.formatBudget(lead)}`,
    lead.phone ? fmt.formatPhone(lead.phone) : null,
  ].filter(Boolean).join(' · ');
  return h('li', {
    class: 'row is-link', testid: 'lead-row', dataset: { id: lead.id },
    onClick: (e) => {
      if (e.target.closest('a, button, select, input, .row-remarks')) return;
      navigate(href);
    },
  },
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
        filtered.map(leadRow)));
    }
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
      h('a', { class: 'btn btn-ghost btn-sm', href: '#/settings', testid: 'link-csv' }, icon('upload', { size: 18 }), 'Import/Export CSV')),
    listBox));

  async function load() {
    leads = await db.getAll('leads');
    apply();
  }
  await load();
  const off = on('data-changed', () => load().catch((e) => console.error(e)));
  return () => {
    onSearch.cancel();
    off();
  };
}
