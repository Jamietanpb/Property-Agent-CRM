// WhatsApp templates (spec §3.10, §6.4): list, create/edit with field-insert buttons that insert
// at the cursor, live preview with sample data, delete.
import { h, setTitle, emptyState, icon } from '../dom.js';
import { getDB, getSettingsCached } from '../state.js';
import { setQuery } from '../router.js';
import { field, formValues, showErrors, clearErrors } from '../components/form.js';
import { confirmDialog } from '../components/modal.js';
import { toast } from '../components/toast.js';
import * as services from '../../core/services.js';
import { TEMPLATE_FIELDS, buildContext, mergeTemplate } from '../../core/templates.js';

export const title = 'Templates';

function sampleContext(settings) {
  const start = new Date();
  start.setDate(start.getDate() + 1);
  start.setHours(15, 0, 0, 0);
  return buildContext({
    lead: { name: 'Tan Wei Ming', phone: '+6591234567', email: 'weiming@example.com', intent: 'Buy', budgetMin: 1000000, budgetMax: 1300000 },
    listing: { address: '123 Tampines St 11', price: 1250000, listingType: 'Sale', bedrooms: 3, propertyType: 'Condo', sizeSqft: 1200 },
    viewing: { startAt: start.toISOString() },
    agent: { name: settings?.agentName || 'Your Name', phone: settings?.agentPhone || '+6598765432' },
  });
}

const byName = (a, b) => (b.isDefault === true) - (a.isDefault === true) || a.name.localeCompare(b.name);

