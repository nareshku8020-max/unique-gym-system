import { api, fetchAllFromUrl } from './api.js';
import { getSavedRawApiInput, resolveApiUrl, saveApiUrl } from './config.js';
import { findAttendanceById, findMemberById, findPendingById, state } from './state.js';
import {
  addDaysToISO,
  buildWhatsAppTemplate,
  calculateExpiryDate,
  debounce,
  escapeHtml,
  formatCurrency,
  formatDisplayDate,
  formatWhatsAppPhone,
  getEffectiveStatus,
  getPlanDays,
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
      `Connected to Google Sheets (${data.members.length} members, ${data.payments.length} payments, ${data.attendance.length} check-ins).`,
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
    if (statusBox) setDbStatusBox(statusBox, 'Please enter a valid Deployment ID or full /exec URL.', 'error');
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

export function suggestNextLocalUniqueId() {
  let max = 1000;
  [...state.members, ...(state.pendingRequests || [])].forEach((m) => {
    const match = String(m.uniqueId || m.memberId || '').match(/^UG-(\d+)$/i);
    if (match) {
      const n = parseInt(match[1], 10);
      if (Number.isFinite(n) && n > max) max = n;
    }
  });
  return `UG-${max + 1}`;
}

export function openAddMemberModal() {
  const form = document.getElementById('form-add-member');
  if (form) form.reset();

  const joinInput = document.getElementById('add-member-join');
  const planSelect = document.getElementById('add-member-plan');
  const expiryInput = document.getElementById('add-member-expiry');
  const uidInput = document.getElementById('add-member-unique-id');
  const uidStatus = document.getElementById('add-member-id-status');

  refreshAddMemberPlanLabels();

  const today = getTodayISO();
  if (joinInput) joinInput.value = today;
  if (planSelect) planSelect.value = '1 Month';
  if (expiryInput) expiryInput.value = calculateExpiryDate(today, '1 Month');
  if (uidInput) uidInput.value = suggestNextLocalUniqueId();
  if (uidStatus) {
    uidStatus.textContent = 'Auto-suggested available ID (you can customize e.g. UG-RAHUL).';
    uidStatus.className = 'text-[11px] text-emerald-400 mt-1';
  }
  updateAddMemberFeePreview();

  openModal('modal-add-member');
}

export function refreshAddMemberPlanLabels() {
  const opt1 = document.getElementById('add-plan-opt-1m');
  const opt3 = document.getElementById('add-plan-opt-3m');
  const opt6 = document.getElementById('add-plan-opt-6m');
  const opt12 = document.getElementById('add-plan-opt-1y');
  if (opt1) opt1.textContent = `1 Month (+30 Days) — ${formatCurrency(state.settings.OneMonthFee)}`;
  if (opt3) opt3.textContent = `3 Months (+90 Days) — ${formatCurrency(state.settings.ThreeMonthFee)}`;
  if (opt6) opt6.textContent = `6 Months (+180 Days) — ${formatCurrency(state.settings.SixMonthFee)}`;
  if (opt12) opt12.textContent = `1 Year (+365 Days) — ${formatCurrency(state.settings.OneYearFee)}`;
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
  const amountInp = document.getElementById('add-member-amount');
  if (!planSelect) return;
  const fee = getPlanFee(planSelect.value, state.settings);
  if (feeEl) feeEl.textContent = `Live Plan Fee: ${formatCurrency(fee)}`;
  if (amountInp) amountInp.value = String(fee);
}

export const checkAddMemberUniqueIdLive = debounce(async () => {
  const input = document.getElementById('add-member-unique-id');
  const statusEl = document.getElementById('add-member-id-status');
  if (!input || !statusEl) return;

  const raw = input.value.trim().toUpperCase().replace(/\s+/g, '-');
  if (!raw) {
    statusEl.textContent = `Will auto-assign ${suggestNextLocalUniqueId()}.`;
    statusEl.className = 'text-[11px] text-slate-400 mt-1';
    return;
  }
  if (!/^[A-Z0-9][A-Z0-9_-]{2,23}$/.test(raw)) {
    statusEl.textContent = 'Use 3–24 letters, numbers, hyphens, or underscores.';
    statusEl.className = 'text-[11px] text-amber-300 mt-1';
    return;
  }
  const takenLocal = [...state.members, ...(state.pendingRequests || [])].some(
    (m) => String(m.uniqueId || m.memberId || '').toUpperCase() === raw
  );
  if (takenLocal) {
    statusEl.textContent = `${raw} is already taken. Try ${suggestNextLocalUniqueId()}.`;
    statusEl.className = 'text-[11px] text-rose-400 font-medium mt-1';
    return;
  }
  statusEl.textContent = `${raw} is available!`;
  statusEl.className = 'text-[11px] text-emerald-400 font-medium mt-1';
}, 150);

export async function handleAddMemberSubmit(e) {
  e.preventDefault();
  const submitBtn = document.getElementById('btn-submit-add-member');
  const name = document.getElementById('add-member-name')?.value.trim();
  const uniqueId = document.getElementById('add-member-unique-id')?.value.trim().toUpperCase();
  const phone = document.getElementById('add-member-phone')?.value.trim();
  const email = document.getElementById('add-member-email')?.value.trim();
  const password = document.getElementById('add-member-password')?.value.trim();
  const plan = normalizePlanName(document.getElementById('add-member-plan')?.value);
  const joinDate = document.getElementById('add-member-join')?.value || getTodayISO();
  const expiryDate = document.getElementById('add-member-expiry')?.value || calculateExpiryDate(joinDate, plan);
  const amount = Number(document.getElementById('add-member-amount')?.value) || 0;
  const method = document.getElementById('add-member-method')?.value || 'Cash';
  const logPayment = document.getElementById('add-member-log-pay')?.checked !== false;

  const digits = phone.replace(/\D/g, '');
  if (!name || digits.length < 10) {
    showToast('Name and valid 10-digit Phone are required.', 'warning');
    return;
  }
  if (!email || !email.includes('@')) {
    showToast('Valid Email Address is required for OTP & notifications.', 'warning');
    return;
  }
  if (!password || password.length < 4) {
    showToast('Member Login Password (min 4 characters) is required.', 'warning');
    return;
  }

  if (submitBtn) submitBtn.disabled = true;
  try {
    const res = await api.addMember({
      name,
      uniqueId,
      phone,
      email,
      password,
      plan,
      joinDate,
      expiryDate,
      amount,
      method,
      logPayment,
    });
    showToast(`Member "${name}" (${res.uniqueId || res.memberId}) added successfully!`, 'success');
    closeModal('modal-add-member');
    await syncDataCallback();
  } catch (err) {
    showToast(err.message || 'Failed to add member.', 'error');
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

/* ================= 3. OWNER RENEW MEMBERSHIP MODAL ================= */

export function openRenewMemberModal(memberId) {
  const member = findMemberById(memberId);
  if (!member) {
    showToast('Member not found.', 'error');
    return;
  }

  const uid = member.uniqueId || member.memberId;
  document.getElementById('orm-member-id').value = uid;
  document.getElementById('orm-member-title').textContent = `${member.name} (${uid}) · Current Exp: ${formatDisplayDate(member.expiryDate)}`;
  document.getElementById('orm-plan').value = ['1 Month', '3 Months', '6 Months', '1 Year'].includes(member.plan)
    ? member.plan
    : '1 Month';
  document.getElementById('orm-custom-days').value = '30';
  document.getElementById('orm-notes').value = '';
  document.getElementById('orm-pin').value = '';

  updateRenewModalPreview();
  openModal('modal-owner-renew');
}

export function updateRenewModalPreview() {
  const memberId = document.getElementById('orm-member-id')?.value;
  const member = findMemberById(memberId);
  const plan = document.getElementById('orm-plan')?.value || '1 Month';
  const customWrap = document.getElementById('orm-custom-wrap');
  const amountEl = document.getElementById('orm-amount');
  const previewEl = document.getElementById('orm-preview');

  if (customWrap) customWrap.classList.toggle('hidden', plan !== 'Custom');
  if (amountEl && plan !== 'Custom') {
    amountEl.value = String(getPlanFee(plan, state.settings));
  }

  const days = getPlanDays(plan, document.getElementById('orm-custom-days')?.value);
  const today = getTodayISO();
  const baseDate = member && member.expiryDate && member.expiryDate > today ? member.expiryDate : today;
  const nextExpiry = addDaysToISO(baseDate, days);
  if (previewEl) {
    previewEl.textContent = `New Validity: ${formatDisplayDate(nextExpiry)} (+${days} days from ${formatDisplayDate(baseDate)}). Auto-logs payment, adds member dashboard banner & emails confirmation.`;
  }
}

export async function handleRenewMemberSubmit(e) {
  e.preventDefault();
  const btn = document.getElementById('btn-submit-orm');
  const memberId = document.getElementById('orm-member-id')?.value.trim();
  const plan = document.getElementById('orm-plan')?.value;
  const customDays = Number(document.getElementById('orm-custom-days')?.value) || 30;
  const amount = Number(document.getElementById('orm-amount')?.value);
  const method = document.getElementById('orm-method')?.value || 'Cash';
  const notes = document.getElementById('orm-notes')?.value.trim();
  const ownerPin = document.getElementById('orm-pin')?.value.trim();

  if (!ownerPin) {
    showToast('Owner PIN is required to renew membership.', 'warning');
    return;
  }

  if (btn) btn.disabled = true;
  try {
    const res = await api.renewMembership({
      ownerPin,
      memberId,
      plan,
      customDays,
      amount,
      method,
      notes,
    });
    document.getElementById('orm-pin').value = '';
    closeModal('modal-owner-renew');
    showToast(
      `Renewed until ${formatDisplayDate(res.expiryDate)}! Receipt ${res.paymentId}${res.emailSent ? ' · Email sent' : ''}`,
      'success'
    );
    await syncDataCallback();
  } catch (err) {
    showToast(err.message || 'Renewal failed.', 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* ================= 4. DELETE MEMBER MODAL (PERMANENT + OWNER PIN) ================= */

export function openDeleteMemberModal(memberId) {
  const member = findMemberById(memberId);
  if (!member) {
    showToast('Member not found.', 'error');
    return;
  }

  const uid = member.uniqueId || member.memberId;
  document.getElementById('odm-member-id').value = uid;
  document.getElementById('odm-warning').textContent =
    `Are you sure you want to permanently delete ${member.name} (${uid} · ${member.phone})? This removes them from Google Sheets, invalidates their login session immediately, and frees up their phone number and Unique Member ID.`;
  document.getElementById('odm-pin').value = '';
  openModal('modal-owner-delete-member');
}

export async function handleDeleteMemberSubmit(e) {
  e.preventDefault();
  const btn = document.getElementById('btn-submit-odm');
  const memberId = document.getElementById('odm-member-id')?.value.trim();
  const ownerPin = document.getElementById('odm-pin')?.value.trim();

  if (!ownerPin) {
    showToast('Owner PIN is required to permanently delete a member.', 'warning');
    return;
  }

  if (btn) btn.disabled = true;
  try {
    const res = await api.deleteMember({ ownerPin, memberId });
    document.getElementById('odm-pin').value = '';
    closeModal('modal-owner-delete-member');
    showToast(res.message || 'Member permanently deleted.', 'success');
    await syncDataCallback();
  } catch (err) {
    showToast(err.message || 'Delete failed.', 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* ================= 5. WHATSAPP QUICK MODAL ================= */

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
    titleEl.textContent = `${member.name} (${member.uniqueId || member.memberId}) · +${formatted}`;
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
      : 'px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/10 transition';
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
  if (ok) closeModal('modal-whatsapp');
}

/* ================= 6. OWNER EDIT MEMBER MODAL ================= */

export function openOwnerEditMemberModal(memberId) {
  const member = findMemberById(memberId);
  if (!member) {
    showToast('Member not found.', 'error');
    return;
  }

  const uid = member.uniqueId || member.memberId;
  document.getElementById('oem-member-id').value = uid;
  document.getElementById('oem-member-title').textContent = `${member.name} (${uid})`;
  document.getElementById('oem-email').value = member.email || '';
  document.getElementById('oem-plan').value = normalizePlanName(member.plan);
  document.getElementById('oem-join-date').value = member.joinDate || getTodayISO();
  document.getElementById('oem-expiry-date').value = member.expiryDate || calculateExpiryDate(member.joinDate, member.plan);
  document.getElementById('oem-status').value = getEffectiveStatus(member);
  document.getElementById('oem-new-password').value = '';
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
  const email = document.getElementById('oem-email')?.value.trim();
  const plan = normalizePlanName(document.getElementById('oem-plan')?.value);
  const joinDate = document.getElementById('oem-join-date')?.value;
  const expiryDate = document.getElementById('oem-expiry-date')?.value;
  const status = document.getElementById('oem-status')?.value;
  const newPassword = document.getElementById('oem-new-password')?.value.trim();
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
      email,
      plan,
      joinDate,
      expiryDate,
      status,
      newPassword,
    });
    document.getElementById('oem-pin').value = '';
    showToast('Member record updated by Owner.', 'success');
    closeModal('modal-owner-edit-member');
    await syncDataCallback();
  } catch (err) {
    showToast(err.message || 'Invalid Owner PIN or update failed.', 'error');
  } finally {
    if (submitBtn) submitBtn.disabled = false;
  }
}

/* ================= 7. OWNER EDIT ATTENDANCE MODAL ================= */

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

  if (!date || !checkInTime || !ownerPin) {
    showToast('Date, Check-In Time, and Owner PIN are required.', 'warning');
    return;
  }

  if (submitBtn) submitBtn.disabled = true;
  try {
    await api.ownerEditAttendance({ ownerPin, logId, date, checkInTime });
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

/* ================= 8. OWNER APPROVE PENDING MODAL ================= */

export function openApprovePendingModal(memberId) {
  const pending = findPendingById(memberId) || findMemberById(memberId);
  if (!pending) {
    showToast('Pending registration not found.', 'error');
    return;
  }

  const uid = pending.uniqueId || pending.memberId;
  const plan = ['1 Month', '3 Months', '6 Months', '1 Year'].includes(pending.plan) ? pending.plan : '1 Month';
  const today = getTodayISO();

  document.getElementById('oap-member-id').value = uid;
  document.getElementById('oap-member-title').textContent = `${pending.name} (${uid})`;
  const detailsEl = document.getElementById('oap-member-details');
  if (detailsEl) {
    detailsEl.innerHTML = `
      <div><strong class="text-slate-100">Phone:</strong> ${escapeHtml(pending.phone || '—')} · <strong class="text-slate-100">Email:</strong> ${escapeHtml(pending.email || '—')}</div>
      <div><strong class="text-slate-100">Requested Plan:</strong> ${escapeHtml(pending.plan || '1 Month')} · <strong class="text-slate-100">Submitted:</strong> ${escapeHtml(formatDisplayDate(pending.submittedAt || pending.joinDate || today))}</div>`;
  }
  document.getElementById('oap-plan').value = plan;
  document.getElementById('oap-join-date').value = today;
  document.getElementById('oap-amount').value = String(getPlanFee(plan, state.settings));
  document.getElementById('oap-method').value = 'Cash';
  document.getElementById('oap-pin').value = state.sessionOwnerPin || '';

  updateApprovePendingPreview();
  openModal('modal-owner-approve');
}

export function updateApprovePendingPreview() {
  const plan = document.getElementById('oap-plan')?.value || '1 Month';
  const joinDate = document.getElementById('oap-join-date')?.value || getTodayISO();
  const expiryDate = calculateExpiryDate(joinDate, plan);
  const days = getPlanDays(plan);
  const previewEl = document.getElementById('oap-preview');
  if (previewEl) {
    previewEl.textContent = `Moves member to Active (${formatDisplayDate(joinDate)} → ${formatDisplayDate(expiryDate)}, +${days}d), preserves their Unique ID & Password, logs payment, adds welcome notification & sends approval email.`;
  }
}

export async function handleApprovePendingSubmit(e) {
  e.preventDefault();
  const btn = document.getElementById('btn-submit-oap');
  const memberId = document.getElementById('oap-member-id')?.value.trim();
  const plan = normalizePlanName(document.getElementById('oap-plan')?.value);
  const joinDate = document.getElementById('oap-join-date')?.value || getTodayISO();
  const expiryDate = calculateExpiryDate(joinDate, plan);
  const amount = Number(document.getElementById('oap-amount')?.value) || 0;
  const method = document.getElementById('oap-method')?.value || 'Cash';
  const ownerPin = document.getElementById('oap-pin')?.value.trim();

  if (!ownerPin) {
    showToast('Owner PIN is required to approve a registration.', 'warning');
    return;
  }

  if (btn) btn.disabled = true;
  try {
    const res = await api.approveMember({
      ownerPin,
      memberId,
      plan,
      joinDate,
      expiryDate,
      amount,
      method,
    });
    state.sessionOwnerPin = ownerPin;
    closeModal('modal-owner-approve');
    showToast(
      `Approved & activated (${res.uniqueId || memberId}) until ${formatDisplayDate(res.expiryDate)}!${res.paymentId ? ' Receipt ' + res.paymentId : ''}${res.emailSent ? ' · Email sent' : ''}`,
      'success'
    );
    await syncDataCallback();
  } catch (err) {
    if (/Invalid Owner PIN/i.test(err.message || '')) state.sessionOwnerPin = '';
    showToast(err.message || 'Approval failed.', 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

/* ================= 9. OWNER REJECT PENDING MODAL ================= */

export function openRejectPendingModal(memberId) {
  const pending = findPendingById(memberId) || findMemberById(memberId);
  if (!pending) {
    showToast('Pending registration not found.', 'error');
    return;
  }

  const uid = pending.uniqueId || pending.memberId;
  document.getElementById('orj-member-id').value = uid;
  document.getElementById('orj-warning').textContent =
    `Reject pending registration for ${pending.name} (${uid} · ${pending.phone}${pending.email ? ' · ' + pending.email : ''} · Plan: ${pending.plan})? This removes the pending request cleanly and frees up their Phone Number and Unique Member ID if they register again later.`;
  document.getElementById('orj-pin').value = state.sessionOwnerPin || '';
  openModal('modal-owner-reject');
}

export async function handleRejectPendingSubmit(e) {
  e.preventDefault();
  const btn = document.getElementById('btn-submit-orj');
  const memberId = document.getElementById('orj-member-id')?.value.trim();
  const ownerPin = document.getElementById('orj-pin')?.value.trim();

  if (!ownerPin) {
    showToast('Owner PIN is required to reject a pending registration.', 'warning');
    return;
  }

  if (btn) btn.disabled = true;
  try {
    const res = await api.rejectMember({ ownerPin, memberId });
    state.sessionOwnerPin = ownerPin;
    closeModal('modal-owner-reject');
    showToast(res.message || 'Pending registration rejected and removed.', 'info');
    await syncDataCallback();
  } catch (err) {
    if (/Invalid Owner PIN/i.test(err.message || '')) state.sessionOwnerPin = '';
    showToast(err.message || 'Reject failed.', 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}
