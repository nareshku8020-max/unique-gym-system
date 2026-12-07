import { APP_CONFIG, getSavedApiUrl, getSavedMemberAppUrl, saveMemberAppUrl } from './config.js';
import { state } from './state.js';
import {
  computeGymOpenStatus,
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

export function getDueReminderMembers() {
  return state.members
    .filter((m) => {
      const eff = getEffectiveStatus(m);
      if (eff === 'Expired') return true;
      return isExpiringWithinDays(m, 5);
    })
    .sort((a, b) => (daysUntil(a.expiryDate) ?? 999) - (daysUntil(b.expiryDate) ?? 999));
}

export function syncBulkSelectionDefaults() {
  const due = getDueReminderMembers();
  const validSet = new Set(due.map((m) => String(m.uniqueId || m.memberId).toUpperCase()));
  if (state.bulkSelectedIds.size === 0) {
    validSet.forEach((id) => state.bulkSelectedIds.add(id));
  } else {
    state.bulkSelectedIds.forEach((id) => {
      if (!validSet.has(id)) state.bulkSelectedIds.delete(id);
    });
  }
}

export function renderHeaderAndBadges() {
  const pill = document.getElementById('db-status-pill');
  const dot = document.getElementById('db-status-dot');
  const label = document.getElementById('db-status-text');

  if (pill && dot && label) {
    const configs = {
      connected: {
        pill: 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300',
        dot: 'bg-emerald-400',
        text: 'Connected',
      },
      syncing: {
        pill: 'bg-sky-500/15 border-sky-500/40 text-sky-300',
        dot: 'bg-sky-400 animate-pulse',
        text: 'Syncing...',
      },
      error: {
        pill: 'bg-rose-500/15 border-rose-500/40 text-rose-300',
        dot: 'bg-rose-400',
        text: state.dbStatusMessage || 'Error',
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

  // Live Open / Closed IST Badge in Header
  const openStatus = computeGymOpenStatus(state.settings);
  const openPill = document.getElementById('header-open-pill');
  if (openPill) {
    openPill.className = openStatus.isOpen
      ? 'hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
      : 'hidden md:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold border bg-rose-500/15 border-rose-500/35 text-rose-300';
    openPill.innerHTML = `<span class="w-1.5 h-1.5 rounded-full ${openStatus.isOpen ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'}"></span><span>${escapeHtml(openStatus.label)}</span>`;
    openPill.title = openStatus.detail;
  }

  // Pending & Due Reminder sidebar badges
  const pendingCount = (state.pendingRequests || []).length;
  const badge = document.getElementById('pending-nav-badge');
  if (badge) {
    badge.textContent = String(pendingCount);
    badge.classList.toggle('hidden', pendingCount === 0);
  }

  const dueCount = getDueReminderMembers().length;
  const remBadge = document.getElementById('reminders-nav-badge');
  if (remBadge) {
    remBadge.textContent = String(dueCount);
    remBadge.classList.toggle('hidden', dueCount === 0);
  }

  const refreshIcon = document.getElementById('refresh-spinner');
  const refreshBtn = document.getElementById('btn-refresh-data');
  if (refreshIcon && refreshBtn) {
    refreshIcon.classList.toggle('animate-spin', state.isLoading);
    refreshBtn.disabled = state.isLoading;
  }
}

export function renderAllViews() {
  syncBulkSelectionDefaults();
  renderHeaderAndBadges();
  renderDashboard();
  renderPendingMembers();
  renderMembers();
  renderBulkReminders();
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
  const expiredMembers = state.members.filter((m) => getEffectiveStatus(m) === 'Expired').length;
  const pendingMembers = state.pendingRequests || [];
  const expiringMembers = state.members
    .filter((m) => isExpiringWithinDays(m, 5))
    .sort((a, b) => (daysUntil(a.expiryDate) ?? 99) - (daysUntil(b.expiryDate) ?? 99));

  const monthlyRevenue = state.payments
    .filter((p) => String(p.paymentDate || '').startsWith(currentMonth))
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0);

  const todaysCheckins = state.attendance.filter((a) => a.date === today).length;

  setText('kpi-total-members', totalMembers);
  setText('kpi-active-members', activeMembers);
  setText('kpi-pending-members', pendingMembers.length);
  setText('kpi-expiring-members', `${expiringMembers.length} / ${expiredMembers}`);
  setText('kpi-monthly-revenue', formatCurrency(monthlyRevenue));
  setText('kpi-todays-checkins', todaysCheckins);

  // Live Weekly Schedule & Open Status Card
  const s = state.settings;
  const openStatus = computeGymOpenStatus(s);
  setText('dash-morning-timing', s.MorningTiming);
  setText('dash-morning-days', `${s.MorningDays} · ${s.MorningClosedDay} Morning Closed`);
  setText('dash-evening-timing', s.EveningTiming);
  setText('dash-evening-days', `${s.EveningDays} · ${s.EveningClosedDay} Evening Closed`);
  setText('dash-one-month-fee', formatCurrency(s.OneMonthFee));
  setText('dash-three-month-fee', formatCurrency(s.ThreeMonthFee));
  setText('dash-open-detail', `${openStatus.label} — ${openStatus.detail}`);

  const openBadge = document.getElementById('dash-open-badge');
  if (openBadge) {
    openBadge.textContent = openStatus.label;
    openBadge.className = openStatus.isOpen
      ? 'px-3 py-1 rounded-full text-xs font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
      : 'px-3 py-1 rounded-full text-xs font-bold bg-rose-500/15 text-rose-300 border border-rose-500/40';
  }

  // Dashboard Pending Quick Approvals
  const pendingContainer = document.getElementById('dash-pending-list');
  if (pendingContainer) {
    if (pendingMembers.length === 0) {
      pendingContainer.innerHTML = `<div class="text-center py-8 text-slate-400 text-sm">No pending registrations right now.</div>`;
    } else {
      pendingContainer.innerHTML = pendingMembers
        .slice(0, 6)
        .map((m) => {
          const uid = m.uniqueId || m.memberId;
          const validPhone = Boolean(formatWhatsAppPhone(m.phone));
          const planFee = getPlanFee(m.plan, state.settings);
          const subDate = formatDisplayDate(m.submittedAt || m.joinDate || '');
          return `
            <div class="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#090D16]/75 border border-amber-500/25 hover:border-emerald-500/35 transition">
              <div class="min-w-0">
                <div class="flex items-center gap-2 flex-wrap">
                  <span class="font-semibold text-slate-100 truncate">${escapeHtml(m.name)}</span>
                  <span class="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-800 text-emerald-300">${escapeHtml(uid)}</span>
                  <span class="text-xs px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-300 border border-amber-500/30">${escapeHtml(normalizePlanName(m.plan))} · ${formatCurrency(planFee)}</span>
                </div>
                <p class="text-xs text-slate-400 mt-1">${escapeHtml(m.phone || 'No phone')}${m.email ? ' · ' + escapeHtml(m.email) : ''}</p>
                <p class="text-[11px] text-slate-500 mt-0.5">Submitted: ${escapeHtml(subDate)}</p>
              </div>
              <div class="flex items-center gap-1.5">
                <button type="button" data-action="open-owner-approve" data-member-id="${escapeHtml(uid)}"
                  class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition">
                  Approve
                </button>
                <button type="button" data-action="wa-welcome" data-member-id="${escapeHtml(uid)}"
                  ${validPhone ? '' : 'disabled'}
                  class="px-2.5 py-1.5 rounded-lg text-xs font-medium bg-green-600/20 hover:bg-green-600/30 text-green-300 border border-green-500/30 disabled:opacity-40 transition">
                  WhatsApp
                </button>
                <button type="button" data-action="open-owner-reject" data-member-id="${escapeHtml(uid)}"
                  class="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 transition">
                  Reject
                </button>
              </div>
            </div>`;
        })
        .join('');
    }
  }

  // Dashboard Expiring Soon + Expired
  const expiringContainer = document.getElementById('dash-expiring-list');
  const dueList = getDueReminderMembers();
  if (expiringContainer) {
    if (dueList.length === 0) {
      expiringContainer.innerHTML = `<div class="text-center py-8 text-slate-400 text-sm">No memberships expiring within 5 days or expired.</div>`;
    } else {
      expiringContainer.innerHTML = dueList
        .slice(0, 6)
        .map((m) => {
          const uid = m.uniqueId || m.memberId;
          const left = daysUntil(m.expiryDate);
          const leftText =
            left < 0
              ? `Expired ${Math.abs(left)}d ago`
              : left === 0
              ? 'Expires Today'
              : left === 1
              ? '1 day left'
              : `${left} days left`;
          const validPhone = Boolean(formatWhatsAppPhone(m.phone));
          return `
            <div class="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-[#090D16]/75 border border-white/10 hover:border-rose-500/30 transition">
              <div class="min-w-0">
                <div class="flex items-center gap-2">
                  <span class="font-semibold text-slate-100 truncate">${escapeHtml(m.name)}</span>
                  <span class="text-[11px] font-mono text-slate-400">${escapeHtml(uid)}</span>
                  <span class="text-xs px-2 py-0.5 rounded-md ${left < 0 ? 'bg-rose-500/15 text-rose-300 border-rose-500/30' : 'bg-amber-500/15 text-amber-300 border-amber-500/30'} border">${escapeHtml(leftText)}</span>
                </div>
                <p class="text-xs text-slate-400 mt-1">${escapeHtml(m.plan)} · Exp ${formatDisplayDate(m.expiryDate)} · ${escapeHtml(m.phone || 'No phone')}</p>
              </div>
              <div class="flex items-center gap-1.5">
                <button type="button" data-action="open-owner-renew" data-member-id="${escapeHtml(uid)}"
                  class="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 transition">
                  Renew
                </button>
                <button type="button" data-action="wa-remind" data-member-id="${escapeHtml(uid)}"
                  ${validPhone ? '' : 'disabled'}
                  class="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-green-600 hover:bg-green-500 text-white disabled:opacity-40 transition">
                  WhatsApp
                </button>
              </div>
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

  const pending = state.pendingRequests || [];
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
      const uid = m.uniqueId || m.memberId;
      const validPhone = Boolean(formatWhatsAppPhone(m.phone));
      const plan = normalizePlanName(m.plan);
      const fee = getPlanFee(plan, state.settings);
      const subDate = formatDisplayDate(m.submittedAt || m.joinDate || '');
      return `
        <tr class="border-t border-white/5 hover:bg-white/[0.03] transition">
          <td class="px-4 py-3.5">
            <div class="font-semibold text-slate-100">${escapeHtml(m.name)}</div>
            <div class="text-xs font-mono text-emerald-300 mt-0.5">${escapeHtml(uid)}</div>
          </td>
          <td class="px-4 py-3.5 text-xs">
            <div class="text-sm text-slate-200">${escapeHtml(m.phone || '—')}</div>
            <div class="text-slate-400 mt-0.5">${escapeHtml(m.email || 'No email')}</div>
          </td>
          <td class="px-4 py-3.5">
            <span class="inline-flex items-center px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-800 text-slate-200 border border-white/10">
              ${escapeHtml(plan)} (${formatCurrency(fee)})
            </span>
          </td>
          <td class="px-4 py-3.5 text-sm text-slate-300 whitespace-nowrap">${escapeHtml(subDate)}</td>
          <td class="px-4 py-3.5">${getStatusBadgeHtml('Pending')}</td>
          <td class="px-4 py-3.5">
            <div class="flex flex-wrap items-center justify-end gap-2">
              <button type="button" data-action="open-owner-approve" data-member-id="${escapeHtml(uid)}"
                class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition">
                Approve &amp; Activate
              </button>
              <button type="button" data-action="wa-welcome" data-member-id="${escapeHtml(uid)}"
                ${validPhone ? '' : 'disabled'}
                class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-green-600 hover:bg-green-500 text-white disabled:opacity-40 transition">
                WhatsApp
              </button>
              <button type="button" data-action="open-owner-reject" data-member-id="${escapeHtml(uid)}"
                class="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 transition">
                Reject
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
  const isPendingFilter = statusFilter === 'Pending';
  const sourceList = isPendingFilter ? state.pendingRequests || [] : state.members;

  const filtered = sourceList.filter((m) => {
    const effStatus = isPendingFilter ? 'Pending' : getEffectiveStatus(m);
    const plan = normalizePlanName(m.plan);

    if (!isPendingFilter) {
      if (statusFilter === 'Expiring') {
        if (!isExpiringWithinDays(m, 5)) return false;
      } else if (statusFilter !== 'All' && effStatus !== statusFilter) {
        return false;
      }
    }
    if (planFilter !== 'All' && plan !== planFilter) return false;

    if (query) {
      const hay = `${m.name} ${m.phone} ${m.uniqueId || m.memberId} ${m.email}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  if (countLabel) {
    countLabel.textContent = isPendingFilter
      ? `Showing ${filtered.length} of ${sourceList.length} pending requests`
      : `Showing ${filtered.length} of ${state.members.length} members`;
  }

  if (filtered.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="px-4 py-12 text-center text-slate-400">
          ${isPendingFilter ? 'No pending requests match your search.' : 'No members match your current search or filters.'}
        </td>
      </tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map((m) => {
      const uid = m.uniqueId || m.memberId;
      const effStatus = isPendingFilter ? 'Pending' : getEffectiveStatus(m);
      const plan = normalizePlanName(m.plan);
      const validPhone = Boolean(formatWhatsAppPhone(m.phone));
      const remaining = effStatus === 'Pending' ? null : daysUntil(m.expiryDate);
      let expiryHint = '';
      if (effStatus === 'Active' && remaining !== null && remaining <= 5 && remaining >= 0) {
        expiryHint = `<div class="text-[11px] text-amber-400 font-semibold mt-0.5">${remaining === 0 ? 'Expires today' : `${remaining}d left`}</div>`;
      }

      const datesCell =
        effStatus === 'Pending'
          ? `<div>Submitted: ${formatDisplayDate(m.submittedAt || m.joinDate)}</div><div class="text-amber-300 font-medium mt-0.5">Awaiting Approval</div>`
          : `<div>Join: ${formatDisplayDate(m.joinDate)}</div><div class="text-slate-100 font-medium mt-0.5">Exp: ${formatDisplayDate(m.expiryDate)}</div>${expiryHint}`;

      const actionsCell =
        effStatus === 'Pending'
          ? `<button type="button" data-action="open-owner-approve" data-member-id="${escapeHtml(uid)}"
                class="px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition">
                Approve
              </button>
              <button type="button" data-action="wa-welcome" data-member-id="${escapeHtml(uid)}"
                ${validPhone ? '' : 'disabled'}
                class="px-2.5 py-1 rounded-lg text-xs font-medium bg-green-600/20 hover:bg-green-600/35 text-green-300 border border-green-500/30 disabled:opacity-40 transition">
                WhatsApp
              </button>
              <button type="button" data-action="open-owner-reject" data-member-id="${escapeHtml(uid)}"
                class="px-2.5 py-1 rounded-lg text-xs font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 transition">
                Reject
              </button>`
          : `<button type="button" data-action="open-owner-renew" data-member-id="${escapeHtml(uid)}"
                class="px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/35 transition">
                Renew
              </button>
              <button type="button" data-action="open-wa-modal" data-member-id="${escapeHtml(uid)}"
                ${validPhone ? '' : 'disabled'}
                class="px-2.5 py-1 rounded-lg text-xs font-medium bg-green-600/20 hover:bg-green-600/35 text-green-300 border border-green-500/30 disabled:opacity-40 transition">
                WhatsApp
              </button>
              <button type="button" data-action="open-owner-edit-member" data-member-id="${escapeHtml(uid)}"
                class="px-2.5 py-1 rounded-lg text-xs font-medium bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 transition">
                Edit
              </button>
              <button type="button" data-action="open-owner-delete-member" data-member-id="${escapeHtml(uid)}"
                class="px-2.5 py-1 rounded-lg text-xs font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 transition">
                Delete
              </button>`;

      return `
        <tr class="border-t border-white/5 hover:bg-white/[0.03] transition">
          <td class="px-4 py-3.5">
            <div class="flex items-center gap-2">
              <span class="font-semibold text-slate-100">${escapeHtml(m.name)}</span>
              <span class="px-2 py-0.5 rounded bg-slate-800/90 text-[11px] font-mono text-emerald-300 border border-white/5">${escapeHtml(uid)}</span>
            </div>
            <div class="text-xs text-slate-400 mt-0.5">${escapeHtml(m.email || 'No email')}</div>
          </td>
          <td class="px-4 py-3.5 text-sm text-slate-200 whitespace-nowrap">${escapeHtml(m.phone || '—')}</td>
          <td class="px-4 py-3.5 whitespace-nowrap">
            <span class="text-xs font-medium px-2.5 py-1 rounded-lg bg-slate-800 text-slate-200 border border-white/10">${escapeHtml(plan)}</span>
          </td>
          <td class="px-4 py-3.5 text-xs text-slate-300 whitespace-nowrap">${datesCell}</td>
          <td class="px-4 py-3.5 whitespace-nowrap">${getStatusBadgeHtml(effStatus)}</td>
          <td class="px-4 py-3.5">
            <div class="flex flex-wrap items-center justify-end gap-1.5">${actionsCell}</div>
          </td>
        </tr>`;
    })
    .join('');
}

export function renderBulkReminders() {
  const due = getDueReminderMembers();
  const tbody = document.getElementById('bulk-reminders-tbody');
  const selected = due.filter((m) => state.bulkSelectedIds.has(String(m.uniqueId || m.memberId).toUpperCase()));

  setText('desk-bulk-summary', `${selected.length} of ${due.length} expiring/expired members selected`);
  setText('desk-wa-queue-progress', `${Math.min(state.waQueueIndex, selected.length)}/${selected.length}`);

  const sendBtn = document.getElementById('btn-desk-send-bulk');
  if (sendBtn) sendBtn.disabled = selected.length === 0;

  if (!tbody) return;
  if (due.length === 0) {
    tbody.innerHTML = `
      <tr>
        <td colspan="6" class="px-4 py-12 text-center text-slate-400">
          All memberships are healthy! No expiring (next 5 days) or expired members right now.
        </td>
      </tr>`;
    return;
  }

  tbody.innerHTML = due
    .map((m) => {
      const uid = String(m.uniqueId || m.memberId);
      const checked = state.bulkSelectedIds.has(uid.toUpperCase());
      const left = daysUntil(m.expiryDate);
      const statusPill =
        left < 0
          ? `<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/35">Expired ${Math.abs(left)}d ago</span>`
          : `<span class="px-2 py-0.5 rounded-full text-xs font-semibold bg-amber-500/15 text-amber-300 border border-amber-500/35">${left === 0 ? 'Expires Today' : left + 'd left'}</span>`;
      return `
        <tr class="border-t border-white/5 hover:bg-white/[0.03] transition">
          <td class="px-4 py-3">
            <input type="checkbox" data-desk-bulk-check="${escapeHtml(uid)}" ${checked ? 'checked' : ''}
              class="w-4 h-4 rounded border-slate-600 bg-[#090D16] text-emerald-500 cursor-pointer" />
          </td>
          <td class="px-4 py-3">
            <div class="font-semibold text-white">${escapeHtml(m.name)}</div>
            <div class="text-xs font-mono text-emerald-300">${escapeHtml(uid)}</div>
          </td>
          <td class="px-4 py-3 text-xs text-slate-300">
            <div>${escapeHtml(m.phone || '—')}</div>
            <div class="text-slate-400">${escapeHtml(m.email || 'No email')}</div>
          </td>
          <td class="px-4 py-3 text-xs text-slate-200">${escapeHtml(m.plan)} (${formatCurrency(getPlanFee(m.plan, state.settings))})</td>
          <td class="px-4 py-3 text-xs text-slate-200">${formatDisplayDate(m.expiryDate)}</td>
          <td class="px-4 py-3">${statusPill}</td>
        </tr>`;
    })
    .join('');
}

export function renderPayments() {
  const select = document.getElementById('pay-member-select');
  if (select) {
    const prevValue = select.value;
    const sorted = [...state.members].sort((a, b) => a.name.localeCompare(b.name));
    select.innerHTML =
      `<option value="">Select Member...</option>` +
      sorted
        .map((m) => {
          const uid = m.uniqueId || m.memberId;
          return `<option value="${escapeHtml(uid)}">${escapeHtml(m.name)} (${escapeHtml(uid)} · ${escapeHtml(normalizePlanName(m.plan))})</option>`;
        })
        .join('');
    if (prevValue && sorted.some((m) => (m.uniqueId || m.memberId) === prevValue)) {
      select.value = prevValue;
    }
  }

  setText('pay-preset-1m-label', `1 Month (${formatCurrency(state.settings.OneMonthFee)})`);
  setText('pay-preset-3m-label', `3 Months (${formatCurrency(state.settings.ThreeMonthFee)})`);

  const tbody = document.getElementById('payments-table-body');
  if (!tbody) return;

  const query = state.filters.paymentSearch.trim().toLowerCase();
  const sortedPayments = [...state.payments].sort((a, b) => String(b.paymentDate).localeCompare(String(a.paymentDate)));
  const filtered = sortedPayments.filter((p) => {
    if (!query) return true;
    const hay = `${p.paymentId} ${p.memberId} ${p.memberName} ${p.method} ${p.notes} ${p.paymentDate} ${p.plan}`.toLowerCase();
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
    tbody.innerHTML = `<tr><td colspan="6" class="px-4 py-10 text-center text-slate-400">No payments found.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered
    .map(
      (p) => `
      <tr class="border-t border-white/5 hover:bg-white/[0.03] transition">
        <td class="px-4 py-3 text-xs font-mono text-slate-400">${escapeHtml(p.paymentId)}</td>
        <td class="px-4 py-3">
          <div class="font-medium text-slate-100">${escapeHtml(p.memberName || '—')}</div>
          <div class="text-xs font-mono text-emerald-300">${escapeHtml(p.memberId)}</div>
        </td>
        <td class="px-4 py-3 text-sm font-semibold text-emerald-400">${formatCurrency(p.amount)}</td>
        <td class="px-4 py-3 text-xs">
          <span class="px-2.5 py-1 rounded-md bg-slate-800 border border-white/10 text-slate-200">${escapeHtml(p.method)}</span>
        </td>
        <td class="px-4 py-3 text-sm text-slate-300 whitespace-nowrap">${formatDisplayDate(p.paymentDate)}</td>
        <td class="px-4 py-3 text-xs text-slate-400 max-w-xs truncate" title="${escapeHtml(p.notes)}">${escapeHtml(p.notes || p.plan || '—')}</td>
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

  const quickList = document.getElementById('attendance-quick-list');
  if (quickList) {
    const query = state.filters.attendanceCheckInSearch.trim().toLowerCase();
    const activeMembers = state.members
      .filter((m) => getEffectiveStatus(m) === 'Active')
      .filter((m) => {
        if (!query) return true;
        return `${m.name} ${m.phone} ${m.uniqueId || m.memberId}`.toLowerCase().includes(query);
      })
      .slice(0, 12);

    if (activeMembers.length === 0) {
      quickList.innerHTML = `<div class="col-span-full text-center py-6 text-sm text-slate-400">${query ? 'No active members match your search.' : 'No active members available.'}</div>`;
    } else {
      quickList.innerHTML = activeMembers
        .map((m) => {
          const uid = m.uniqueId || m.memberId;
          const alreadyCheckedIn = checkedInTodaySet.has(String(uid).trim().toUpperCase());
          return `
            <div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-[#090D16]/80 border border-white/10">
              <div class="min-w-0">
                <div class="font-medium text-sm text-slate-100 truncate">${escapeHtml(m.name)}</div>
                <div class="text-xs text-slate-400"><span class="font-mono text-emerald-300">${escapeHtml(uid)}</span> · ${escapeHtml(m.phone || 'No phone')}</div>
              </div>
              ${
                alreadyCheckedIn
                  ? `<span class="shrink-0 px-2.5 py-1 rounded-lg text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">Checked In ✓</span>`
                  : `<button type="button" data-action="mark-checkin" data-member-id="${escapeHtml(uid)}"
                      class="shrink-0 px-3 py-1.5 rounded-lg text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition">
                      Check In
                    </button>`
              }
            </div>`;
        })
        .join('');
    }
  }

  const tbody = document.getElementById('attendance-table-body');
  if (!tbody) return;

  const dateFilter = state.filters.attendanceDate;
  const rows = [...state.attendance]
    .filter((a) => (!dateFilter ? true : a.date === dateFilter))
    .sort((a, b) => {
      const dateCmp = String(b.date).localeCompare(String(a.date));
      return dateCmp !== 0 ? dateCmp : String(b.logId).localeCompare(String(a.logId));
    });

  setText(
    'attendance-log-count',
    `${rows.length} ${rows.length === 1 ? 'check-in' : 'check-ins'}${dateFilter ? ` on ${formatDisplayDate(dateFilter)}` : ' (All Dates)'}`
  );

  if (rows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="5" class="px-4 py-10 text-center text-slate-400">No attendance entries recorded.</td></tr>`;
    return;
  }

  tbody.innerHTML = rows
    .map(
      (a) => `
      <tr class="border-t border-white/5 hover:bg-white/[0.03] transition">
        <td class="px-4 py-3 text-xs font-mono text-slate-400">${escapeHtml(a.logId)}</td>
        <td class="px-4 py-3">
          <div class="font-medium text-slate-100">${escapeHtml(a.memberName || '—')}</div>
          <div class="text-xs font-mono text-emerald-300">${escapeHtml(a.memberId)}</div>
        </td>
        <td class="px-4 py-3 text-sm text-slate-200 whitespace-nowrap">${formatDisplayDate(a.date)}</td>
        <td class="px-4 py-3 text-sm text-emerald-300 font-medium whitespace-nowrap">${escapeHtml(a.checkInTime || '—')}</td>
        <td class="px-4 py-3 text-right">
          <button type="button" data-action="open-owner-edit-attendance" data-log-id="${escapeHtml(a.logId)}"
            class="px-3 py-1 rounded-lg text-xs font-medium bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border border-amber-500/30 transition">
            Edit Date/Time
          </button>
        </td>
      </tr>`
    )
    .join('');
}

export function renderOwnerControls() {
  const s = state.settings;
  setText('owner-current-1m', formatCurrency(s.OneMonthFee));
  setText('owner-current-3m', formatCurrency(s.ThreeMonthFee));
  setText('owner-current-morning', `${s.MorningTiming} (${s.MorningDays})`);
  setText('owner-current-evening', `${s.EveningTiming} (${s.EveningDays})`);
  setText('owner-otp-key-badge', s.hasOtpApiKey ? 'Configured ✓' : 'Email OTP Active (Free)');
  setText('owner-wa-token-badge', s.hasWhatsAppApiToken ? 'API Connected ✓' : 'Manual Bulk Queue Mode');

  const fieldsContainer = document.getElementById('owner-settings-fields');
  if (fieldsContainer && fieldsContainer.dataset.unlocked !== 'true') {
    setVal('owner-input-1m', s.OneMonthFee);
    setVal('owner-input-3m', s.ThreeMonthFee);
    setVal('owner-input-6m', s.SixMonthFee);
    setVal('owner-input-1y', s.OneYearFee);
    setVal('owner-input-morning', s.MorningTiming);
    setVal('owner-input-morning-days', s.MorningDays);
    setVal('owner-input-morning-closed', s.MorningClosedDay);
    setVal('owner-input-evening', s.EveningTiming);
    setVal('owner-input-evening-days', s.EveningDays);
    setVal('owner-input-evening-closed', s.EveningClosedDay);
    setVal('owner-input-phone', s.OwnerPhone || '');
    setVal('owner-input-otp-url', s.OtpWebhookUrl || '');
    setVal('owner-input-wa-phone-id', s.WhatsAppPhoneNumberId || '');
    setVal('owner-input-wa-url', s.WhatsAppWebhookUrl || '');
  }
}

export function buildMemberQrUrl(baseMemberAppUrl, apiUrl) {
  const base = String(baseMemberAppUrl || '').trim();
  if (!base) return '';
  try {
    const urlObj = new URL(base);
    if (apiUrl) urlObj.searchParams.set('api', apiUrl);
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

  if (!input.value) {
    input.value =
      state.qrMode === 'owner'
        ? `${APP_CONFIG.GITHUB_PAGES_BASE}owner-app/`
        : getSavedMemberAppUrl();
  }

  const baseUrl = input.value.trim();
  const apiUrl = getSavedApiUrl();

  if (warningEl) warningEl.classList.toggle('hidden', Boolean(apiUrl));

  if (!baseUrl) {
    state.qrDataUrl = '';
    state.qrTargetUrl = '';
    img.classList.add('hidden');
    placeholder.classList.remove('hidden');
    if (btnDownload) btnDownload.disabled = true;
    if (btnPrint) btnPrint.disabled = true;
    return;
  }

  if (state.qrMode === 'member') saveMemberAppUrl(baseUrl);
  const fullUrl = buildMemberQrUrl(baseUrl, apiUrl);
  state.qrTargetUrl = fullUrl;
  if (fullLinkEl) fullLinkEl.textContent = fullUrl;

  try {
    if (window.uniqueGymAPI && typeof window.uniqueGymAPI.generateQR === 'function') {
      const res = await window.uniqueGymAPI.generateQR(fullUrl, { width: 520, margin: 2 });
      if (!res?.ok) throw new Error(res?.error || 'QR generation failed.');
      state.qrDataUrl = res.dataUrl;
      img.src = res.dataUrl;
      img.classList.remove('hidden');
      placeholder.classList.add('hidden');
      if (btnDownload) btnDownload.disabled = false;
      if (btnPrint) btnPrint.disabled = false;
    }
  } catch (err) {
    state.qrDataUrl = '';
    img.classList.add('hidden');
    placeholder.classList.remove('hidden');
    showToast(err.message || 'Could not generate QR code.', 'error');
  }
}

export function buildPrintablePosterHtml() {
  const s = state.settings;
  const morning = escapeHtml(s.MorningTiming);
  const mDays = escapeHtml(`${s.MorningDays} (${s.MorningClosedDay} Closed)`);
  const evening = escapeHtml(s.EveningTiming);
  const eDays = escapeHtml(`${s.EveningDays} (${s.EveningClosedDay} Closed)`);
  const fee1 = escapeHtml(formatCurrency(s.OneMonthFee));
  const fee3 = escapeHtml(formatCurrency(s.ThreeMonthFee));
  const qrSrc = state.qrDataUrl;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Unique Gym - Member App QR Poster</title>
  <style>
    @page { size: A4 portrait; margin: 14mm; }
    * { box-sizing: border-box; font-family: 'Segoe UI', Arial, sans-serif; }
    body { margin: 0; padding: 20px; background: #090D16; color: #f8fafc; display: flex; justify-content: center; align-items: center; min-height: 100vh; }
    .poster { width: 100%; max-width: 640px; background: linear-gradient(160deg, #090D16 0%, #0F172A 100%); border: 3px solid #10b981; border-radius: 28px; padding: 36px 32px; text-align: center; }
    .badge { display: inline-block; padding: 6px 18px; border-radius: 999px; background: rgba(16, 185, 129, 0.16); border: 1px solid rgba(16, 185, 129, 0.5); color: #6ee7b7; font-size: 12px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; }
    h1 { margin: 16px 0 4px; font-size: 42px; letter-spacing: 1px; color: #ffffff; }
    .subtitle { margin: 0 0 22px; font-size: 16px; color: #cbd5e1; }
    .qr-box { display: inline-block; background: #ffffff; padding: 20px; border-radius: 20px; box-shadow: 0 18px 40px rgba(0, 0, 0, 0.45); }
    .qr-box img { display: block; width: 300px; height: 300px; }
    .cta { margin: 22px 0 6px; font-size: 20px; font-weight: 700; color: #34d399; }
    .steps { margin: 0 0 22px; font-size: 13px; color: #cbd5e1; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; text-align: left; }
    .card { background: rgba(15, 23, 42, 0.78); border: 1px solid #334155; border-radius: 14px; padding: 14px; }
    .card-title { font-size: 11px; text-transform: uppercase; letter-spacing: 1px; color: #94a3b8; margin-bottom: 6px; font-weight: 700; }
    .card-line { font-size: 14px; font-weight: 600; color: #f8fafc; margin: 3px 0; }
    .card-sub { font-size: 11px; color: #f43f5e; margin-bottom: 6px; }
    .footer { margin-top: 20px; font-size: 12px; color: #94a3b8; }
  </style>
</head>
<body>
  <div class="poster">
    <div class="badge">Official Member Portal</div>
    <h1>UNIQUE GYM</h1>
    <p class="subtitle">Owner: Gagan</p>
    <div class="qr-box"><img src="${qrSrc}" alt="Unique Gym QR Code" /></div>
    <div class="cta">Scan to Open Unique Gym App &amp; Register</div>
    <p class="steps">Create your Unique Member ID · View Validity, Payment Receipts &amp; Live Schedule</p>
    <div class="grid">
      <div class="card">
        <div class="card-title">Membership Plans</div>
        <div class="card-line">1 Month: ${fee1}</div>
        <div class="card-line">3 Months: ${fee3}</div>
      </div>
      <div class="card">
        <div class="card-title">Weekly Gym Schedule</div>
        <div class="card-line">Morning: ${morning}</div>
        <div class="card-sub">${mDays}</div>
        <div class="card-line">Evening: ${evening}</div>
        <div class="card-sub">${eDays}</div>
      </div>
    </div>
    <div class="footer">Renewals &amp; activations are completed with Gagan at Unique Gym reception.</div>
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
