import { APP_CONFIG, getSavedApiUrl, getSavedMemberAppUrl, saveMemberAppUrl } from './config.js';
import { state } from './state.js';
import {
  daysUntil,
  escapeHtml,
  formatCurrency,
  formatDisplayDate,
  formatWhatsAppPhone,
  getEffectiveStatus,
  getPlanFee,
  getStatusBadgeHtml,
  getTodayISO,
  isExpiringWithinDays,
  normalizePlanName,
  showToast,
} from './utils.js';

export function renderHeaderAndBadges() {
  const pill = document.getElementById('db-status-pill');
  const dot = document.getElementById('db-status-dot');
  const label = document.getElementById('db-status-text');

  if (pill && dot && label) {
    const configs = {
      connected: {
        pill: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300',
        dot: 'bg-emerald-400',
        text: 'Connected to Google Sheets',
      },
      syncing: {
        pill: 'bg-sky-500/15 border-sky-500/40 text-sky-300',
        dot: 'bg-sky-400 animate-pulse',
        text: 'Syncing...',
      },
      error: {
        pill: 'bg-rose-500/15 border-rose-500/40 text-rose-300',
        dot: 'bg-rose-400',
        text: state.dbStatusMessage || 'Connection Error',
      },
      disconnected: {
        pill: 'bg-amber-500/15 border-amber-500/40 text-amber-300',
        dot: 'bg-amber-400',
        text: 'Not Configured',
      },
    };
    const c = configs[state.dbStatus] || configs.disconnected;
    pill.className = `inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-medium border ${c.pill}`;
    dot.className = `w-2 h-2 rounded-full ${c.dot}`;
    label.textContent = c.text;
  }

  // Update Pending sidebar badge
  const pendingCount = state.members.filter((m) => String(m.status || '').trim().toLowerCase() === 'pending').length;
  const badge = document.getElementById('pending-nav-badge');
  if (badge) {
    badge.textContent = String(pendingCount);
    badge.classList.toggle('hidden', pendingCount === 0);
  }

  // Update sync spinner button
  const refreshIcon = document.getElementById('refresh-spinner');
  const refreshBtn = document.getElementById('btn-refresh-data');
  if (refreshIcon && refreshBtn) {
    refreshIcon.classList.toggle('animate-spin', state.isLoading);
    refreshBtn.disabled = state.isLoading;
  }
}

export function renderAllViews() {
  renderHeaderAndBadges();
  renderDashboard();
  renderPendingMembers();
  renderMembers();
  renderPayments();
  renderAttendance();
  renderOwnerControls();
  renderQrPreviewState();
}

