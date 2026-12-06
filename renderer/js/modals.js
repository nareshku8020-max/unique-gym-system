import { api, fetchAllFromUrl } from './api.js';
import { getSavedRawApiInput, resolveApiUrl, saveApiUrl } from './config.js';
import { findAttendanceById, findMemberById, state } from './state.js';
import {
  buildWhatsAppTemplate,
  calculateExpiryDate,
  formatCurrency,
  formatWhatsAppPhone,
  getEffectiveStatus,
  getPlanFee,
  getTodayISO,
  normalizePlanName,
  openWhatsAppLink,
  showToast,
} from './utils.js';

let syncDataCallback = async () => {};
let activeWaMember = null;

export function setSyncCallback(fn) {
  syncDataCallback = fn;
}

export function openModal(modalId) {
  const el = document.getElementById(modalId);
  if (!el) return;
  el.classList.remove('hidden');
  el.classList.add('flex');
}

export function closeModal(modalId) {
  const el = document.getElementById(modalId);
  if (!el) return;
  el.classList.add('hidden');
  el.classList.remove('flex');
}

/* ================= 1. DATABASE SETUP MODAL ================= */

export function openDbSetupModal() {
  const input = document.getElementById('db-script-input');
  const statusBox = document.getElementById('db-test-status');
  if (input) {
    input.value = getSavedRawApiInput();
    updateDbResolvedPreview();
  }
  if (statusBox) {
    statusBox.classList.add('hidden');
    statusBox.textContent = '';
  }
  openModal('modal-db-setup');
}

export function updateDbResolvedPreview() {
  const input = document.getElementById('db-script-input');
  const preview = document.getElementById('db-resolved-url');
  if (!input || !preview) return;

  const resolved = resolveApiUrl(input.value);
  if (!input.value.trim()) {
    preview.textContent = 'Paste a Deployment ID (AKfycb...) or full /exec Web App URL.';
    preview.className = 'text-xs text-slate-400 mt-1.5 break-all';
  } else if (resolved) {
    preview.textContent = `Resolved URL: ${resolved}`;
    preview.className = 'text-xs text-emerald-400 mt-1.5 break-all';
  } else {
    preview.textContent = 'Invalid format. Enter a valid Apps Script Deployment ID or https://.../exec URL.';
    preview.className = 'text-xs text-rose-400 mt-1.5 break-all';
  }
}

export async function handleTestDbConnection() {
  const input = document.getElementById('db-script-input');
  const statusBox = document.getElementById('db-test-status');
  const testBtn = document.getElementById('btn-test-db');
  if (!input || !statusBox) return;

  const resolved = resolveApiUrl(input.value);
  if (!resolved) {
    setDbStatusBox(statusBox, 'Please enter a valid Google Apps Script Deployment ID or /exec URL.', 'error');
    return;
  }

  setDbStatusBox(statusBox, 'Testing connection to Google Sheets...', 'loading');
  if (testBtn) testBtn.disabled = true;

  try {
    const data = await fetchAllFromUrl(resolved);
    setDbStatusBox(
      statusBox,
      `Connected to Google Sheets (${data.members.length} members, ${data.payments.length} payments, ${data.attendance.length} attendance logs).`,
      'success'
    );
  } catch (err) {
    setDbStatusBox(statusBox, `Connection failed: ${err.message}`, 'error');
  } finally {
    if (testBtn) testBtn.disabled = false;
  }
}

export async function handleSaveDbSettings(e) {
  e.preventDefault();
  const input = document.getElementById('db-script-input');
  const statusBox = document.getElementById('db-test-status');
  const saveBtn = document.getElementById('btn-save-db');
  if (!input) return;

  const raw = input.value.trim();
  const resolved = resolveApiUrl(raw);
  if (!resolved) {
    if (statusBox) {
      setDbStatusBox(statusBox, 'Please enter a valid Deployment ID or full /exec URL.', 'error');
    }
    showToast('Invalid Apps Script Deployment ID or URL.', 'error');
    return;
  }

  if (saveBtn) saveBtn.disabled = true;
  if (statusBox) setDbStatusBox(statusBox, 'Verifying and saving connection...', 'loading');

  try {
    await fetchAllFromUrl(resolved);
    saveApiUrl(raw, resolved);
    if (statusBox) setDbStatusBox(statusBox, 'Connected to Google Sheets', 'success');
    showToast('Connected to Google Sheets & saved settings!', 'success');
    closeModal('modal-db-setup');
    await syncDataCallback();
  } catch (err) {
    // Allow saving even if offline? No, prompt says show green Connected or red error before saving.
    if (statusBox) setDbStatusBox(statusBox, `Error: ${err.message}`, 'error');
    showToast(`Could not connect: ${err.message}`, 'error');
  } finally {
    if (saveBtn) saveBtn.disabled = false;
  }
}

