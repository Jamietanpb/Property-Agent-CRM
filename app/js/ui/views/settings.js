// Settings (spec §6.4): profile, rules, security (PIN), notifications, JSON backup/restore,
// CSV import/export, erase all data, app version. All writes go through services/backup.
import { h, fmt, setTitle, icon, downloadFile } from '../dom.js';
import { getDB, refreshSettings, emit, APP_VERSION, updateAvailable, applyUpdate } from '../state.js';
import { field, formValues, showErrors, clearErrors } from '../components/form.js';
import { openModal, confirmDialog } from '../components/modal.js';
import { toast } from '../components/toast.js';
import { lockNow } from '../lock.js';
import { refresh } from '../router.js';
import { notificationsSupported, permissionState, requestPermission, sendTestNotification } from '../notify.js';
import * as services from '../../core/services.js';
import * as backup from '../../core/backup.js';
import { isValidPin } from '../../core/auth.js';
import { normalizePhone } from '../../core/phone.js';

export const title = 'Settings';

const AUTO_LOCK_OPTIONS = [1, 5, 15, 30];

function errText(e) {
  return e?.errors ? Object.values(e.errors).join(' ') : e?.message || 'Something went wrong';
}

function section(id, heading, ...children) {
  return h('section', { class: 'section', id: `settings-${id}`, testid: `settings-${id}` },
    h('h2', { class: 'section-title' }, heading),
    h('div', { class: 'stack' }, children));
}