export function renderDashboard() {
  const today = getTodayISO();
  const currentMonth = today.slice(0, 7);

  const totalMembers = state.members.length;
  const activeMembers = state.members.filter((m) => getEffectiveStatus(m) === 'Active').length;
  const pendingMembers = state.members.filter((m) => String(m.status || '').trim().toLowerCase() === 'pending');
  const expiringMembers = state.members
    .filter((m) => isExpiringWithinDays(m, 7))
    .sort((a, b) => (daysUntil(a.expiryDate) ?? 99) - (daysUntil(b.expiryDate) ?? 99));

  const monthlyRevenue = state.payments
    .filter((p) => String(p.paymentDate || '').startsWith(currentMonth))
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

  const todaysCheckins = state.attendance.filter((a) => a.date === today).length;

  setText('kpi-total-members', totalMembers);
  setText('kpi-active-members', activeMembers);
  setText('kpi-pending-members', pendingMembers.length);
  setText('kpi-expiring-members', expiringMembers.length);
  setText('kpi-monthly-revenue', formatCurrency(monthlyRevenue));
  setText('kpi-todays-checkins', todaysCheckins);

  // Live Gym Timings & Fees card
  setText('dash-morning-timing', state.settings.MorningTiming || APP_CONFIG.DEFAULT_SETTINGS.MorningTiming);
  setText('dash-evening-timing', state.settings.EveningTiming || APP_CONFIG.DEFAULT_SETTINGS.EveningTiming);
  setText('dash-one-month-fee', formatCurrency(state.settings.OneMonthFee));
  setText('dash-three-month-fee', formatCurrency(state.settings.ThreeMonthFee));

  // Dashboard Pending Quick Approvals
  const pendingContainer = document.getElementById('dash-pending-list');
  if (pendingContainer) {
    if (pendingMembers.length === 0) {
      pendingContainer.innerHTML = `
        <div class="text-center py-8 text-slate-400 text-sm">
          No pending mobile sign-ups right now.
        </div>`;
    } else {
      pendingContainer.innerHTML = pendingMembers
        .slice(0, 6)
        .map((m) => {
          const validPhone = Boolean(formatWhatsAppPhone(m.phone));
          const planFee = getPlanFee(m.plan, state.settings);
          return `
            <div class="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 hover:border-slate-700 transition">
              <div class="min-w-0">
                <div class="flex items-center gap-2">
                  <span class="font-semibold text-slate-100 truncate">${escapeHtml(m.name)}</span>
                  <span class="text-xs px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30">${escapeHtml(normalizePlanName(m.plan))} · ${formatCurrency(planFee)}</span>
                </div>
                <p class="text-xs text-slate-400 mt-1">${escapeHtml(m.phone || 'No phone')} · Joined ${formatDisplayDate(m.joinDate)}</p>
              </div>
              <div class="flex items-center gap-2">
                <button type="button" data-action="approve-member" data-member-id="${escapeHtml(m.memberId)}"
                  class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition">
                  Approve & Activate
                </button>
                <button type="button" data-action="wa-welcome" data-member-id="${escapeHtml(m.memberId)}"
                  ${validPhone ? '' : 'disabled title="Invalid phone number"'}
                  class="px-3 py-1.5 rounded-lg text-xs font-medium bg-green-600/20 hover:bg-green-600/30 text-green-300 border border-green-500/30 disabled:opacity-40 disabled:cursor-not-allowed transition">
                  WhatsApp
                </button>
              </div>
            </div>`;
        })
        .join('');
    }
  }

  // Dashboard Expiring Soon (Within 7 Days)
  const expiringContainer = document.getElementById('dash-expiring-list');
  if (expiringContainer) {
    if (expiringMembers.length === 0) {
      expiringContainer.innerHTML = `
        <div class="text-center py-8 text-slate-400 text-sm">
          No memberships expiring within the next 7 days.
        </div>`;
    } else {
      expiringContainer.innerHTML = expiringMembers
        .map((m) => {
          const left = daysUntil(m.expiryDate);
          const leftText = left === 0 ? 'Expires Today' : left === 1 ? '1 day left' : `${left} days left`;
          const validPhone = Boolean(formatWhatsAppPhone(m.phone));
          return `
            <div class="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-900/80 border border-slate-800 hover:border-slate-700 transition">
              <div class="min-w-0">
                <div class="flex items-center gap-2">
                  <span class="font-semibold text-slate-100 truncate">${escapeHtml(m.name)}</span>
                  <span class="text-xs px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-300 border border-rose-500/30">${escapeHtml(leftText)}</span>
                </div>
                <p class="text-xs text-slate-400 mt-1">${escapeHtml(normalizePlanName(m.plan))} · Expires ${formatDisplayDate(m.expiryDate)} · ${escapeHtml(m.phone || 'No phone')}</p>
              </div>
              <button type="button" data-action="wa-remind" data-member-id="${escapeHtml(m.memberId)}"
                ${validPhone ? '' : 'disabled title="Invalid phone number"'}
                class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-green-600 hover:bg-green-500 text-white disabled:opacity-40 disabled:cursor-not-allowed transition flex items-center gap-1.5">
                <span>WhatsApp Remind</span>
              </button>
            </div>`;
        })
        .join('');
    }
  }
}