function setDbStatusBox(el, text, kind) {
  el.classList.remove('hidden');
  const styles = {
    success: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300',
    error: 'bg-rose-500/15 border-rose-500/40 text-rose-300',
    loading: 'bg-sky-500/15 border-sky-500/40 text-sky-300',
  };
  el.className = `mt-3 px-3.5 py-2.5 rounded-xl border text-xs font-medium ${styles[kind] || styles.loading}`;
  el.textContent = text;
}

/* ================= 2. ADD MEMBER MODAL ================= */

export function openAddMemberModal() {
  const form = document.getElementById('form-add-member');
  if (form) form.reset();

  const joinInput = document.getElementById('add-member-join');
  const planSelect = document.getElementById('add-member-plan');
  const expiryInput = document.getElementById('add-member-expiry');

  refreshAddMemberPlanLabels();

  const today = getTodayISO();
  if (joinInput) joinInput.value = today;
  if (planSelect) planSelect.value = '1 Month';
  if (expiryInput) expiryInput.value = calculateExpiryDate(today, '1 Month');
  updateAddMemberFeePreview();

  openModal('modal-add-member');
}

export function refreshAddMemberPlanLabels() {
  const opt1 = document.getElementById('add-plan-opt-1m');
  const opt3 = document.getElementById('add-plan-opt-3m');
  if (opt1) opt1.textContent = `1 Month (+30 Days) — ${formatCurrency(state.settings.OneMonthFee)}`;
  if (opt3) opt3.textContent = `3 Months (+90 Days) — ${formatCurrency(state.settings.ThreeMonthFee)}`;
}

export function updateAddMemberExpiry() {
  const joinInput = document.getElementById('add-member-join');
  const planSelect = document.getElementById('add-member-plan');
  const expiryInput = document.getElementById('add-member-expiry');
  if (!joinInput || !planSelect || !expiryInput) return;

  expiryInput.value = calculateExpiryDate(joinInput.value || getTodayISO(), planSelect.value);
  updateAddMemberFeePreview();
}

function updateAddMemberFeePreview() {
  const planSelect = document.getElementById('add-member-plan');
  const feeEl = document.getElementById('add-member-fee-preview');
  if (!planSelect || !feeEl) return;
  const fee = getPlanFee(planSelect.value, state.settings);
  feeEl.textContent = `Live Plan Fee: ${formatCurrency(fee)}`;
}

