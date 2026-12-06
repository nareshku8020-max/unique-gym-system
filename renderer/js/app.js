import { api } from './api.js';
import { APP_CONFIG, getSavedApiUrl } from './config.js';
import {
  applyWhatsAppTemplate,
  closeModal,
  handleAddMemberSubmit,
  handleOwnerEditAttendanceSubmit,
  handleOwnerEditMemberSubmit,
  handleSaveDbSettings,
  handleSendWhatsAppModal,
  handleTestDbConnection,
  openAddMemberModal,
  openDbSetupModal,
  openOwnerEditAttendanceModal,
  openOwnerEditMemberModal,
  openWhatsAppModal,
  recalcOwnerEditMemberExpiry,
  setSyncCallback,
  updateAddMemberExpiry,
  updateDbResolvedPreview,
} from './modals.js';
import { findMemberById, state } from './state.js';
import {
  addDaysToISO,
  buildWhatsAppTemplate,
  calculateExpiryDate,
  getCurrentTime12h,
  getEffectiveStatus,
  getPlanFee,
  getTodayISO,
  normalizePlanName,
  openWhatsAppLink,
  showToast,
} from './utils.js';
import {
  buildPrintablePosterHtml,
  renderAllViews,
  renderAttendance,
  renderHeaderAndBadges,
  renderMembers,
  renderPayments,
  renderQrPreviewState,
} from './views.js';

function startLiveClock() {
  const el = document.getElementById('live-clock');
  const update = () => {
    if (!el) return;
    const now = new Date();
    el.textContent = now.toLocaleString('en-IN', {
      weekday: 'short',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });
  };
  update();
  setInterval(update, 1000);
}

function setLoadingOverlay(visible, label = 'Syncing with Google Sheets...') {
  const overlay = document.getElementById('global-sync-bar');
  const text = document.getElementById('global-sync-text');
  if (overlay) {
    overlay.classList.toggle('hidden', !visible);
    overlay.classList.toggle('flex', visible);
  }
  if (text && label) text.textContent = label;
}

export async function syncAllData({ silent = false } = {}) {
  const apiUrl = getSavedApiUrl();
  if (!apiUrl) {
    state.dbStatus = 'disconnected';
    state.dbStatusMessage = 'Not Configured';
    renderAllViews();
    return false;
  }

  state.isLoading = true;
  state.dbStatus = 'syncing';
  renderHeaderAndBadges();
  setLoadingOverlay(true, 'Syncing data with Google Sheets...');

  try {
    const data = await api.getAll(apiUrl);
    state.members = data.members;
    state.payments = data.payments;
    state.attendance = data.attendance;
    state.settings = data.settings;
    state.dbStatus = 'connected';
    state.dbStatusMessage = 'Connected to Google Sheets';
    state.lastSyncedAt = new Date();
    renderAllViews();
    if (!silent) {
      showToast('Synced latest data from Google Sheets.', 'success');
    }
    return true;
  } catch (err) {
    state.dbStatus = 'error';
    state.dbStatusMessage = 'Sync Failed';
    renderHeaderAndBadges();
    showToast(err.message || 'Failed to sync with Google Sheets.', 'error');
    return false;
  } finally {
    state.isLoading = false;
    renderHeaderAndBadges();
    setLoadingOverlay(false);
  }
}

function switchView(viewName) {
  state.activeView = viewName;

  document.querySelectorAll('[data-view-section]').forEach((sec) => {
    const match = sec.getAttribute('data-view-section') === viewName;
    sec.classList.toggle('hidden', !match);
  });

  document.querySelectorAll('[data-nav-view]').forEach((btn) => {
    const active = btn.getAttribute('data-nav-view') === viewName;
    btn.classList.toggle('active', active);
  });

  if (viewName === 'qr') {
    renderQrPreviewState();
  }
}

async function handleApproveMember(memberId) {
  const member = findMemberById(memberId);
  if (!member) return;

  const plan = normalizePlanName(member.plan);
  const joinDate = member.joinDate || getTodayISO();
  const expiryDate = member.expiryDate || calculateExpiryDate(joinDate, plan);

  setLoadingOverlay(true, `Activating ${member.name}...`);
  try {
    await api.updateMemberStatus({
      memberId: member.memberId,
      status: 'Active',
      expiryDate,
    });
    showToast(`${member.name} approved & activated!`, 'success');
    await syncAllData({ silent: true });
  } catch (err) {
    showToast(err.message || 'Failed to approve member.', 'error');
  } finally {
    setLoadingOverlay(false);
  }
}

