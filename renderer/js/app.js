import { api } from './api.js';
import { APP_CONFIG, getSavedApiUrl, getSavedMemberAppUrl } from './config.js';
import {
  applyWhatsAppTemplate,
  checkAddMemberUniqueIdLive,
  closeModal,
  handleAddMemberSubmit,
  handleApprovePendingSubmit,
  handleDeleteMemberSubmit,
  handleOwnerEditAttendanceSubmit,
  handleOwnerEditMemberSubmit,
  handleRejectPendingSubmit,
  handleRenewMemberSubmit,
  handleSaveDbSettings,
  handleSendWhatsAppModal,
  handleTestDbConnection,
  openAddMemberModal,
  openApprovePendingModal,
  openDbSetupModal,
  openDeleteMemberModal,
  openOwnerEditAttendanceModal,
  openOwnerEditMemberModal,
  openRejectPendingModal,
  openRenewMemberModal,
  openWhatsAppModal,
  recalcOwnerEditMemberExpiry,
  setSyncCallback,
  suggestNextLocalUniqueId,
  updateAddMemberExpiry,
  updateApprovePendingPreview,
  updateDbResolvedPreview,
  updateRenewModalPreview,
} from './modals.js';
import { findMemberById, findPendingById, hydrateDashboardCache, saveDashboardCache, state } from './state.js';
import {
  buildWhatsAppTemplate,
  compareVersions,
  debounce,
  getCurrentTime12h,
  getPlanFee,
  getTodayISO,
  openWhatsAppLink,
  showToast,
} from './utils.js';
import {
  buildPrintablePosterHtml,
  getDueReminderMembers,
  renderAllViews,
  renderAttendance,
  renderBulkReminders,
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
  // Refresh live IST Open/Closed indicator every minute
  setInterval(renderHeaderAndBadges, 60000);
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

async function checkForDesktopUpdates() {
  try {
    let localVer = APP_CONFIG.APP_VERSION;
    if (window.uniqueGymAPI && typeof window.uniqueGymAPI.getAppVersion === 'function') {
      const res = await window.uniqueGymAPI.getAppVersion();
      if (res?.ok && res.version) localVer = res.version;
    }

    const resp = await fetch(`${APP_CONFIG.VERSION_CHECK_URL}?t=${Date.now()}`, { cache: 'no-store' });
    if (!resp.ok) return;
    const remote = await resp.json();
    if (remote?.version && compareVersions(remote.version, localVer) > 0) {
      const banner = document.getElementById('desktop-update-banner');
      const label = document.getElementById('desktop-update-label');
      if (label) label.textContent = `Update Available (v${remote.version})`;
      banner?.classList.remove('hidden');
      banner?.classList.add('inline-flex');
    }
  } catch {
    // offline or blocked - stay silent
  }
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
  if (!silent || state.members.length === 0) {
    setLoadingOverlay(true, 'Syncing data with Google Sheets...');
  }

  try {
    const data = await api.getAll(apiUrl);
    state.members = data.members;
    state.pendingRequests = data.pendingRequests || [];
    state.payments = data.payments;
    state.attendance = data.attendance;
    state.reminderLogs = data.reminderLogs || [];
    state.settings = data.settings;
    state.dbStatus = 'connected';
    state.dbStatusMessage = 'Connected';
    state.lastSyncedAt = new Date();
    saveDashboardCache();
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
  } else if (viewName === 'reminders') {
    renderBulkReminders();
  }
}

async function handleQuickCheckIn(memberId) {
  const member = findMemberById(memberId);
  if (!member) return;

  const uid = member.uniqueId || member.memberId;
  const today = getTodayISO();
  const duplicate = state.attendance.some(
    (a) => a.date === today && String(a.memberId || '').trim().toUpperCase() === String(uid).trim().toUpperCase()
  );

  if (duplicate) {
    showToast(`${member.name} is already checked in today (${today}).`, 'warning');
    return;
  }

  const checkInTime = getCurrentTime12h();
  setLoadingOverlay(true, `Checking in ${member.name}...`);
  try {
    await api.markAttendance({ memberId: uid, memberName: member.name, date: today, checkInTime });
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

  if (!memberId || !Number.isFinite(amount) || amount <= 0) {
    showToast('Select a member and enter a valid amount.', 'warning');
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
      memberId: member.uniqueId || member.memberId,
      memberName: member.name,
      amount,
      paymentDate,
      method,
      notes,
      plan: member.plan,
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

/* ==================== BULK FEE REMINDERS ==================== */

async function handleDeskSendBulkReminders() {
  const due = getDueReminderMembers();
  const selectedIds = due
    .map((m) => String(m.uniqueId || m.memberId))
    .filter((id) => state.bulkSelectedIds.has(id.toUpperCase()));

  if (selectedIds.length === 0) {
    showToast('Select at least one member first.', 'warning');
    return;
  }

  const pinInput = document.getElementById('desk-bulk-pin');
  const ownerPin = pinInput?.value.trim();
  if (!ownerPin) {
    showToast('Enter Owner PIN to send batch reminders.', 'warning');
    pinInput?.focus();
    return;
  }

  const btn = document.getElementById('btn-desk-send-bulk');
  const resultBox = document.getElementById('desk-bulk-result');
  if (btn) btn.disabled = true;
  setLoadingOverlay(true, `Sending batch reminders to ${selectedIds.length} members...`);

  try {
    const res = await api.sendBulkReminders({ ownerPin, memberIds: selectedIds });
    if (pinInput) pinInput.value = '';
    const summary = `Batch completed! Emails sent: ${res.emailSent} · Auto-WhatsApp API sent: ${res.whatsappSent} (out of ${res.totalSelected} selected).`;
    if (resultBox) {
      resultBox.textContent = summary;
      resultBox.classList.remove('hidden');
    }
    showToast(summary, 'success');
    await syncAllData({ silent: true });
  } catch (err) {
    showToast(err.message || 'Bulk reminder failed.', 'error');
  } finally {
    if (btn) btn.disabled = false;
    setLoadingOverlay(false);
  }
}

async function handleDeskWaQueueNext() {
  const selected = getDueReminderMembers().filter((m) =>
    state.bulkSelectedIds.has(String(m.uniqueId || m.memberId).toUpperCase())
  );
  if (selected.length === 0) {
    showToast('No members selected for WhatsApp queue.', 'warning');
    return;
  }
  if (state.waQueueIndex >= selected.length) {
    showToast('All selected WhatsApp reminders sent! Click Reset to start again.', 'success');
    return;
  }

  const member = selected[state.waQueueIndex];
  state.waQueueIndex++;
  renderBulkReminders();

  const msg = buildWhatsAppTemplate('feeReminder', member, state.settings);
  await openWhatsAppLink(member.phone, msg);
}

async function handleDeskCopyWaBroadcast() {
  const selected = getDueReminderMembers().filter((m) =>
    state.bulkSelectedIds.has(String(m.uniqueId || m.memberId).toUpperCase())
  );
  if (selected.length === 0) {
    showToast('Select at least one member.', 'warning');
    return;
  }
  const text = selected
    .map((m) => `${m.name} (${m.phone}):\n${buildWhatsAppTemplate('feeReminder', m, state.settings)}`)
    .join('\n\n---\n\n');
  try {
    await navigator.clipboard.writeText(text);
    showToast(`Copied ${selected.length} personalized WhatsApp messages!`, 'success');
  } catch {
    showToast('Could not copy to clipboard.', 'error');
  }
}

/* ==================== OWNER CONTROLS ==================== */

function setOwnerControlsLocked(locked) {
  const container = document.getElementById('owner-settings-fields');
  const lockBanner = document.getElementById('owner-lock-status');
  const saveBtn = document.getElementById('btn-save-owner-settings');
  const toggleBtn = document.getElementById('btn-toggle-owner-lock');
  if (!container) return;

  container.dataset.unlocked = locked ? 'false' : 'true';
  container.querySelectorAll('[data-owner-field]').forEach((inp) => {
    inp.disabled = locked;
  });
  if (saveBtn) saveBtn.disabled = locked;
  if (lockBanner) {
    lockBanner.textContent = locked
      ? 'Locked — Enter Owner PIN and click Unlock to edit fees, weekly schedule, and OTP/WhatsApp APIs.'
      : 'Unlocked — Edit values below and click Save Settings to verify PIN on server.';
    lockBanner.className = locked
      ? 'text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3.5 py-2.5'
      : 'text-xs text-emerald-300 bg-emerald-500/10 border border-emerald-500/30 rounded-xl px-3.5 py-2.5';
  }
  if (toggleBtn) toggleBtn.textContent = locked ? 'Unlock Fields' : 'Lock Fields';
}

async function handleOwnerSettingsSubmit(e) {
  e.preventDefault();
  const pinInput = document.getElementById('owner-pin-input');
  const ownerPin = pinInput?.value.trim();

  if (!ownerPin) {
    showToast('Please enter the Owner PIN.', 'warning');
    pinInput?.focus();
    return;
  }

  const otpKeyVal = document.getElementById('owner-input-otp-key')?.value.trim();
  const waTokenVal = document.getElementById('owner-input-wa-token')?.value.trim();

  const settingsPayload = {
    OneMonthFee: Number(document.getElementById('owner-input-1m')?.value),
    ThreeMonthFee: Number(document.getElementById('owner-input-3m')?.value),
    SixMonthFee: Number(document.getElementById('owner-input-6m')?.value),
    OneYearFee: Number(document.getElementById('owner-input-1y')?.value),
    MorningTiming: document.getElementById('owner-input-morning')?.value.trim(),
    MorningDays: document.getElementById('owner-input-morning-days')?.value.trim(),
    MorningClosedDay: document.getElementById('owner-input-morning-closed')?.value,
    EveningTiming: document.getElementById('owner-input-evening')?.value.trim(),
    EveningDays: document.getElementById('owner-input-evening-days')?.value.trim(),
    EveningClosedDay: document.getElementById('owner-input-evening-closed')?.value,
    OwnerPhone: document.getElementById('owner-input-phone')?.value.trim(),
    OtpWebhookUrl: document.getElementById('owner-input-otp-url')?.value.trim(),
    OtpApiKey: otpKeyVal ? otpKeyVal : '__KEEP__',
    WhatsAppPhoneNumberId: document.getElementById('owner-input-wa-phone-id')?.value.trim(),
    WhatsAppWebhookUrl: document.getElementById('owner-input-wa-url')?.value.trim(),
    WhatsAppApiToken: waTokenVal ? waTokenVal : '__KEEP__',
  };

  const saveBtn = document.getElementById('btn-save-owner-settings');
  if (saveBtn) saveBtn.disabled = true;
  setLoadingOverlay(true, 'Verifying Owner PIN & saving settings...');

  try {
    await api.updateSettings({ ownerPin, settings: settingsPayload });
    pinInput.value = '';
    const k1 = document.getElementById('owner-input-otp-key');
    const k2 = document.getElementById('owner-input-wa-token');
    if (k1) k1.value = '';
    if (k2) k2.value = '';
    setOwnerControlsLocked(true);
    showToast('Gym settings, weekly schedule & API webhooks updated!', 'success');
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
  a.download = state.qrMode === 'owner' ? 'unique-gym-owner-app-qr.png' : 'unique-gym-member-app-qr.png';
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
      if (!res?.ok && res?.error && !/cancel/i.test(res.error)) showToast(res.error, 'error');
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
    btn.addEventListener('click', () => switchView(btn.getAttribute('data-nav-view')));
  });

  // Top Header buttons
  document.getElementById('btn-refresh-data')?.addEventListener('click', () => syncAllData({ silent: false }));
  document.getElementById('btn-open-settings')?.addEventListener('click', openDbSetupModal);
  document.getElementById('btn-open-add-member')?.addEventListener('click', openAddMemberModal);
  document.getElementById('btn-dash-view-pending')?.addEventListener('click', () => switchView('pending'));
  document.getElementById('btn-dash-open-bulk')?.addEventListener('click', () => switchView('reminders'));
  document.getElementById('desktop-update-banner')?.addEventListener('click', () => {
    const url = APP_CONFIG.GITHUB_PAGES_BASE;
    if (window.uniqueGymAPI?.openExternal) window.uniqueGymAPI.openExternal(url);
    else window.open(url, '_blank');
  });

  // Modals close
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
  document.getElementById('add-member-unique-id')?.addEventListener('input', checkAddMemberUniqueIdLive);
  document.getElementById('btn-add-suggest-id')?.addEventListener('click', () => {
    const inp = document.getElementById('add-member-unique-id');
    if (inp) {
      inp.value = suggestNextLocalUniqueId();
      checkAddMemberUniqueIdLive();
    }
  });
  document.getElementById('form-add-member')?.addEventListener('submit', handleAddMemberSubmit);

  // Renew, Delete, Approve & Reject Modals
  document.getElementById('orm-plan')?.addEventListener('change', updateRenewModalPreview);
  document.getElementById('orm-custom-days')?.addEventListener('input', updateRenewModalPreview);
  document.getElementById('form-owner-renew')?.addEventListener('submit', handleRenewMemberSubmit);
  document.getElementById('form-owner-delete-member')?.addEventListener('submit', handleDeleteMemberSubmit);
  document.getElementById('oap-plan')?.addEventListener('change', (e) => {
    const amt = document.getElementById('oap-amount');
    if (amt) amt.value = String(getPlanFee(e.target.value, state.settings));
    updateApprovePendingPreview();
  });
  document.getElementById('oap-join-date')?.addEventListener('change', updateApprovePendingPreview);
  document.getElementById('form-owner-approve')?.addEventListener('submit', handleApprovePendingSubmit);
  document.getElementById('form-owner-reject')?.addEventListener('submit', handleRejectPendingSubmit);

  // WhatsApp & Owner Edit Modals
  document.querySelectorAll('[data-wa-template]').forEach((btn) => {
    btn.addEventListener('click', () => applyWhatsAppTemplate(btn.getAttribute('data-wa-template')));
  });
  document.getElementById('form-whatsapp')?.addEventListener('submit', handleSendWhatsAppModal);
  document.getElementById('btn-oem-recalc')?.addEventListener('click', recalcOwnerEditMemberExpiry);
  document.getElementById('form-owner-edit-member')?.addEventListener('submit', handleOwnerEditMemberSubmit);
  document.getElementById('form-owner-edit-attendance')?.addEventListener('submit', handleOwnerEditAttendanceSubmit);

  // Debounced Search (150ms)
  const debouncedRenderMembers = debounce(renderMembers, 150);
  document.getElementById('members-search')?.addEventListener('input', (e) => {
    state.filters.memberSearch = e.target.value;
    debouncedRenderMembers();
  });
  document.getElementById('members-status-filter')?.addEventListener('change', (e) => {
    state.filters.memberStatus = e.target.value;
    renderMembers();
  });
  document.getElementById('members-plan-filter')?.addEventListener('change', (e) => {
    state.filters.memberPlan = e.target.value;
    renderMembers();
  });

  // Bulk Reminders Controls
  document.getElementById('btn-desk-bulk-all')?.addEventListener('click', () => {
    getDueReminderMembers().forEach((m) => state.bulkSelectedIds.add(String(m.uniqueId || m.memberId).toUpperCase()));
    state.waQueueIndex = 0;
    renderBulkReminders();
  });
  document.getElementById('btn-desk-bulk-none')?.addEventListener('click', () => {
    state.bulkSelectedIds.clear();
    state.waQueueIndex = 0;
    renderBulkReminders();
  });
  document.getElementById('btn-desk-send-bulk')?.addEventListener('click', handleDeskSendBulkReminders);
  document.getElementById('btn-desk-wa-next')?.addEventListener('click', handleDeskWaQueueNext);
  document.getElementById('btn-desk-wa-reset')?.addEventListener('click', () => {
    state.waQueueIndex = 0;
    renderBulkReminders();
    showToast('WhatsApp sequential queue reset.', 'info');
  });
  document.getElementById('btn-desk-wa-copy')?.addEventListener('click', handleDeskCopyWaBroadcast);

  document.addEventListener('change', (e) => {
    const cb = e.target.closest('[data-desk-bulk-check]');
    if (!cb) return;
    const id = String(cb.getAttribute('data-desk-bulk-check') || '').toUpperCase();
    if (cb.checked) state.bulkSelectedIds.add(id);
    else state.bulkSelectedIds.delete(id);
    state.waQueueIndex = 0;
    renderBulkReminders();
  });

  // Payments form & debounced search
  const payDateEl = document.getElementById('pay-date');
  if (payDateEl) payDateEl.value = getTodayISO();

  document.getElementById('pay-member-select')?.addEventListener('change', (e) => {
    const member = findMemberById(e.target.value);
    const amountInput = document.getElementById('pay-amount');
    if (member && amountInput) amountInput.value = String(getPlanFee(member.plan, state.settings));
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
  const debouncedRenderPayments = debounce(renderPayments, 150);
  document.getElementById('payments-search')?.addEventListener('input', (e) => {
    state.filters.paymentSearch = e.target.value;
    debouncedRenderPayments();
  });

  // Attendance controls
  const attDateInput = document.getElementById('attendance-date-filter');
  if (attDateInput) attDateInput.value = state.filters.attendanceDate;
  const debouncedRenderAttendance = debounce(renderAttendance, 150);
  document.getElementById('attendance-checkin-search')?.addEventListener('input', (e) => {
    state.filters.attendanceCheckInSearch = e.target.value;
    debouncedRenderAttendance();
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

  // QR Code tab (Member App QR & Owner App QR switcher)
  document.getElementById('btn-qr-mode-member')?.addEventListener('click', () => {
    state.qrMode = 'member';
    const inp = document.getElementById('qr-member-app-url');
    if (inp) inp.value = getSavedMemberAppUrl();
    renderQrPreviewState();
  });
  document.getElementById('btn-qr-mode-owner')?.addEventListener('click', () => {
    state.qrMode = 'owner';
    const inp = document.getElementById('qr-member-app-url');
    if (inp) inp.value = `${APP_CONFIG.GITHUB_PAGES_BASE}owner-app/`;
    renderQrPreviewState();
  });
  document.getElementById('btn-generate-qr')?.addEventListener('click', renderQrPreviewState);
  document.getElementById('btn-download-qr')?.addEventListener('click', handleDownloadQrPng);
  document.getElementById('btn-print-poster')?.addEventListener('click', handlePrintPoster);
  document.getElementById('btn-copy-qr-link')?.addEventListener('click', async () => {
    if (!state.qrTargetUrl) return;
    try {
      await navigator.clipboard.writeText(state.qrTargetUrl);
      showToast('App link copied to clipboard!', 'success');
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

  // Global event delegation
  document.addEventListener('click', async (e) => {
    const target = e.target.closest('[data-action]');
    if (!target || target.disabled) return;

    const action = target.getAttribute('data-action');
    const memberId = target.getAttribute('data-member-id');
    const logId = target.getAttribute('data-log-id');

    switch (action) {
      case 'open-owner-approve':
      case 'approve-member':
        openApprovePendingModal(memberId);
        break;
      case 'open-owner-reject':
        openRejectPendingModal(memberId);
        break;
      case 'wa-welcome': {
        const m = findPendingById(memberId) || findMemberById(memberId);
        if (m) await openWhatsAppLink(m.phone, buildWhatsAppTemplate('welcome', m, state.settings));
        break;
      }
      case 'wa-remind': {
        const m = findMemberById(memberId);
        if (m) await openWhatsAppLink(m.phone, buildWhatsAppTemplate('feeReminder', m, state.settings));
        break;
      }
      case 'open-owner-renew':
        openRenewMemberModal(memberId);
        break;
      case 'open-owner-delete-member':
        openDeleteMemberModal(memberId);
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

  // Instant stale-while-revalidate render from localStorage cache
  const hydrated = hydrateDashboardCache();
  if (hydrated) {
    state.dbStatus = 'connected';
    state.dbStatusMessage = 'Cached · Updating...';
  }
  renderAllViews();

  // Background check for updates from GitHub Pages version.json
  checkForDesktopUpdates();

  const savedApi = getSavedApiUrl();
  if (!savedApi) {
    openDbSetupModal();
  } else {
    await syncAllData({ silent: true });
  }
});