export async function render(root, { query = {} } = {}) {
  const db = getDB();
  const settings = getSettingsCached() || (await services.getSettings(db));
  const ctx = sampleContext(settings);
  let templates = [];
  let editing = query.edit || null; // null | 'new' | id

  setTitle(title, [{ label: 'New template', icon: 'plus', showLabel: true, testid: 'btn-new-template', variant: 'primary', onClick: () => openEditor('new') }]);

  const listBox = h('div', { class: 'col-side' });
  const editorBox = h('div', { class: 'col-main' });
  root.appendChild(h('div', { class: 'two-col' }, editorBox, listBox));

  async function load() {
    templates = (await db.getAll('templates')).sort(byName);
  }

  function openEditor(id) {
    editing = id;
    setQuery({ edit: id });
    draw();
    requestAnimationFrame(() => {
      const nameInput = editorBox.querySelector('input[name="name"]');
      editorBox.scrollIntoView({ block: 'start', behavior: 'smooth' });
      nameInput?.focus({ preventScroll: true });
    });
  }

  function closeEditor() {
    editing = null;
    setQuery({ edit: null });
    draw();
  }

  function drawList() {
    const items = templates.map((t) => h('li', { class: ['row', 'is-link', editing === t.id && 'is-selected'], testid: 'template-row', dataset: { id: t.id },
      onClick: (e) => {
        if (e.target.closest('button')) return;
        openEditor(t.id);
      } },
    h('div', { class: 'row-main' },
      h('div', { class: 'row-title' }, h('span', {}, t.name), t.isDefault ? h('span', { class: 'chip' }, 'Default') : null),
      h('div', { class: 'row-sub', style: 'display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden' }, t.body)),
    h('div', { class: 'row-actions' },
      h('button', { type: 'button', class: 'btn btn-icon btn-ghost', testid: 'btn-edit-template', title: `Edit ${t.name}`, onClick: () => openEditor(t.id) },
        icon('edit'), h('span', { class: 'sr-only' }, `Edit ${t.name}`)))));
    listBox.replaceChildren(h('section', { class: 'section' },
      h('div', { class: 'section-head' }, h('h2', { class: 'section-title' }, 'Templates', h('span', { class: 'count muted' }, ` ${templates.length}`))),
      templates.length
        ? h('ul', { class: 'list', testid: 'template-list' }, items)
        : emptyState('No templates yet.', h('button', { type: 'button', class: 'btn btn-primary', onClick: () => openEditor('new') }, 'New template'))));
  }

  function drawEditor() {
    const tpl = editing && editing !== 'new' ? templates.find((t) => t.id === editing) : null;
    if (!editing || (editing !== 'new' && !tpl)) {
      editorBox.replaceChildren(h('section', { class: 'section' },
        h('h2', { class: 'section-title' }, 'Message templates'),
        h('p', { class: 'muted', style: 'margin-top:0' },
          'Templates fill in lead, listing and viewing details when you WhatsApp a lead. Placeholders look like {{lead.firstName}}.'),
        h('button', { type: 'button', class: 'btn btn-secondary', onClick: () => openEditor('new') }, icon('plus'), ' New template')));
      return;
    }

    const preview = h('div', { class: 'card template-preview', testid: 'template-preview', style: 'white-space:pre-wrap;overflow-wrap:anywhere' });
    const missing = h('p', { class: 'field-hint', testid: 'template-missing', hidden: true });
    const nameField = field({ label: 'Name', name: 'name', value: tpl?.name, required: true, testid: 'template-name', attrs: { maxlength: 80 } });
    const bodyField = field({ label: 'Message', name: 'body', type: 'textarea', value: tpl?.body, required: true, testid: 'template-body', attrs: { rows: 6 } });
    const body = bodyField.querySelector('textarea');

    const update = () => {
      const res = mergeTemplate(body.value, ctx);
      preview.textContent = res.text || ' ';
      preview.classList.toggle('muted', !res.text);
      if (!res.text) preview.textContent = 'The preview appears here as you type.';
      const unknown = res.missing.filter((m) => !TEMPLATE_FIELDS.includes(m));
      missing.hidden = !unknown.length;
      missing.textContent = unknown.length ? `Unknown field${unknown.length > 1 ? 's' : ''} (will be blank): ${unknown.join(', ')}` : '';
    };
    body.addEventListener('input', update);

    const insert = (f) => {
      const token = `{{${f}}}`;
      const start = body.selectionStart ?? body.value.length;
      const end = body.selectionEnd ?? body.value.length;
      body.focus();
      body.setRangeText(token, start, end, 'end');
      body.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const insertButtons = h('div', { class: 'cluster', testid: 'field-insert' },
      TEMPLATE_FIELDS.map((f) => h('button', {
        type: 'button', class: 'btn btn-secondary btn-sm', testid: `insert-${f}`, dataset: { field: f },
        // keep the textarea's cursor: don't steal focus on mousedown
        onMousedown: (e) => e.preventDefault(),
        onClick: () => insert(f),
      }, f)));

    const saveBtn = h('button', { type: 'submit', class: 'btn btn-primary', testid: 'btn-save-template' }, 'Save template');
    const form = h('form', {
      class: 'form', novalidate: true, testid: 'template-form',
      onSubmit: async (e) => {
        e.preventDefault();
        clearErrors(form);
        const v = formValues(form);
        const errors = {};
        if (!v.name) errors.name = 'Name is required';
        if (!body.value.trim()) errors.body = 'Message is required';
        const clash = v.name && templates.find((t) => t.id !== tpl?.id && t.name.toLowerCase() === v.name.toLowerCase());
        if (clash) errors.name = 'A template with this name already exists';
        if (Object.keys(errors).length) return showErrors(form, errors);
        saveBtn.disabled = true;
        try {
          const saved = await services.saveTemplate(db, { ...(tpl ? { id: tpl.id } : {}), name: v.name, body: body.value });
          toast(`Template “${saved.name}” saved`, { type: 'success' });
          await load();
          editing = saved.id;
          setQuery({ edit: saved.id });
          draw();
        } catch (err) {
          if (err?.errors) showErrors(form, err.errors);
          else {
            console.error(err);
            toast(err?.message || 'Could not save', { type: 'error' });
          }
        } finally {
          if (saveBtn.isConnected) saveBtn.disabled = false;
        }
        return undefined;
      },
    },
    nameField,
    bodyField,
    h('div', { class: 'field' },
      h('span', { class: 'small muted' }, 'Insert a field at the cursor:'),
      insertButtons),
    h('div', { class: 'field' },
      h('span', { class: 'small', style: 'font-weight:600' }, 'Preview (sample data)'),
      preview,
      missing),
    h('div', { class: 'form-actions' },
      tpl ? h('button', {
        type: 'button', class: 'btn btn-danger', testid: 'btn-delete-template',
        onClick: async () => {
          const ok = await confirmDialog({
            title: 'Delete template?',
            message: `“${tpl.name}” will be removed. Messages already sent are not affected.`,
            confirmLabel: 'Delete', danger: true,
          });
          if (!ok) return;
          try {
            await services.deleteTemplate(db, tpl.id);
            toast('Template deleted', { type: 'success' });
            await load();
            closeEditor();
          } catch (err) {
            toast(err?.message || 'Could not delete', { type: 'error' });
          }
        },
      }, icon('trash', { size: 18 }), ' Delete') : null,
      h('button', { type: 'button', class: 'btn btn-secondary', testid: 'btn-cancel-template', onClick: closeEditor }, 'Close'),
      saveBtn));

    editorBox.replaceChildren(h('section', { class: 'section', testid: 'template-editor' },
      h('h2', { class: 'section-title' }, tpl ? `Edit “${tpl.name}”` : 'New template'),
      form));
    update();
  }

  function draw() {
    drawList();
    drawEditor();
  }

  await load();
  draw();
  return undefined;
}