async function handleQuickRenew(memberId, plan) {
  const member = findMemberById(memberId);
  if (!member) return;

  const normalizedPlan = normalizePlanName(plan);
  const daysToAdd = APP_CONFIG.PLANS[normalizedPlan].days;
  const today = getTodayISO();
  // Extend from current expiry if still in future, otherwise from today
  const baseDate = member.expiryDate && member.expiryDate > today ? member.expiryDate : today;
  const nextExpiry = addDaysToISO(baseDate, daysToAdd);

  setLoadingOverlay(true, `Renewing ${member.name} (${normalizedPlan})...`);
  try {
    await api.updateMemberStatus({
      memberId: member.memberId,
      status: 'Active',
      expiryDate: nextExpiry,
    });
    showToast(`${member.name} renewed (${normalizedPlan}) until ${nextExpiry}!`, 'success');
    await syncAllData({ silent: true });
  } catch (err) {
    showToast(err.message || 'Quick renewal failed.', 'error');
  } finally {
    setLoadingOverlay(false);
  }
}

async function handleToggleMemberStatus(memberId) {
  const member = findMemberById(memberId);
  if (!member) return;

  const current = getEffectiveStatus(member);
  const nextStatus = current === 'Inactive' ? 'Active' : 'Inactive';

  setLoadingOverlay(true, `Updating ${member.name} to ${nextStatus}...`);
  try {
    await api.updateMemberStatus({
      memberId: member.memberId,
      status: nextStatus,
      expiryDate: member.expiryDate || calculateExpiryDate(member.joinDate || getTodayISO(), member.plan),
    });
    showToast(`${member.name} marked as ${nextStatus}.`, 'success');
    await syncAllData({ silent: true });
  } catch (err) {
    showToast(err.message || 'Failed to update status.', 'error');
  } finally {
    setLoadingOverlay(false);
  }
}

async function handleQuickCheckIn(memberId) {
  const member = findMemberById(memberId);
  if (!member) return;

  const today = getTodayISO();
  const duplicate = state.attendance.some(
    (a) =>
      a.date === today &&
      String(a.memberId || '').trim().toUpperCase() === String(member.memberId).trim().toUpperCase()
  );

  if (duplicate) {
    showToast(`${member.name} is already checked in today (${today}).`, 'warning');
    return;
  }

  const checkInTime = getCurrentTime12h();
  setLoadingOverlay(true, `Checking in ${member.name}...`);
  try {
    await api.markAttendance({
      memberId: member.memberId,
      memberName: member.name,
      date: today,
      checkInTime,
    });
    showToast(`${member.name} checked in at ${checkInTime}!`, 'success');
    await syncAllData({ silent: true });
  } catch (err) {
    showToast(err.message || 'Failed to mark attendance.', 'error');
  } finally {
    setLoadingOverlay(false);
  }
}

async function handleLogPaymentSubmit(e) {
  e.preventDefault();
  const btn = document.getElementById('btn-submit-payment');
  const memberId = document.getElementById('pay-member-select')?.value;
  const amount = Number(document.getElementById('pay-amount')?.value);
  const method = document.getElementById('pay-method')?.value || 'Cash';
  const paymentDate = document.getElementById('pay-date')?.value || getTodayISO();
  const notes = document.getElementById('pay-notes')?.value.trim() || '';

  if (!memberId) {
    showToast('Please select a member.', 'warning');
    return;
  }
  if (!Number.isFinite(amount) || amount <= 0) {
    showToast('Please enter a valid payment amount.', 'warning');
    return;
  }

  const member = findMemberById(memberId);
  if (!member) {
    showToast('Selected member not found.', 'error');
    return;
  }

  if (btn) btn.disabled = true;
  setLoadingOverlay(true, `Logging ₹${amount} payment for ${member.name}...`);
  try {
    await api.addPayment({
      memberId: member.memberId,
      memberName: member.name,
      amount,
      paymentDate,
      method,
      notes,
    });
    document.getElementById('pay-notes').value = '';
    showToast(`Payment of ₹${amount} logged for ${member.name}!`, 'success');
    await syncAllData({ silent: true });
  } catch (err) {
    showToast(err.message || 'Failed to log payment.', 'error');
  } finally {
    if (btn) btn.disabled = false;
    setLoadingOverlay(false);
  }
}

