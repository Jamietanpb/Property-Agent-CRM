// Call and WhatsApp actions (spec §3.10, §6.5).
import { h, icon } from './dom.js';
import { getDB, emit, getSettingsCached, refreshSettings } from './state.js';
import { openModal } from './components/modal.js';
import { toast } from './components/toast.js';
import * as services from '../core/services.js';
import { telLink, waLink } from '../core/phone.js';
import { buildContext, mergeTemplate } from '../core/templates.js';

async function log(db, entry) {
  if (!entry.leadId && !entry.listingId) return null;
  try {
    const act = await services.logInteraction(db || getDB(), entry);
    emit('data-changed', { type: entry.type });
    return act;
  } catch (e) {
    console.error('Could not log interaction', e);
    toast('Could not log this contact: ' + (e?.message || e), { type: 'error' });
    return null;
  }
}

/** Dial the lead (tel:) and log a call. */
export async function callLead(db, lead, { listingId = null, viewingId = null } = {}) {
  const tel = lead ? telLink(lead.phone) : null;
  if (!tel) {
    toast(lead?.phone ? 'This phone number is not valid.' : 'No phone number for this lead.', { type: 'error' });
    return false;
  }
  location.href = tel;
  await log(db, { type: 'call', leadId: lead.id, listingId, summary: 'Called', meta: viewingId ? { viewingId } : {} });
  return true;
}

/** Dial any number (e.g. a listing owner) and log a call on the given lead/listing. */
export async function callNumber(db, { phone, leadId = null, listingId = null, summary = 'Called' } = {}) {
  const tel = telLink(phone);
  if (!tel) {
    toast(phone ? 'This phone number is not valid.' : 'No phone number.', { type: 'error' });
    return false;
  }
  location.href = tel;
  await log(db, { type: 'call', leadId, listingId, summary });
  return true;
}

function sortTemplates(list) {
  return [...list].sort((a, b) => (b.isDefault === true) - (a.isDefault === true) || String(a.createdAt).localeCompare(String(b.createdAt)) || a.name.localeCompare(b.name));
}

/**
 * Template picker → preview → wa.me. Resolves true if the message was sent.
 * phone defaults to lead.phone. templateName preselects a template by name.
 */
export async function openWhatsApp(db, { lead = null, listing = null, viewing = null, phone, templateName } = {}) {
  db = db || getDB();
  const number = phone ?? lead?.phone;
  if (!waLink(number)) {
    toast(number ? 'This phone number is not valid for WhatsApp.' : 'No phone number to WhatsApp.', { type: 'error' });
    return false;
  }
  const settings = getSettingsCached() || (await refreshSettings()) || {};
  const templates = sortTemplates(await db.getAll('templates'));
  const context = buildContext({
    lead, listing, viewing,
    agent: { name: settings.agentName || '', phone: settings.agentPhone || '' },
  });

  const select = h('select', { id: 'wa-template', testid: 'template-select' },
    h('option', { value: '' }, 'Blank message'),
    templates.map((t) => h('option', { value: t.id }, t.name)));
  const textarea = h('textarea', { id: 'wa-text', rows: 7, testid: 'wa-message' });
  const missing = h('p', { class: 'field-hint wa-missing', testid: 'wa-missing', hidden: true });

  const apply = () => {
    const tpl = templates.find((t) => t.id === select.value);
    if (!tpl) {
      textarea.value = '';
      missing.hidden = true;
      return;
    }
    const { text, missing: miss } = mergeTemplate(tpl.body, context);
    textarea.value = text;
    missing.hidden = !miss.length;
    missing.textContent = miss.length ? `Missing: ${miss.join(', ')} (left blank — edit the message if needed).` : '';
  };
  select.addEventListener('change', apply);
  if (templateName) {
    const t = templates.find((x) => x.name === templateName);
    if (t) select.value = t.id;
  }
  apply();

  const who = lead?.name || listing?.ownerName || number;
  const body = h('div', { class: 'stack' },
    h('div', { class: 'field' }, h('label', { for: 'wa-template' }, 'Template'), select),
    h('div', { class: 'field' }, h('label', { for: 'wa-text' }, 'Message'), textarea, missing),
  );

  return new Promise((resolve) => {
    let sent = false;
    openModal({
      title: `WhatsApp ${who}`,
      body,
      testid: 'wa-modal',
      onClose: () => resolve(sent),
      actions: [
        { label: 'Cancel', variant: 'secondary', testid: 'btn-wa-cancel' },
        {
          label: 'Send',
          variant: 'primary',
          testid: 'btn-send-whatsapp',
          onClick: async () => {
            const text = textarea.value.trim();
            const url = waLink(number, text || undefined);
            const w = window.open(url, '_blank'); // must run synchronously inside the click
            if (w) {
              try { w.opener = null; } catch { /* cross-origin */ }
            }
            sent = true;
            const tpl = templates.find((t) => t.id === select.value);
            await log(db, {
              type: 'whatsapp',
              leadId: lead?.id || null,
              listingId: listing?.id || null,
              summary: tpl ? `WhatsApp sent (${tpl.name})` : 'WhatsApp sent',
              meta: { templateId: tpl?.id || null, ...(viewing ? { viewingId: viewing.id } : {}) },
            });
          },
        },
      ],
    });
  });
}

/** <a href="tel:…" data-testid="btn-call"> that also logs the call. */
export function callButton(lead, { listingId = null, viewingId = null, label } = {}) {
  const tel = lead ? telLink(lead.phone) : null;
  const content = [icon('phone'), label ? h('span', {}, label) : h('span', { class: 'sr-only' }, `Call ${lead?.name || ''}`)];
  const cls = ['btn', label ? 'btn-secondary' : 'btn-icon btn-secondary', 'btn-call'];
  if (!tel) {
    return h('button', {
      type: 'button', class: cls, testid: 'btn-call', 'aria-disabled': 'true', title: 'No valid phone number',
      onClick: () => toast(lead?.phone ? 'This phone number is not valid.' : 'No phone number for this lead.', { type: 'error' }),
    }, content);
  }
  return h('a', {
    class: cls, href: tel, testid: 'btn-call', title: `Call ${lead.name || ''}`.trim(),
    onClick: (e) => {
      e.stopPropagation();
      log(getDB(), { type: 'call', leadId: lead.id, listingId, summary: 'Called', meta: viewingId ? { viewingId } : {} });
    },
  }, content);
}

/** Button that opens the WhatsApp template picker. */
export function whatsappButton({ lead = null, listing = null, viewing = null, phone, templateName, label, testid = 'btn-whatsapp' } = {}) {
  const content = [icon('whatsapp'), label ? h('span', {}, label) : h('span', { class: 'sr-only' }, `WhatsApp ${lead?.name || ''}`)];
  return h('button', {
    type: 'button',
    class: ['btn', label ? 'btn-secondary' : 'btn-icon btn-secondary', 'btn-wa'],
    testid,
    title: 'WhatsApp',
    onClick: (e) => {
      e.preventDefault();
      e.stopPropagation();
      openWhatsApp(getDB(), { lead, listing, viewing, phone, templateName });
    },
  }, content);
}