export function renderPendingMembers() {
  const tbody = document.getElementById('pending-table-body');
  const countEl = document.getElementById('pending-total-label');
  if (!tbody) return;

  const pending = state.members.filter((m) => String(m.status || '').trim().toLowerCase() === 'pending');
  if (countEl) {
    countEl.textContent = `${pending.length} pending ${pending.length === 1 ? 'request' : 'requests'}`;
  }

  if (pending.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="px-4 py-12 text-center text-slate-400">
          All caught up! No pending member registrations awaiting approval.
        </td>
      </tr>`;
    return;
  }

  tbody.innerHTML = pending
    .map((m) => {
      const validPhone = Boolean(formatWhatsAppPhone(m.phone));
      const plan = normalizePlanName(m.plan);
      const fee = getPlanFee(plan, state.settings);
      return `
        <tr class="border-t border-slate-800/80 hover:bg-slate-800/35 transition">
          <td class="px-4 py-3.5">
            <div class="font-semibold text-slate-100">${escapeHtml(m.name)}</div>
            <div class="text-xs text-slate-400">${escapeHtml(m.memberId)}${m.email ? ' · ' + escapeHtml(m.email) : ''}</div>
          </td>
          <td class="px-4 py-3.5 text-sm text-slate-200">${escapeHtml(m.phone || '—')}</td>
          <td class="px-4 py-3.5">
            <span class="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-800 text-slate-200 border border-slate-700">
              ${escapeHtml(plan)} (${formatCurrency(fee)})
            </span>
          </td>
          <td class="px-4 py-3.5 text-sm text-slate-300">${formatDisplayDate(m.joinDate)}</td>
          <td class="px-4 py-3.5">${getStatusBadgeHtml('Pending')}</td>
          <td class="px-4 py-3.5">
            <div class="flex flex-wrap items-center justify-end gap-2">
              <button type="button" data-action="approve-member" data-member-id="${escapeHtml(m.memberId)}"
                class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition">
                Approve & Activate
              </button>
              <button type="button" data-action="wa-welcome" data-member-id="${escapeHtml(m.memberId)}"
                ${validPhone ? '' : 'disabled title="Invalid phone number"'}
                class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-green-600 hover:bg-green-500 text-white disabled:opacity-40 disabled:cursor-not-allowed transition">
                WhatsApp Welcome
              </button>
            </div>
          </td>
        </tr>`;
    })
    .join('');
}

export function renderMembers() {
  const tbody = document.getElementById('members-table-body');
  const countLabel = document.getElementById('members-count-label');
  if (!tbody) return;

  const query = state.filters.memberSearch.trim().toLowerCase();
  const statusFilter = state.filters.memberStatus;
  const planFilter = state.filters.memberPlan;

  const filtered = state.members.filter((m) => {
    const effStatus = getEffectiveStatus(m);
    const plan = normalizePlanName(m.plan);

    if (statusFilter !== 'All' && effStatus !== statusFilter) return false;
    if (planFilter !== 'All' && plan !== planFilter) return false;

    if (query) {
      const hay = `${m.name} ${m.phone} ${m.memberId} ${m.email}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  if (countLabel) {
    countLabel.textContent = `Showing ${filtered.length} of ${state.members.length} members`;
  }

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="px-4 py-12 text-center text-slate-400">
          No members match your current search or filters.
        </td>
      </tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((m) => {
      const effStatus = getEffectiveStatus(m);
      const plan = normalizePlanName(m.plan);
      const validPhone = Boolean(formatWhatsAppPhone(m.phone));
      const isInactive = effStatus === 'Inactive';
      const remaining = daysUntil(m.expiryDate);
      let expiryHint = '';
      if (effStatus === 'Active' && remaining !== null && remaining <= 7 && remaining >= 0) {
        expiryHint = `<div class="text-[11px] text-amber-400 mt-0.5">${remaining === 0 ? 'Expires today' : `${remaining}d left`}</div>`;
      }

      return `
        <tr class="border-t border-slate-800/80 hover:bg-slate-800/35 transition">
          <td class="px-4 py-3.5">
            <div class="font-semibold text-slate-100">${escapeHtml(m.name)}</div>
            <div class="text-xs text-slate-400">${escapeHtml(m.memberId)}${m.email ? ' · ' + escapeHtml(m.email) : ''}</div>
          </td>
          <td class="px-4 py-3.5 text-sm text-slate-200 whitespace-nowrap">${escapeHtml(m.phone || '—')}</td>
          <td class="px-4 py-3.5 whitespace-nowrap">
            <span class="text-xs font-medium px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200 border border-slate-700">${escapeHtml(plan)}</span>
          </td>
          <td class="px-4 py-3.5 text-xs text-slate-300 whitespace-nowrap">
            <div>Join: ${formatDisplayDate(m.joinDate)}</div>
            <div class="text-slate-200 font-medium mt-0.5">Exp: ${formatDisplayDate(m.expiryDate)}</div>
            ${expiryHint}
          </td>
          <td class="px-4 py-3.5 whitespace-nowrap">${getStatusBadgeHtml(effStatus)}</td>
          <td class="px-4 py-3.5">
            <div class="flex flex-wrap items-center justify-end gap-1.5">
              <button type="button" data-action="quick-renew" data-plan="1 Month" data-member-id="${escapeHtml(m.memberId)}"
                title="Renew for 1 Month (+30 days)"
                class="px-2.5 py-1 rounded-lg text-xs font-medium bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 transition">
                +1M
              </button>
              <button type="button" data-action="quick-renew" data-plan="3 Months" data-member-id="${escapeHtml(m.memberId)}"
                title="Renew for 3 Months (+90 days)"
                class="px-2.5 py-1 rounded-lg text-xs font-medium bg-teal-500/15 hover:bg-teal-500/25 text-teal-300 border border-teal-500/30 transition">
                +3M
              </button>
              <button type="button" data-action="toggle-status" data-member-id="${escapeHtml(m.memberId)}"
                class="px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 transition">
                ${isInactive ? 'Activate' : 'Set Inactive'}
              </button>
              <button type="button" data-action="open-wa-modal" data-member-id="${escapeHtml(m.memberId)}"
                ${validPhone ? '' : 'disabled title="Invalid phone number"'}
                class="px-2.5 py-1 rounded-lg text-xs font-medium bg-green-600/20 hover:bg-green-600/35 text-green-300 border border-green-500/30 disabled:opacity-40 disabled:cursor-not-allowed transition">
                WhatsApp
              </button>
              <button type="button" data-action="open-owner-edit-member" data-member-id="${escapeHtml(m.memberId)}"
                class="px-2.5 py-1 rounded-lg text-xs font-medium bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 transition">
                Owner Edit
              </button>
            </div>
          </td>
        </tr>`;
    })
    .join('');
}

export function renderPayments() {
  // Populate payment member dropdown while keeping selected value
  const select = document.getElementById('pay-member-select');
  if (select) {
    const prevValue = select.value;
    const sorted = [...state.members].sort((a, b) => a.name.localeCompare(b.name));
    select.innerHTML =
      `<option value="">Select Member...</option>` +
      sorted
        .map(
          (m) =>
            `<option value="${escapeHtml(m.memberId)}">${escapeHtml(m.name)} (${escapeHtml(m.memberId)} · ${escapeHtml(
              normalizePlanName(m.plan)
            )})</option>`
        )
        .join('');
    if (prevValue && sorted.some((m) => m.memberId === prevValue)) {
      select.value = prevValue;
    }
  }

  // Update quick fee buttons
  setText('pay-preset-1m-label', `1 Month (${formatCurrency(state.settings.OneMonthFee)})`);
  setText('pay-preset-3m-label', `3 Months (${formatCurrency(state.settings.ThreeMonthFee)})`);

  // Render payment history table
  const tbody = document.getElementById('payments-table-body');
  if (!tbody) return;

  const query = state.filters.paymentSearch.trim().toLowerCase();
  const sortedPayments = [...state.payments].sort((a, b) => String(b.paymentDate).localeCompare(String(a.paymentDate)));
  const filtered = sortedPayments.filter((p) => {
    if (!query) return true;
    const hay = `${p.paymentId} ${p.memberId} ${p.memberName} ${p.method} ${p.notes} ${p.paymentDate}`.toLowerCase();
    return hay.includes(query);
  });

  const totalRevenueAll = state.payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  const filteredRevenue = filtered.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
  setText('payments-total-revenue', formatCurrency(totalRevenueAll));
  setText(
    'payments-filtered-summary',
    query ? `Filtered: ${formatCurrency(filteredRevenue)} (${filtered.length} records)` : `${filtered.length} total records`
  );

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="px-4 py-10 text-center text-slate-400">
          No payments found.
        </td>
      </tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map(
      (p) => `
      <tr class="border-t border-slate-800/80 hover:bg-slate-800/35 transition">
        <td class="px-4 py-3 text-xs font-mono text-slate-400">${escapeHtml(p.paymentId)}</td>
        <td class="px-4 py-3">
          <div class="font-medium text-slate-100">${escapeHtml(p.memberName || '—')}</div>
          <div class="text-xs text-slate-400">${escapeHtml(p.memberId)}</div>
        </td>
        <td class="px-4 py-3 text-sm font-semibold text-emerald-400">${formatCurrency(p.amount)}</td>
        <td class="px-4 py-3 text-xs">
          <span class="px-2.5 py-1 rounded-md bg-slate-800 border border-slate-700 text-slate-200">${escapeHtml(p.method)}</span>
        </td>
        <td class="px-4 py-3 text-sm text-slate-300 whitespace-nowrap">${formatDisplayDate(p.paymentDate)}</td>
        <td class="px-4 py-3 text-xs text-slate-400 max-w-xs truncate" title="${escapeHtml(p.notes)}">${escapeHtml(p.notes || '—')}</td>
      </tr>`
    )
    .join('');
}

export function renderAttendance() {
  const today = getTodayISO();
  const checkedInTodaySet = new Set(
    state.attendance
      .filter((a) => a.date === today)
      .map((a) => String(a.memberId || '').trim().toUpperCase())
  );

  // Fast Check-in list (Active members)
  const quickList = document.getElementById('attendance-quick-list');
  if (quickList) {
    const query = state.filters.attendanceCheckInSearch.trim().toLowerCase();
    const activeMembers = state.members
      .filter((m) => getEffectiveStatus(m) === 'Active')
      .filter((m) => {
        if (!query) return true;
        return `${m.name} ${m.phone} ${m.memberId}`.toLowerCase().includes(query);
      })
      .slice(0, 12);

    if (activeMembers.length === 0) {
      quickList.innerHTML = `
        <div class="col-span-full text-center py-6 text-sm text-slate-400">
          ${query ? 'No active members match your search.' : 'No active members available for check-in.'}
        </div>`;
    } else {
      quickList.innerHTML = activeMembers
        .map((m) => {
          const alreadyCheckedIn = checkedInTodaySet.has(String(m.memberId).trim().toUpperCase());
          return `
            <div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-900/90 border border-slate-800">
              <div class="min-w-0">
                <div class="font-medium text-sm text-slate-100 truncate">${escapeHtml(m.name)}</div>
                <div class="text-xs text-slate-400">${escapeHtml(m.memberId)} · ${escapeHtml(m.phone || 'No phone')}</div>
              </div>
              ${
                alreadyCheckedIn
                  ? `<span class="shrink-0 px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">Checked In ✓</span>`
                  : `<button type="button" data-action="mark-checkin" data-member-id="${escapeHtml(m.memberId)}"
                      class="shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition">
                      Check In
                    </button>`
              }
            </div>`;
        })
        .join('');
    }
  }

  // Daily Attendance Log table
  const tbody = document.getElementById('attendance-table-body');
  if (!tbody) return;

  const dateFilter = state.filters.attendanceDate;
  const rows = [...state.attendance]
    .filter((a) => (!dateFilter ? true : a.date === dateFilter))
    .sort((a, b) => {
      const dateCmp = String(b.date).localeCompare(String(a.date));
      if (dateCmp !== 0) return dateCmp;
      return String(b.logId).localeCompare(String(a.logId));
    });

  setText(
    'attendance-log-count',
    `${rows.length} ${rows.length === 1 ? 'check-in' : 'check-ins'}${dateFilter ? ` on ${formatDisplayDate(dateFilter)}` : ' (All Dates)'}`
  );

  if (rows.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="5" class="px-4 py-10 text-center text-slate-400">
          No attendance entries recorded${dateFilter ? ` for ${formatDisplayDate(dateFilter)}` : ''}.
        </td>
      </tr>`;
    return;
  }

  tbody.innerHTML = rows
    .map(
      (a) => `
      <tr class="border-t border-slate-800/80 hover:bg-slate-800/35 transition">
        <td class="px-4 py-3 text-xs font-mono text-slate-400">${escapeHtml(a.logId)}</td>
        <td class="px-4 py-3">
          <div class="font-medium text-slate-100">${escapeHtml(a.memberName || '—')}</div>
          <div class="text-xs text-slate-400">${escapeHtml(a.memberId)}</div>
        </td>
        <td class="px-4 py-3 text-sm text-slate-200 whitespace-nowrap">${formatDisplayDate(a.date)}</td>
        <td class="px-4 py-3 text-sm text-emerald-300 font-medium whitespace-nowrap">${escapeHtml(a.checkInTime || '—')}</td>
        <td class="px-4 py-3 text-right">
          <button type="button" data-action="open-owner-edit-attendance" data-log-id="${escapeHtml(a.logId)}"
            class="px-3 py-1 rounded-lg text-xs font-medium bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 transition">
            Owner Edit Date/Time
          </button>
        </td>
      </tr>`
    )
    .join('');
}

export function renderOwnerControls() {
  setText('owner-current-1m', formatCurrency(state.settings.OneMonthFee));
  setText('owner-current-3m', formatCurrency(state.settings.ThreeMonthFee));
  setText('owner-current-morning', state.settings.MorningTiming || APP_CONFIG.DEFAULT_SETTINGS.MorningTiming);
  setText('owner-current-evening', state.settings.EveningTiming || APP_CONFIG.DEFAULT_SETTINGS.EveningTiming);

  // Sync form inputs only when locked (so typing isn't overwritten)
  const fieldsContainer = document.getElementById('owner-settings-fields');
  if (fieldsContainer && fieldsContainer.dataset.unlocked !== 'true') {
    setVal('owner-input-1m', state.settings.OneMonthFee);
    setVal('owner-input-3m', state.settings.ThreeMonthFee);
    setVal('owner-input-morning', state.settings.MorningTiming);
    setVal('owner-input-evening', state.settings.EveningTiming);
  }
}

export function buildMemberQrUrl(baseMemberAppUrl, apiUrl) {
  const base = String(baseMemberAppUrl || '').trim();
  if (!base) return '';
  try {
    const urlObj = new URL(base);
    if (apiUrl) {
      urlObj.searchParams.set('api', apiUrl);
    }
    return urlObj.toString();
  } catch {
    if (!apiUrl) return base;
    const sep = base.includes('?') ? '&' : '?';
    return `${base}${sep}api=${encodeURIComponent(apiUrl)}`;
  }
}

export async function renderQrPreviewState() {
  const input = document.getElementById('qr-member-app-url');
  const img = document.getElementById('qr-code-image');
  const placeholder = document.getElementById('qr-code-placeholder');
  const fullLinkEl = document.getElementById('qr-generated-url');
  const warningEl = document.getElementById('qr-api-warning');
  const btnDownload = document.getElementById('btn-download-qr');
  const btnPrint = document.getElementById('btn-print-poster');

  if (!input || !img || !placeholder) return;

  if (!input.value && getSavedMemberAppUrl()) {
    input.value = getSavedMemberAppUrl();
  }

  const baseUrl = input.value.trim();
  const apiUrl = getSavedApiUrl();

  if (warningEl) {
    warningEl.classList.toggle('hidden', Boolean(apiUrl));
  }

  if (!baseUrl) {
    state.qrDataUrl = '';
    state.qrTargetUrl = '';
    img.classList.add('hidden');
    placeholder.classList.remove('hidden');
    if (fullLinkEl) fullLinkEl.textContent = 'Enter your hosted GitHub Pages Member App URL above to generate QR.';
    if (btnDownload) btnDownload.disabled = true;
    if (btnPrint) btnPrint.disabled = true;
    return;
  }

  saveMemberAppUrl(baseUrl);
  const fullUrl = buildMemberQrUrl(baseUrl, apiUrl);
  state.qrTargetUrl = fullUrl;
  if (fullLinkEl) fullLinkEl.textContent = fullUrl;

  try {
    let dataUrl = '';
    if (window.uniqueGymAPI && typeof window.uniqueGymAPI.generateQR === 'function') {
      const res = await window.uniqueGymAPI.generateQR(fullUrl, { width: 520, margin: 2 });
      if (!res?.ok) throw new Error(res?.error || 'QR generation failed.');
      dataUrl = res.dataUrl;
    } else {
      throw new Error('QR generator bridge unavailable.');
    }

    state.qrDataUrl = dataUrl;
    img.src = dataUrl;
    img.classList.remove('hidden');
    placeholder.classList.add('hidden');
    if (btnDownload) btnDownload.disabled = false;
    if (btnPrint) btnPrint.disabled = false;
  } catch (err) {
    state.qrDataUrl = '';
    img.classList.add('hidden');
    placeholder.classList.remove('hidden');
    if (btnDownload) btnDownload.disabled = true;
    if (btnPrint) btnPrint.disabled = true;
    showToast(err.message || 'Could not generate QR code.', 'error');
  }
}

export function buildPrintablePosterHtml() {
  const morning = escapeHtml(state.settings.MorningTiming || APP_CONFIG.DEFAULT_SETTINGS.MorningTiming);
  const evening = escapeHtml(state.settings.EveningTiming || APP_CONFIG.DEFAULT_SETTINGS.EveningTiming);
  const fee1 = escapeHtml(formatCurrency(state.settings.OneMonthFee));
  const fee3 = escapeHtml(formatCurrency(state.settings.ThreeMonthFee));
  const qrSrc = state.qrDataUrl;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Unique Gym - Member App QR Poster</title>
  <style>
    @page { size: A4 portrait; margin: 16mm; }
    * { box-sizing: border-box; font-family: 'Segoe UI', Arial, sans-serif; }
    body {
      margin: 0;
      padding: 24px;
      background: #0f172a;
      color: #f8fafc;
      display: flex;
      justify-content: center;
      align-items: center;
      min-height: 100vh;
    }
    .poster {
      width: 100%;
      max-width: 640px;
      background: linear-gradient(160deg, #0f172a 0%, #1e293b 100%);
      border: 4px solid #10b981;
      border-radius: 28px;
      padding: 40px 36px;
      text-align: center;
    }
    .badge {
      display: inline-block;
      padding: 6px 18px;
      border-radius: 999px;
      background: rgba(16, 185, 129, 0.16);
      border: 1px solid rgba(16, 185, 129, 0.5);
      color: #6ee7b7;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: 1.5px;
      text-transform: uppercase;
    }
    h1 {
      margin: 18px 0 6px;
      font-size: 44px;
      letter-spacing: 1px;
      color: #ffffff;
    }
    .subtitle {
      margin: 0 0 26px;
      font-size: 18px;
      color: #cbd5e1;
      font-weight: 500;
    }
    .qr-box {
      display: inline-block;
      background: #ffffff;
      padding: 22px;
      border-radius: 22px;
      box-shadow: 0 18px 40px rgba(0, 0, 0, 0.4);
    }
    .qr-box img {
      display: block;
      width: 320px;
      height: 320px;
    }
    .cta {
      margin: 24px 0 8px;
      font-size: 22px;
      font-weight: 700;
      color: #34d399;
    }
    .steps {
      margin: 0 0 26px;
      font-size: 14px;
      color: #cbd5e1;
    }
    .grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 14px;
      text-align: left;
      margin-top: 12px;
    }
    .card {
      background: rgba(15, 23, 42, 0.7);
      border: 1px solid #334155;
      border-radius: 14px;
      padding: 14px 16px;
    }
    .card-title {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 1px;
      color: #94a3b8;
      margin-bottom: 6px;
      font-weight: 700;
    }
    .card-line {
      font-size: 15px;
      font-weight: 600;
      color: #f8fafc;
      margin: 3px 0;
    }
    .footer {
      margin-top: 24px;
      font-size: 13px;
      color: #94a3b8;
    }
  </style>
</head>
<body>
  <div class="poster">
    <div class="badge">Official Member Portal</div>
    <h1>UNIQUE GYM</h1>
    <p class="subtitle">Owner: Gagan</p>
    <div class="qr-box">
      <img src="${qrSrc}" alt="Unique Gym QR Code" />
    </div>
    <div class="cta">Scan to Download Unique Gym App &amp; Register</div>
    <p class="steps">Sign up in 30 seconds · Check membership status &amp; live gym timings</p>
    <div class="grid">
      <div class="card">
        <div class="card-title">Membership Plans</div>
        <div class="card-line">1 Month: ${fee1}</div>
        <div class="card-line">3 Months: ${fee3}</div>
      </div>
      <div class="card">
        <div class="card-title">Gym Timings</div>
        <div class="card-line">Morning: ${morning}</div>
        <div class="card-line">Evening: ${evening}</div>
      </div>
    </div>
    <div class="footer">Visit Unique Gym reception after signing up to activate your membership.</div>
  </div>
</body>
</html>`;
}

function setText(id, val) {
  const el = document.getElementById(id);
  if (el) el.textContent = String(val ?? '');
}

function setVal(id, val) {
  const el = document.getElementById(id);
  if (el) el.value = String(val ?? '');
}