function setOwnerControlsLocked(locked) {
  const container = document.getElementById('owner-settings-fields');
  const lockBanner = document.getElementById('owner-lock-status');
  const saveBtn = document.getElementById('btn-save-owner-settings');
  const toggleBtn = document.getElementById('btn-toggle-owner-lock');
  if (!container) return;

  container.dataset.unlocked = locked ? 'false' : 'true';
  container.querySelectorAll('input[data-owner-field]').forEach((inp) => {
    inp.disabled = locked;
  });
  if (saveBtn) saveBtn.disabled = locked;
  if (lockBanner) {
    lockBanner.textContent = locked
      ? 'Locked — Enter Owner PIN and click Unlock to edit fees & timings.'
      : 'Unlocked — Edit values below and click Save Settings to verify PIN on server.';
    lockBanner.className = locked
      ? 'text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg px-3 py-2'
      : 'text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-lg px-3 py-2';
  }
  if (toggleBtn) {
    toggleBtn.textContent = locked ? 'Unlock Fields' : 'Lock Fields';
  }
}

async function handleOwnerSettingsSubmit(e) {
  e.preventDefault();
  const pinInput = document.getElementById('owner-pin-input');
  const ownerPin = pinInput?.value.trim();
  const oneMonthFee = Number(document.getElementById('owner-input-1m')?.value);
  const threeMonthFee = Number(document.getElementById('owner-input-3m')?.value);
  const morningTiming = document.getElementById('owner-input-morning')?.value.trim();
  const eveningTiming = document.getElementById('owner-input-evening')?.value.trim();

  if (!ownerPin) {
    showToast('Please enter the Owner PIN.', 'warning');
    pinInput?.focus();
    return;
  }
  if (!Number.isFinite(oneMonthFee) || oneMonthFee <= 0 || !Number.isFinite(threeMonthFee) || threeMonthFee <= 0) {
    showToast('Please enter valid positive numbers for 1 Month and 3 Months fees.', 'warning');
    return;
  }
  if (!morningTiming || !eveningTiming) {
    showToast('Morning and Evening timings cannot be empty.', 'warning');
    return;
  }

  const saveBtn = document.getElementById('btn-save-owner-settings');
  if (saveBtn) saveBtn.disabled = true;
  setLoadingOverlay(true, 'Verifying Owner PIN & updating settings...');

  try {
    await api.updateSettings({
      ownerPin,
      settings: {
        OneMonthFee: oneMonthFee,
        ThreeMonthFee: threeMonthFee,
        MorningTiming: morningTiming,
        EveningTiming: eveningTiming,
      },
    });
    pinInput.value = '';
    setOwnerControlsLocked(true);
    showToast('Gym fees & timings updated successfully!', 'success');
    await syncAllData({ silent: true });
  } catch (err) {
    showToast(err.message || 'Invalid Owner PIN.', 'error');
  } finally {
    setLoadingOverlay(false);
    const container = document.getElementById('owner-settings-fields');
    if (saveBtn) saveBtn.disabled = container?.dataset.unlocked !== 'true';
  }
}

function handleDownloadQrPng() {
  if (!state.qrDataUrl) {
    showToast('Generate a QR code first.', 'warning');
    return;
  }
  const a = document.createElement('a');
  a.href = state.qrDataUrl;
  a.download = 'unique-gym-member-app-qr.png';
  document.body.appendChild(a);
  a.click();
  a.remove();
  showToast('QR code PNG downloaded!', 'success');
}

async function handlePrintPoster() {
  if (!state.qrDataUrl) {
    showToast('Generate a QR code first.', 'warning');
    return;
  }
  const html = buildPrintablePosterHtml();
  try {
    if (window.uniqueGymAPI && typeof window.uniqueGymAPI.printPoster === 'function') {
      const res = await window.uniqueGymAPI.printPoster(html);
      if (!res?.ok && res?.error && !/cancel/i.test(res.error)) {
        showToast(res.error, 'error');
      }
      return;
    }
    const w = window.open('', '_blank');
    if (w) {
      w.document.write(html);
      w.document.close();
      w.print();
    }
  } catch (err) {
    showToast(err.message || 'Failed to print poster.', 'error');
  }
}