function note(text) {
  return h('p', { class: 'small muted', style: 'margin:0' }, text);
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** "2 imported, 1 skipped, 1 error" */
export function importSummary(res) {
  return `${res.imported} imported, ${res.skipped.length} skipped, ${plural(res.errors.length, 'error')}`;
}

export async function render(root, { query = {} } = {}) {
  const db = getDB();
  let settings = await refreshSettings();
  setTitle(title);

  const page = h('div', { class: 'page', style: 'max-width:760px' });
  root.appendChild(page);

  // ---------- Profile + Rules (one form) ----------
  const saveBtn = h('button', { type: 'submit', class: 'btn btn-primary', testid: 'btn-save-settings' }, 'Save settings');
  const prefs = h('form', {
    class: 'form', novalidate: true, testid: 'settings-form',
    onSubmit: async (e) => {
      e.preventDefault();
      clearErrors(prefs);
      const v = formValues(prefs);
      const errors = {};
      const intIn = (name, min, max, label) => {
        const n = v[name];
        if (n == null || !Number.isInteger(n) || n < min || n > max) errors[name] = `${label} must be a whole number from ${min} to ${max}`;
      };
      intIn('matchTolerancePct', 0, 100, 'Tolerance');
      intIn('staleDays', 1, 365, 'Stale days');
      intIn('defaultViewingMinutes', 5, 480, 'Viewing length');
      intIn('viewingReminderMinutes', 0, 1440, 'Reminder lead time');
      if (v.agentPhone && !normalizePhone(v.agentPhone)) errors.agentPhone = 'Invalid phone number';
      if (Object.keys(errors).length) return showErrors(prefs, errors);
      saveBtn.disabled = true;
      try {
        await services.updateSettings(db, {
          agentName: v.agentName || '',
          agentPhone: v.agentPhone || '',
          matchTolerancePct: v.matchTolerancePct,
          staleDays: v.staleDays,
          defaultViewingMinutes: v.defaultViewingMinutes,
          viewingReminderMinutes: v.viewingReminderMinutes,
        });
        settings = await refreshSettings();
        emit('data-changed', { type: 'settings' });
        toast('Settings saved', { type: 'success' });
      } catch (err) {
        if (err?.errors) showErrors(prefs, err.errors);
        else toast(errText(err), { type: 'error' });
      } finally {
        saveBtn.disabled = false;
      }
      return undefined;
    },
  },
  section('profile', 'Profile',
    note('Used in WhatsApp templates as {{agent.name}} and {{agent.phone}}.'),
    h('div', { class: 'field-row' },
      field({ label: 'Your name', name: 'agentName', value: settings.agentName, testid: 'agentName', attrs: { autocomplete: 'name' } }),
      field({ label: 'Your phone', name: 'agentPhone', type: 'tel', value: settings.agentPhone, testid: 'agentPhone' }))),
  section('rules', 'Rules',
    h('div', { class: 'field-row' },
      field({ label: 'Match price tolerance (%)', name: 'matchTolerancePct', type: 'number', value: settings.matchTolerancePct, testid: 'matchTolerancePct', attrs: { min: 0, max: 100 }, hint: 'How far over a lead’s max budget a listing may be.' }),
      field({ label: 'Stale listing after (days)', name: 'staleDays', type: 'number', value: settings.staleDays, testid: 'staleDays', attrs: { min: 1, max: 365 }, hint: 'No activity for this long flags a listing.' })),
    h('div', { class: 'field-row' },
      field({ label: 'Default viewing length (min)', name: 'defaultViewingMinutes', type: 'number', value: settings.defaultViewingMinutes, testid: 'defaultViewingMinutes', attrs: { min: 5, max: 480, step: 5 } }),
      field({ label: 'Viewing reminder (min before)', name: 'viewingReminderMinutes', type: 'number', value: settings.viewingReminderMinutes, testid: 'viewingReminderMinutes', attrs: { min: 0, max: 1440 } }))),
  h('div', { class: 'form-actions' }, saveBtn));
  page.appendChild(prefs);

  // ---------- Security ----------
  const pinStatus = h('p', { style: 'margin:0', testid: 'pin-status' });
  const pinActions = h('div', { class: 'action-bar' });
  const autoLock = h('select', {
    id: 'autoLockMinutes', name: 'autoLockMinutes', testid: 'auto-lock-minutes',
    onChange: async () => {
      try {
        await services.updateSettings(db, { autoLockMinutes: Number(autoLock.value) });
        settings = await refreshSettings();
        toast(`Auto-lock after ${plural(Number(autoLock.value), 'minute')}`, { type: 'success' });
      } catch (err) {
        toast(errText(err), { type: 'error' });
      }
    },
  }, AUTO_LOCK_OPTIONS.map((m) => h('option', { value: String(m) }, plural(m, 'minute'))));
  autoLock.value = String(AUTO_LOCK_OPTIONS.includes(Number(settings.autoLockMinutes)) ? settings.autoLockMinutes : 5);

  function drawSecurity() {
    const has = !!settings.pinHash;
    pinStatus.textContent = has ? 'A PIN is set. The app locks on launch and after inactivity.' : 'No PIN set. Anyone with this device can open the app.';
    pinActions.replaceChildren(...[
      h('button', { type: 'button', class: 'btn btn-primary', testid: 'btn-set-pin', onClick: () => pinDialog(has ? 'change' : 'set') },
        icon('lock'), has ? ' Change PIN' : ' Set PIN'),
      has ? h('button', { type: 'button', class: 'btn btn-secondary', testid: 'btn-remove-pin', onClick: () => pinDialog('remove') }, 'Remove PIN') : null,
      h('button', {
        type: 'button', class: 'btn btn-secondary', testid: 'btn-lock-now', disabled: !has, title: has ? 'Lock now' : 'Set a PIN first',
        onClick: () => lockNow(),
      }, 'Lock now')].filter(Boolean));
  }

  function pinDialog(mode) {
    const pinInput = (name, label, testid) => field({
      label, name, type: 'password', testid,
      attrs: { inputmode: 'numeric', pattern: '[0-9]*', autocomplete: mode === 'set' || name !== 'currentPin' ? 'new-password' : 'current-password', maxlength: 8 },
    });
    const form = h('form', { class: 'form', novalidate: true, testid: 'pin-form', onSubmit: (e) => e.preventDefault() },
      mode !== 'set' ? pinInput('currentPin', 'Current PIN', 'pin-current') : null,
      mode !== 'remove' ? pinInput('pin', mode === 'change' ? 'New PIN (4–8 digits)' : 'PIN (4–8 digits)', 'pin-new') : null,
      mode !== 'remove' ? pinInput('pinConfirm', 'Repeat PIN', 'pin-confirm') : null,
      note('The PIN is a privacy screen. It does not encrypt your data: anyone with access to this browser’s developer tools or profile can read it.'));
    const doSave = async () => {
      clearErrors(form);
      const v = formValues(form);
      const errors = {};
      if (mode !== 'set' && !v.currentPin) errors.currentPin = 'Enter your current PIN';
      if (mode !== 'remove') {
        if (!isValidPin(v.pin || '')) errors.pin = 'PIN must be 4–8 digits';
        else if (v.pin !== v.pinConfirm) errors.pinConfirm = 'PINs do not match';
      }
      if (Object.keys(errors).length) {
        showErrors(form, errors);
        return false;
      }
      try {
        if (mode === 'remove') await services.clearPin(db, { currentPin: v.currentPin });
        else await services.setPin(db, v.pin, { currentPin: v.currentPin ?? undefined });
      } catch (err) {
        if (err?.errors) showErrors(form, err.errors.currentPin ? { currentPin: err.errors.currentPin } : { pin: errText(err) });
        else toast(errText(err), { type: 'error' });
        return false;
      }
      settings = await refreshSettings();
      drawSecurity();
      toast(mode === 'remove' ? 'PIN removed' : mode === 'change' ? 'PIN changed' : 'PIN set', { type: 'success' });
      return true;
    };
    const { el } = openModal({
      title: mode === 'remove' ? 'Remove PIN' : mode === 'change' ? 'Change PIN' : 'Set a PIN',
      body: form,
      testid: 'pin-modal',
      actions: [
        { label: 'Cancel', variant: 'secondary', testid: 'btn-pin-cancel' },
        { label: mode === 'remove' ? 'Remove PIN' : 'Save PIN', variant: mode === 'remove' ? 'danger' : 'primary', testid: 'btn-save-pin', onClick: doSave },
      ],
    });
    form.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        el.querySelector('[data-testid="btn-save-pin"]')?.click();
      }
    });
  }

  page.appendChild(section('security', 'Security',
    pinStatus,
    pinActions,
    h('div', { class: 'field' },
      h('label', { for: 'autoLockMinutes' }, 'Auto-lock after inactivity'),
      autoLock),
    note('The PIN lock is a privacy screen, not encryption. Data stays readable in this browser’s storage (IndexedDB) to anyone with access to its developer tools or profile. After 5 wrong PINs input pauses for 30 seconds; “Forgot PIN” can only erase all data.')));
  drawSecurity();

  // ---------- Notifications ----------
  const notifStatus = h('p', { style: 'margin:0', testid: 'notif-status' });
  const notifActions = h('div', { class: 'action-bar' });
  function drawNotifications() {
    const perm = permissionState();
    const enabled = !!settings.notificationsEnabled;
    const text = {
      unsupported: 'This browser does not support notifications.',
      denied: 'Notifications are blocked for this site. Allow them in the browser’s site settings, then try again.',
      default: enabled ? 'Reminders are on, but the browser has not been given permission yet.' : 'Reminders are off.',
      granted: enabled ? 'Reminders are on.' : 'Permission granted, reminders are off.',
    }[perm];
    notifStatus.textContent = text;
    notifActions.replaceChildren(
      enabled && perm === 'granted'
        ? h('button', { type: 'button', class: 'btn btn-secondary', testid: 'btn-disable-notifications', onClick: () => setNotifications(false) }, 'Turn reminders off')
        : h('button', {
          type: 'button', class: 'btn btn-primary', testid: 'btn-enable-notifications', disabled: perm === 'unsupported' || perm === 'denied',
          onClick: () => setNotifications(true),
        }, icon('bell'), ' Enable reminders'),
      h('button', {
        type: 'button', class: 'btn btn-secondary', testid: 'btn-test-notification', disabled: perm !== 'granted',
        onClick: async () => {
          const ok = await sendTestNotification();
          toast(ok ? 'Test notification sent' : 'Could not show a notification', { type: ok ? 'success' : 'error' });
        },
      }, 'Send test'));
  }
  async function setNotifications(on) {
    try {
      if (on) {
        if (!notificationsSupported()) return;
        const perm = permissionState() === 'granted' ? 'granted' : await requestPermission();
        if (perm !== 'granted') {
          toast('Permission was not granted', { type: 'error' });
          drawNotifications();
          return;
        }
      }
      await services.updateSettings(db, { notificationsEnabled: on });
      settings = await refreshSettings();
      toast(on ? 'Reminders on' : 'Reminders off', { type: 'success' });
    } catch (err) {
      toast(errText(err), { type: 'error' });
    }
    drawNotifications();
  }
  page.appendChild(section('notifications', 'Notifications',
    notifStatus,
    notifActions,
    note('Honest limits: without a push server, the app cannot reliably notify you while it is closed. Reminders fire only while the app is open (checked every 60 seconds) and when it is launched. The dashboard digest is the main way to see what is due. On iPhone, notifications need the app installed to the Home Screen (iOS 16.4+).')));
  drawNotifications();

  // ---------- Backup ----------
  const lastBackup = h('p', { style: 'margin:0', testid: 'last-backup' });
  const drawLastBackup = () => {
    lastBackup.textContent = settings.lastBackupAt
      ? `Last backup: ${fmt.formatDateTime(settings.lastBackupAt)} (${fmt.formatRelative(settings.lastBackupAt)})`
      : 'Last backup: never';
  };
  drawLastBackup();
  const restoreMode = h('select', { id: 'restore-mode', name: 'restoreMode', testid: 'restore-mode' },
    h('option', { value: 'replace' }, 'Replace — wipe this device, then restore'),
    h('option', { value: 'merge' }, 'Merge — add/update records by id'));
  const restoreInput = h('input', {
    type: 'file', id: 'input-restore-backup', accept: '.json,application/json', testid: 'input-restore-backup',
    onChange: () => restoreFromFile(),
  });
  const restoreResult = h('div', { testid: 'restore-result', 'aria-live': 'polite' });

  async function restoreFromFile() {
    const file = restoreInput.files?.[0];
    restoreResult.replaceChildren();
    if (!file) return;
    let obj;
    try {
      obj = JSON.parse(await file.text());
    } catch {
      restoreResult.replaceChildren(h('p', { class: 'alert alert-danger', role: 'alert' }, 'This file is not valid JSON.'));
      restoreInput.value = '';
      return;
    }
    const check = backup.validateBackup(obj);
    if (!check.ok) {
      restoreResult.replaceChildren(h('div', { class: 'alert alert-danger', role: 'alert' },
        h('p', { class: 'alert-title' }, 'Not a valid backup'),
        h('ul', {}, check.errors.map((e) => h('li', {}, e)))));
      restoreInput.value = '';
      return;
    }
    const mode = restoreMode.value;
    const counts = obj.counts || Object.fromEntries(Object.entries(obj.stores).map(([k, v]) => [k, v.length]));
    const ok = await confirmDialog({
      title: mode === 'replace' ? 'Replace all data with this backup?' : 'Merge this backup?',
      message: [
        `Backup from ${obj.exportedAt ? fmt.formatDateTime(obj.exportedAt) : 'an unknown date'}: ${plural(counts.leads ?? 0, 'lead')}, ${plural(counts.listings ?? 0, 'listing')}, ${plural(counts.viewings ?? 0, 'viewing')}, ${plural(counts.followups ?? 0, 'follow-up')}.`,
        mode === 'replace'
          ? 'Everything currently on this device will be erased first. Your PIN stays as it is.'
          : 'Records with the same id are overwritten; others are kept. Your PIN stays as it is.',
      ],
      confirmLabel: mode === 'replace' ? 'Replace and restore' : 'Merge',
      danger: mode === 'replace',
    });
    if (!ok) {
      restoreInput.value = '';
      return;
    }
    try {
      const res = await backup.importBackup(db, obj, { mode });
      settings = await refreshSettings();
      emit('data-changed', { type: 'restore' });
      drawLastBackup();
      drawSecurity();
      drawNotifications();
      const c = res.counts;
      restoreResult.replaceChildren(h('p', { class: 'alert alert-info', role: 'status' },
        `Restored ${plural(c.leads ?? 0, 'lead')}, ${plural(c.listings ?? 0, 'listing')}, ${plural(c.viewings ?? 0, 'viewing')}, ${plural(c.followups ?? 0, 'follow-up')}, ${plural(c.templates ?? 0, 'template')}.`));
      toast('Backup restored', { type: 'success' });
    } catch (err) {
      console.error(err);
      restoreResult.replaceChildren(h('p', { class: 'alert alert-danger', role: 'alert' }, `Restore failed: ${errText(err)}`));
    } finally {
      restoreInput.value = '';
    }
  }

  page.appendChild(section('backup', 'Backup',
    lastBackup,
    note(`Your data lives only in this browser. Export a JSON backup regularly (you are reminded after ${plural(settings.backupReminderDays ?? 7, 'day')}) and keep it somewhere safe. The file is not encrypted.`),
    h('div', { class: 'action-bar' },
      h('button', {
        type: 'button', class: 'btn btn-primary', testid: 'btn-export-backup',
        onClick: async () => {
          try {
            const now = new Date();
            const data = await backup.exportBackup(db, { now });
            downloadFile(backup.backupFilename(now), JSON.stringify(data, null, 2), 'application/json');
            settings = await refreshSettings();
            drawLastBackup();
            emit('data-changed', { type: 'backup' });
            toast('Backup downloaded', { type: 'success' });
          } catch (err) {
            console.error(err);
            toast(`Backup failed: ${errText(err)}`, { type: 'error' });
          }
        },
      }, icon('download'), ' Export backup (JSON)')),
    h('div', { class: 'card stack', style: 'padding:12px' },
      h('h3', { class: 'section-title', style: 'margin:0' }, 'Restore from a backup'),
      h('div', { class: 'field' }, h('label', { for: 'restore-mode' }, 'Restore mode'), restoreMode),
      h('div', { class: 'field' }, h('label', { for: 'input-restore-backup' }, 'Backup file (.json)'), restoreInput),
      note('You will be asked to confirm before anything is changed.'),
      restoreResult)));

  // ---------- CSV ----------
  const importResult = h('div', { testid: 'import-result', 'aria-live': 'polite' });
  const skipDup = h('input', { type: 'checkbox', id: 'import-skip-duplicates', testid: 'import-skip-duplicates', checked: true });

  async function exportCsv(kind) {
    try {
      const text = kind === 'leads' ? await services.exportLeadsCSV(db) : await services.exportListingsCSV(db);
      downloadFile(`${kind}-${fmt.localDateKey(new Date())}.csv`, text, 'text/csv');
      toast(`${kind === 'leads' ? 'Leads' : 'Listings'} CSV downloaded`, { type: 'success' });
    } catch (err) {
      toast(errText(err), { type: 'error' });
    }
  }

  async function importCsv(kind, input) {
    const file = input.files?.[0];
    if (!file) return;
    importResult.replaceChildren(h('p', { class: 'muted', style: 'margin:0' }, `Importing ${file.name}…`));
    try {
      const text = await file.text();
      const res = kind === 'leads'
        ? await services.importLeadsCSV(db, text, { skipDuplicates: skipDup.checked })
        : await services.importListingsCSV(db, text);
      emit('data-changed', { type: 'import' });
      const details = [
        ...res.skipped.map((s) => h('li', { testid: 'import-skipped' }, `Row ${s.row}: skipped — ${s.reason}`)),
        ...res.errors.map((e) => h('li', { testid: 'import-error' }, `Row ${e.row}: ${e.message}`)),
      ];
      importResult.replaceChildren(h('div', { class: ['alert', res.errors.length || res.skipped.length ? 'alert-warn' : 'alert-info'], role: 'status' },
        h('p', { class: 'alert-title', testid: 'import-summary' }, `${kind === 'leads' ? 'Leads' : 'Listings'}: ${importSummary(res)}`),
        details.length ? h('ul', { class: 'small', style: 'margin:0;padding-left:20px' }, details) : null));
      toast(`${res.imported} ${kind} imported`, { type: res.imported ? 'success' : 'info' });
    } catch (err) {
      console.error(err);
      importResult.replaceChildren(h('p', { class: 'alert alert-danger', role: 'alert' }, `Import failed: ${errText(err)}`));
    } finally {
      input.value = '';
    }
  }

  const leadsInput = h('input', { type: 'file', id: 'input-import-leads-csv', accept: '.csv,text/csv', testid: 'input-import-leads-csv' });
  leadsInput.addEventListener('change', () => importCsv('leads', leadsInput));
  const listingsInput = h('input', { type: 'file', id: 'input-import-listings-csv', accept: '.csv,text/csv', testid: 'input-import-listings-csv' });
  listingsInput.addEventListener('change', () => importCsv('listings', listingsInput));

  page.appendChild(section('csv', 'CSV import / export',
    note('Move leads and listings to or from a spreadsheet. The first row must hold column names (e.g. name, phone, email, intent, budgetMax …). Export a file first to see every column.'),
    h('div', { class: 'action-bar' },
      h('button', { type: 'button', class: 'btn btn-secondary', testid: 'btn-export-leads-csv', onClick: () => exportCsv('leads') }, icon('download'), ' Export leads CSV'),
      h('button', { type: 'button', class: 'btn btn-secondary', testid: 'btn-export-listings-csv', onClick: () => exportCsv('listings') }, icon('download'), ' Export listings CSV')),
    h('div', { class: 'field-row' },
      h('div', { class: 'field' }, h('label', { for: 'input-import-leads-csv' }, 'Import leads (.csv)'), leadsInput),
      h('div', { class: 'field' }, h('label', { for: 'input-import-listings-csv' }, 'Import listings (.csv)'), listingsInput)),
    h('label', { class: 'check', for: 'import-skip-duplicates' }, skipDup, h('span', {}, 'Skip duplicate leads (same phone or email)')),
    importResult));

  // ---------- Danger ----------
  page.appendChild(h('section', { class: 'danger-zone', id: 'settings-danger', testid: 'settings-danger' },
    h('h2', { class: 'section-title' }, 'Danger zone'),
    h('div', { class: 'stack' },
      note('Erase every lead, listing, viewing, follow-up, activity, template and setting stored in this browser, including the PIN. Export a backup first.'),
      h('div', {},
        h('button', {
          type: 'button', class: 'btn btn-danger', testid: 'btn-erase-all',
          onClick: async () => {
            const ok = await confirmDialog({
              title: 'Erase all data?',
              message: ['This permanently deletes everything stored by Agent CRM in this browser.', 'It cannot be undone.'],
              confirmLabel: 'Erase all data', danger: true, typeToConfirm: 'DELETE',
            });
            if (!ok) return;
            try {
              await services.eraseAllData(db);
              await services.seedDefaults(db, { now: new Date() }); // default templates come back
              settings = await refreshSettings();
              emit('data-changed', { type: 'erase' });
              toast('All data erased', { type: 'success' });
              // Re-render this screen with the defaults (keeps the user here, e.g. to restore a backup).
              refresh();
            } catch (err) {
              console.error(err);
              toast(`Erase failed: ${errText(err)}`, { type: 'error' });
            }
          },
        }, icon('trash', { size: 18 }), ' Erase all data')))));

  // ---------- About ----------
  page.appendChild(section('about', 'About',
    h('p', { style: 'margin:0', testid: 'app-version' }, `Agent CRM version ${APP_VERSION}`),
    updateAvailable()
      ? h('div', {}, h('button', { type: 'button', class: 'btn btn-primary', testid: 'btn-apply-update', onClick: () => applyUpdate() }, 'Update available — reload'))
      : null,
    note('Works offline. All data stays on this device; nothing is sent to a server.')));

  if (query.section) {
    const target = document.getElementById(`settings-${query.section}`);
    if (target) requestAnimationFrame(() => target.scrollIntoView({ block: 'start' }));
  }
  return undefined;
}