export async function handleAddMemberSubmit(e) {
  e.preventDefault();
  const submitBtn = document.getElementById('btn-submit-add-member');
  const name = document.getElementById('add-member-name')?.value.trim();
  const phone = document.getElementById('add-member-phone')?.value.trim();
  const email = document.getElementById('add-member-email')?.value.trim() || '';
  const plan = normalizePlanName(document.getElementById('add-member-plan')?.value);
  const joinDate = document.getElementById('add-member-join')?.value || getTodayISO();
  const expiryDate = document.getElementById('add-member-expiry')?.value || calculateExpiryDate(joinDate, plan);

  if (!name || !phone) {
    showToast('Name and Phone are required.', 'warning');
    return;
  }

  if (submitBtn) submitBtn.disabled = true;
  try {
    await api.addMember({ name, phone, email, plan, joinDate, expiryDate });
    showToast(`Member "${name}" added successfully!`, 'success');
    closeModal('modal-add-member');
    await syncDataCallback();
  } catch (err) {
    showToast(err.message || 'Failed to add member.', 'error');
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

/* ================= 3. WHATSAPP QUICK MODAL ================= */

export function openWhatsAppModal(memberId, initialTemplate = 'feeReminder') {
  const member = findMemberById(memberId);
  if (!member) {
    showToast('Member not found.', 'error');
    return;
  }

  const formatted = formatWhatsAppPhone(member.phone);
  if (!formatted) {
    showToast('This member does not have a valid WhatsApp phone number.', 'error');
    return;
  }

  activeWaMember = member;
  const titleEl = document.getElementById('wa-modal-member-info');
  if (titleEl) {
    titleEl.textContent = `${member.name} · +${formatted}`;
  }

  applyWhatsAppTemplate(initialTemplate);
  openModal('modal-whatsapp');
}

export function applyWhatsAppTemplate(templateType) {
  if (!activeWaMember) return;
  const textarea = document.getElementById('wa-message-text');
  if (textarea) {
    textarea.value = buildWhatsAppTemplate(templateType, activeWaMember, state.settings);
    textarea.focus();
  }

  document.querySelectorAll('[data-wa-template]').forEach((btn) => {
    const isActive = btn.getAttribute('data-wa-template') === templateType;
    btn.className = isActive
      ? 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 text-slate-950 transition'
      : 'px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition';
  });
}

export async function handleSendWhatsAppModal(e) {
  e.preventDefault();
  if (!activeWaMember) return;
  const msg = document.getElementById('wa-message-text')?.value.trim();
  if (!msg) {
    showToast('Please enter a message to send.', 'warning');
    return;
  }
  const ok = await openWhatsAppLink(activeWaMember.phone, msg);
  if (ok) {
    closeModal('modal-whatsapp');
  }
}

/* ================= 4. OWNER EDIT MEMBER MODAL ================= */

export function openOwnerEditMemberModal(memberId) {
  const member = findMemberById(memberId);
  if (!member) {
    showToast('Member not found.', 'error');
    return;
  }

  document.getElementById('oem-member-id').value = member.memberId;
  document.getElementById('oem-member-title').textContent = `${member.name} (${member.memberId})`;
  document.getElementById('oem-plan').value = normalizePlanName(member.plan);
  document.getElementById('oem-join-date').value = member.joinDate || getTodayISO();
  document.getElementById('oem-expiry-date').value = member.expiryDate || calculateExpiryDate(member.joinDate, member.plan);
  document.getElementById('oem-status').value = getEffectiveStatus(member);
  document.getElementById('oem-pin').value = '';

  openModal('modal-owner-edit-member');
}

export function recalcOwnerEditMemberExpiry() {
  const plan = document.getElementById('oem-plan')?.value;
  const joinDate = document.getElementById('oem-join-date')?.value;
  const expiryInput = document.getElementById('oem-expiry-date');
  if (expiryInput && joinDate) {
    expiryInput.value = calculateExpiryDate(joinDate, plan);
  }
}

export async function handleOwnerEditMemberSubmit(e) {
  e.preventDefault();
  const submitBtn = document.getElementById('btn-submit-oem');
  const memberId = document.getElementById('oem-member-id')?.value.trim();
  const plan = normalizePlanName(document.getElementById('oem-plan')?.value);
  const joinDate = document.getElementById('oem-join-date')?.value;
  const expiryDate = document.getElementById('oem-expiry-date')?.value;
  const status = document.getElementById('oem-status')?.value;
  const ownerPin = document.getElementById('oem-pin')?.value.trim();

  if (!ownerPin) {
    showToast('Owner PIN is required to save edits.', 'warning');
    return;
  }

  if (submitBtn) submitBtn.disabled = true;
  try {
    await api.ownerEditMember({
      ownerPin,
      memberId,
      plan,
      joinDate,
      expiryDate,
      status,
    });
    document.getElementById('oem-pin').value = '';
    showToast('Member dates & plan updated by Owner.', 'success');
    closeModal('modal-owner-edit-member');
    await syncDataCallback();
  } catch (err) {
    showToast(err.message || 'Invalid Owner PIN or update failed.', 'error');
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

/* ================= 5. OWNER EDIT ATTENDANCE MODAL ================= */

export function openOwnerEditAttendanceModal(logId) {
  const log = findAttendanceById(logId);
  if (!log) {
    showToast('Attendance log not found.', 'error');
    return;
  }

  document.getElementById('oea-log-id').value = log.logId;
  document.getElementById('oea-subtitle').textContent = `${log.memberName} (${log.memberId}) · Log ${log.logId}`;
  document.getElementById('oea-date').value = log.date || getTodayISO();
  document.getElementById('oea-time').value = log.checkInTime || '';
  document.getElementById('oea-pin').value = '';

  openModal('modal-owner-edit-attendance');
}

export async function handleOwnerEditAttendanceSubmit(e) {
  e.preventDefault();
  const submitBtn = document.getElementById('btn-submit-oea');
  const logId = document.getElementById('oea-log-id')?.value.trim();
  const date = document.getElementById('oea-date')?.value;
  const checkInTime = document.getElementById('oea-time')?.value.trim();
  const ownerPin = document.getElementById('oea-pin')?.value.trim();

  if (!date || !checkInTime) {
    showToast('Date and Check-In Time are required.', 'warning');
    return;
  }
  if (!ownerPin) {
    showToast('Owner PIN is required to edit attendance.', 'warning');
    return;
  }

  if (submitBtn) submitBtn.disabled = true;
  try {
    await api.ownerEditAttendance({
      ownerPin,
      logId,
      date,
      checkInTime,
    });
    document.getElementById('oea-pin').value = '';
    showToast('Attendance date & time updated by Owner.', 'success');
    closeModal('modal-owner-edit-attendance');
    await syncDataCallback();
  } catch (err) {
    showToast(err.message || 'Invalid Owner PIN or update failed.', 'error');
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}