function bindEvents() {
  // Navigation
  document.querySelectorAll('[data-nav-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      switchView(btn.getAttribute('data-nav-view'));
    });
  });

  // Top Header buttons
  document.getElementById('btn-refresh-data')?.addEventListener('click', () => syncAllData({ silent: false }));
  document.getElementById('btn-open-settings')?.addEventListener('click', openDbSetupModal);
  document.getElementById('btn-open-add-member')?.addEventListener('click', openAddMemberModal);
  document.getElementById('btn-dash-view-pending')?.addEventListener('click', () => switchView('pending'));

  // Close modal buttons & backdrop click
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close-modal')));
  });
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal(backdrop.id);
    });
  });

  // Database Setup Modal
  document.getElementById('db-script-input')?.addEventListener('input', updateDbResolvedPreview);
  document.getElementById('btn-test-db')?.addEventListener('click', handleTestDbConnection);
  document.getElementById('form-db-setup')?.addEventListener('submit', handleSaveDbSettings);

  // Add Member Modal
  document.getElementById('add-member-plan')?.addEventListener('change', updateAddMemberExpiry);
  document.getElementById('add-member-join')?.addEventListener('change', updateAddMemberExpiry);
  document.getElementById('form-add-member')?.addEventListener('submit', handleAddMemberSubmit);

  // WhatsApp Modal
  document.querySelectorAll('[data-wa-template]').forEach((btn) => {
    btn.addEventListener('click', () => applyWhatsAppTemplate(btn.getAttribute('data-wa-template')));
  });
  document.getElementById('form-whatsapp')?.addEventListener('submit', handleSendWhatsAppModal);

  // Owner Edit Member Modal
  document.getElementById('btn-oem-recalc')?.addEventListener('click', recalcOwnerEditMemberExpiry);
  document.getElementById('form-owner-edit-member')?.addEventListener('submit', handleOwnerEditMemberSubmit);

  // Owner Edit Attendance Modal
  document.getElementById('form-owner-edit-attendance')?.addEventListener('submit', handleOwnerEditAttendanceSubmit);

  // Members filters
  document.getElementById('members-search')?.addEventListener('input', (e) => {
    state.filters.memberSearch = e.target.value;
    renderMembers();
  });
  document.getElementById('members-status-filter')?.addEventListener('change', (e) => {
    state.filters.memberStatus = e.target.value;
    renderMembers();
  });
  document.getElementById('members-plan-filter')?.addEventListener('change', (e) => {
    state.filters.memberPlan = e.target.value;
    renderMembers();
  });

  // Payments form & search
  const payDateEl = document.getElementById('pay-date');
  if (payDateEl) payDateEl.value = getTodayISO();

  document.getElementById('pay-member-select')?.addEventListener('change', (e) => {
    const member = findMemberById(e.target.value);
    const amountInput = document.getElementById('pay-amount');
    if (member && amountInput) {
      amountInput.value = String(getPlanFee(member.plan, state.settings));
    }
  });
  document.getElementById('btn-pay-preset-1m')?.addEventListener('click', () => {
    const amountInput = document.getElementById('pay-amount');
    if (amountInput) amountInput.value = String(state.settings.OneMonthFee);
  });
  document.getElementById('btn-pay-preset-3m')?.addEventListener('click', () => {
    const amountInput = document.getElementById('pay-amount');
    if (amountInput) amountInput.value = String(state.settings.ThreeMonthFee);
  });
  document.getElementById('form-log-payment')?.addEventListener('submit', handleLogPaymentSubmit);
  document.getElementById('payments-search')?.addEventListener('input', (e) => {
    state.filters.paymentSearch = e.target.value;
    renderPayments();
  });

  // Attendance controls
  const attDateInput = document.getElementById('attendance-date-filter');
  if (attDateInput) attDateInput.value = state.filters.attendanceDate;

  document.getElementById('attendance-checkin-search')?.addEventListener('input', (e) => {
    state.filters.attendanceCheckInSearch = e.target.value;
    renderAttendance();
  });
  attDateInput?.addEventListener('change', (e) => {
    state.filters.attendanceDate = e.target.value;
    renderAttendance();
  });
  document.getElementById('btn-att-today')?.addEventListener('click', () => {
    state.filters.attendanceDate = getTodayISO();
    if (attDateInput) attDateInput.value = state.filters.attendanceDate;
    renderAttendance();
  });
  document.getElementById('btn-att-all')?.addEventListener('click', () => {
    state.filters.attendanceDate = '';
    if (attDateInput) attDateInput.value = '';
    renderAttendance();
  });

  // QR Code tab
  document.getElementById('btn-generate-qr')?.addEventListener('click', renderQrPreviewState);
  document.getElementById('qr-member-app-url')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      renderQrPreviewState();
    }
  });
  document.getElementById('btn-download-qr')?.addEventListener('click', handleDownloadQrPng);
  document.getElementById('btn-print-poster')?.addEventListener('click', handlePrintPoster);
  document.getElementById('btn-copy-qr-link')?.addEventListener('click', async () => {
    if (!state.qrTargetUrl) {
      showToast('Generate a QR link first.', 'warning');
      return;
    }
    try {
      await navigator.clipboard.writeText(state.qrTargetUrl);
      showToast('Member App link copied to clipboard!', 'success');
    } catch {
      showToast('Could not copy link automatically.', 'warning');
    }
  });

  // Owner Controls tab
  document.getElementById('btn-toggle-owner-lock')?.addEventListener('click', () => {
    const container = document.getElementById('owner-settings-fields');
    const pinInput = document.getElementById('owner-pin-input');
    const isCurrentlyLocked = container?.dataset.unlocked !== 'true';
    if (isCurrentlyLocked) {
      if (!pinInput?.value.trim()) {
        showToast('Enter Owner PIN first to unlock fields.', 'warning');
        pinInput?.focus();
        return;
      }
      setOwnerControlsLocked(false);
    } else {
      if (pinInput) pinInput.value = '';
      setOwnerControlsLocked(true);
    }
  });
  document.getElementById('form-owner-settings')?.addEventListener('submit', handleOwnerSettingsSubmit);

  // Global event delegation for dynamic table & list buttons
  document.addEventListener('click', async (e) => {
    const target = e.target.closest('[data-action]');
    if (!target || target.disabled) return;

    const action = target.getAttribute('data-action');
    const memberId = target.getAttribute('data-member-id');
    const logId = target.getAttribute('data-log-id');

    switch (action) {
      case 'approve-member':
        await handleApproveMember(memberId);
        break;
      case 'wa-welcome': {
        const m = findMemberById(memberId);
        if (m) {
          const msg = buildWhatsAppTemplate('welcome', m, state.settings);
          await openWhatsAppLink(m.phone, msg);
        }
        break;
      }
      case 'wa-remind': {
        const m = findMemberById(memberId);
        if (m) {
          const msg = buildWhatsAppTemplate('feeReminder', m, state.settings);
          await openWhatsAppLink(m.phone, msg);
        }
        break;
      }
      case 'quick-renew':
        await handleQuickRenew(memberId, target.getAttribute('data-plan'));
        break;
      case 'toggle-status':
        await handleToggleMemberStatus(memberId);
        break;
      case 'open-wa-modal':
        openWhatsAppModal(memberId, 'feeReminder');
        break;
      case 'open-owner-edit-member':
        openOwnerEditMemberModal(memberId);
        break;
      case 'mark-checkin':
        await handleQuickCheckIn(memberId);
        break;
      case 'open-owner-edit-attendance':
        openOwnerEditAttendanceModal(logId);
        break;
      default:
        break;
    }
  });
}

document.addEventListener('DOMContentLoaded', async () => {
  setSyncCallback(() => syncAllData({ silent: true }));
  startLiveClock();
  bindEvents();
  setOwnerControlsLocked(true);
  switchView('dashboard');
  renderAllViews();

  const savedApi = getSavedApiUrl();
  if (!savedApi) {
    openDbSetupModal();
  } else {
    await syncAllData({ silent: true });
  }
});
