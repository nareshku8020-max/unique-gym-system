(() => {
  const APP_VERSION = '2.0.1';
  const STORAGE_API_KEY = 'unique_gym_owner_api_url';
  const STORAGE_PIN_KEY = 'unique_gym_owner_pin_session';
  const STORAGE_CACHE_KEY = 'unique_gym_owner_dash_cache_v2';

  const DEFAULT_SETTINGS = {
    OneMonthFee: 1200,
    ThreeMonthFee: 3000,
    SixMonthFee: 5500,
    OneYearFee: 10000,
    MorningTiming: '5:30 AM - 10:30 AM',
    MorningDays: 'Tuesday – Sunday',
    MorningClosedDay: 'Monday',
    EveningTiming: '4:30 PM - 10:00 PM',
    EveningDays: 'Monday – Saturday',
    EveningClosedDay: 'Sunday',
    GymName: 'Unique Gym',
    OwnerName: 'Gagan',
    OwnerPhone: '',
    OtpWebhookUrl: '',
    WhatsAppWebhookUrl: '',
    WhatsAppPhoneNumberId: '',
  };

  let apiUrl = '';
  let ownerPin = '';
  let state = {
    kpis: { totalMembers: 0, activeMembers: 0, expiringSoon: 0, expiredMembers: 0, pendingRequests: 0, monthlyCollection: 0 },
    members: [],
    pendingRequests: [],
    payments: [],
    attendance: [],
    settings: { ...DEFAULT_SETTINGS },
  };
  let memberFilter = 'All';
  let memberSearch = '';
  let bulkSelectedIds = new Set();
  let waQueueIndex = 0;
  let searchDebounce = null;
  let deferredInstallPrompt = null;
  let waitingSw = null;

  /* ==================== UTILITIES ==================== */

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function formatCurrency(val) {
    const n = Number(val);
    return Number.isFinite(n) ? '₹' + n.toLocaleString('en-IN') : '₹0';
  }

  function getTodayISO() {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }

  function addDays(dateIso, days) {
    const [y, m, d] = String(dateIso || getTodayISO()).split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() + Number(days || 0));
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }

  function daysUntil(dateIso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateIso || ''))) return null;
    const [ty, tm, td] = getTodayISO().split('-').map(Number);
    const [ey, em, ed] = dateIso.split('-').map(Number);
    return Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(ty, tm - 1, td)) / 86400000);
  }

  function formatDisplayDate(dateIso) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateIso || ''))) return dateIso || '—';
    const [y, m, d] = dateIso.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function resolveApiUrl(raw) {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return '';
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    const cleaned = trimmed.replace(/^\/+|\/+$/g, '');
    if (/^[A-Za-z0-9_-]{10,}$/.test(cleaned)) {
      return `https://script.google.com/macros/s/${cleaned}/exec`;
    }
    return '';
  }

  function getPlanFee(plan) {
    const s = state.settings || DEFAULT_SETTINGS;
    if (plan === '3 Months') return Number(s.ThreeMonthFee) || 3000;
    if (plan === '6 Months') return Number(s.SixMonthFee) || 5500;
    if (plan === '1 Year') return Number(s.OneYearFee) || 10000;
    return Number(s.OneMonthFee) || 1200;
  }

  function getPlanDays(plan, customDays) {
    if (plan === '3 Months') return 90;
    if (plan === '6 Months') return 180;
    if (plan === '1 Year') return 365;
    if (plan === 'Custom') return Math.max(1, Number(customDays) || 30);
    return 30;
  }

  function getEffectiveStatus(m) {
    if (m.effectiveStatus) return m.effectiveStatus;
    const raw = String(m.status || 'Active').trim().toLowerCase();
    if (raw === 'pending') return 'Pending';
    if (raw === 'inactive') return 'Inactive';
    if (raw === 'expired') return 'Expired';
    const left = daysUntil(m.expiryDate);
    if (left !== null && left < 0) return 'Expired';
    return 'Active';
  }

  function formatWaPhone(phone) {
    const d = String(phone || '').replace(/\D/g, '');
    if (d.length === 10) return '91' + d;
    if (d.length === 11 && d.startsWith('0')) return '91' + d.slice(1);
    if (d.length >= 11 && d.length <= 15) return d;
    return null;
  }

  function buildReminderMessage(m) {
    const left = daysUntil(m.expiryDate);
    const fee = getPlanFee(m.plan);
    const expStr = formatDisplayDate(m.expiryDate);
    const gym = state.settings.GymName || 'Unique Gym';
    const owner = state.settings.OwnerName || 'Gagan';
    if (left !== null && left < 0) {
      return `Hi ${m.name} (${m.uniqueId || m.memberId}), your ${m.plan} membership at ${gym} expired on ${expStr}. Renewal fee is ₹${fee}. Please contact ${owner} at reception to renew!`;
    }
    return `Hi ${m.name} (${m.uniqueId || m.memberId}), your ${m.plan} membership at ${gym} expires on ${expStr} (${left === 0 ? 'TODAY' : left + ' days left'}). Renewal fee is ₹${fee}. Please renew on time at reception! - ${owner}`;
  }

  function setText(id, val) {
    const el = document.getElementById(id);
    if (el) el.textContent = String(val ?? '');
  }

  function setVal(id, val) {
    const el = document.getElementById(id);
    if (el) el.value = String(val ?? '');
  }

  function showToast(msg, type = 'info') {
    const container = document.getElementById('owner-toast-container');
    if (!container) return;
    const colors = {
      success: 'bg-emerald-950/95 border-emerald-500/50 text-emerald-100',
      error: 'bg-rose-950/95 border-rose-500/50 text-rose-100',
      warning: 'bg-amber-950/95 border-amber-500/50 text-amber-100',
      info: 'bg-slate-900/95 border-white/15 text-slate-100',
    };
    const el = document.createElement('div');
    el.className = `fade-in pointer-events-auto px-4 py-3 rounded-xl border text-xs font-medium shadow-2xl ${colors[type] || colors.info}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => el.remove(), 4200);
  }

  function setConnPill(kind, label) {
    const pill = document.getElementById('owner-conn-pill');
    const dot = document.getElementById('owner-conn-dot');
    const text = document.getElementById('owner-conn-text');
    if (!pill || !dot || !text) return;
    const map = {
      connected: ['bg-emerald-500/15 border-emerald-500/35 text-emerald-300', 'bg-emerald-400'],
      syncing: ['bg-sky-500/15 border-sky-500/35 text-sky-300', 'bg-sky-400 animate-pulse'],
      error: ['bg-rose-500/15 border-rose-500/35 text-rose-300', 'bg-rose-400'],
      locked: ['bg-amber-500/15 border-amber-500/35 text-amber-300', 'bg-amber-400'],
    };
    const [p, d] = map[kind] || map.locked;
    pill.className = `inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border ${p}`;
    dot.className = `w-1.5 h-1.5 rounded-full ${d}`;
    text.textContent = label;
  }

  /* ==================== IST OPEN / CLOSED ==================== */

  function parseTimeMin(str) {
    const m = String(str || '').trim().match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
    if (!m) return null;
    let h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    if (m[3].toUpperCase() === 'PM' && h !== 12) h += 12;
    if (m[3].toUpperCase() === 'AM' && h === 12) h = 0;
    return h * 60 + min;
  }

  function computeIstOpenStatus(s) {
    let dayName = '';
    let minutes = 0;
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Kolkata',
        weekday: 'long',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).formatToParts(new Date());
      dayName = parts.find((p) => p.type === 'weekday')?.value || '';
      minutes = (parseInt(parts.find((p) => p.type === 'hour')?.value || '0', 10) % 24) * 60 +
        parseInt(parts.find((p) => p.type === 'minute')?.value || '0', 10);
    } catch {
      const now = new Date();
      dayName = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][now.getDay()];
      minutes = now.getHours() * 60 + now.getMinutes();
    }

    const mRange = String(s.MorningTiming || '5:30 AM - 10:30 AM').split(/[-–]/);
    const eRange = String(s.EveningTiming || '4:30 PM - 10:00 PM').split(/[-–]/);
    const mS = parseTimeMin(mRange[0]) ?? 330;
    const mE = parseTimeMin(mRange[1]) ?? 630;
    const eS = parseTimeMin(eRange[0]) ?? 990;
    const eE = parseTimeMin(eRange[1]) ?? 1320;
    const dLow = dayName.toLowerCase();
    const mOpen = dLow !== String(s.MorningClosedDay || 'Monday').toLowerCase();
    const eOpen = dLow !== String(s.EveningClosedDay || 'Sunday').toLowerCase();

    if (mOpen && minutes >= mS && minutes <= mE) {
      return { isOpen: true, label: 'Open Now', detail: `${dayName} Morning · ${s.MorningTiming}` };
    }
    if (eOpen && minutes >= eS && minutes <= eE) {
      return { isOpen: true, label: 'Open Now', detail: `${dayName} Evening · ${s.EveningTiming}` };
    }
    return {
      isOpen: false,
      label: 'Closed Now',
      detail: `Morning: ${s.MorningDays} (${s.MorningClosedDay} off) · Eve: ${s.EveningDays} (${s.EveningClosedDay} off)`,
    };
  }

  /* ==================== API ==================== */

  async function apiPost(payload, overrideUrl = null) {
    const target = overrideUrl || apiUrl;
    if (!target) throw new Error('Apps Script URL not configured.');
    const res = await fetch(target, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = JSON.parse(await res.text());
    if (data.ok === false || data.error) throw new Error(data.error || 'Operation failed');
    return data;
  }

  function findMember(id) {
    const needle = String(id || '').trim().toUpperCase();
    return state.members.find((m) => String(m.uniqueId || m.memberId || '').toUpperCase() === needle) || null;
  }

  function findPending(id) {
    const needle = String(id || '').trim().toUpperCase();
    return (
      (state.pendingRequests || []).find(
        (p) =>
          String(p.uniqueId || p.memberId || '').toUpperCase() === needle ||
          String(p.pendingId || '').toUpperCase() === needle
      ) || null
    );
  }

  function getPendingList() {
    return Array.isArray(state.pendingRequests) ? state.pendingRequests : [];
  }

  /* ==================== SYNC & AUTH ==================== */

  function showWorkspace(authenticated) {
    document.getElementById('owner-login-gate')?.classList.toggle('hidden', authenticated);
    document.getElementById('owner-workspace')?.classList.toggle('hidden', !authenticated);
    document.getElementById('owner-bottom-nav')?.classList.toggle('hidden', !authenticated);
    document.getElementById('btn-owner-refresh')?.classList.toggle('hidden', !authenticated);
  }

  async function syncOwnerDashboard({ silent = true } = {}) {
    if (!apiUrl || !ownerPin) return;
    const icon = document.getElementById('owner-refresh-icon');
    const skel = document.getElementById('owner-skeleton');
    icon?.classList.add('animate-spin');
    setConnPill('syncing', 'Syncing');
    if (state.members.length === 0) skel?.classList.remove('hidden');

    try {
      const data = await apiPost({ action: 'getOwnerDashboard', ownerPin, requirePin: true });
      const rawMembers = Array.isArray(data.members) ? data.members : [];
      const legacyPending = rawMembers.filter((m) => getEffectiveStatus(m) === 'Pending');
      const isolatedMembers = rawMembers.filter((m) => getEffectiveStatus(m) !== 'Pending');
      const incomingPending = Array.isArray(data.pendingRequests) ? data.pendingRequests : legacyPending;

      state = {
        kpis: data.kpis || state.kpis,
        members: isolatedMembers,
        pendingRequests: incomingPending,
        payments: data.payments || [],
        attendance: data.attendance || [],
        settings: { ...DEFAULT_SETTINGS, ...(data.settings || {}) },
      };
      localStorage.setItem(STORAGE_CACHE_KEY, JSON.stringify(state));
      preselectDueMembers();
      renderAll();
      setConnPill('connected', 'Live');
      if (!silent) showToast('Dashboard synced!', 'success');
    } catch (err) {
      if (/Invalid Owner PIN/i.test(err.message)) {
        logoutOwner();
        showToast('Owner PIN rejected. Please sign in again.', 'error');
      } else {
        setConnPill('error', 'Offline');
        if (!silent) showToast(`Sync failed: ${err.message}`, 'error');
      }
    } finally {
      icon?.classList.remove('animate-spin');
      skel?.classList.add('hidden');
    }
  }

  async function handleOwnerLogin(e) {
    e.preventDefault();
    const rawApi = document.getElementById('owner-login-api')?.value.trim();
    const pin = document.getElementById('owner-login-pin')?.value.trim();
    const remember = document.getElementById('owner-remember-pin')?.checked;

    const resolved = resolveApiUrl(rawApi);
    if (!resolved) {
      showToast('Enter a valid Apps Script Deployment ID or /exec URL.', 'error');
      return;
    }
    if (!pin) {
      showToast('Enter Gagan\'s Owner PIN.', 'warning');
      return;
    }

    const btn = document.getElementById('btn-owner-login-submit');
    const spin = document.getElementById('owner-login-spinner');
    if (btn) btn.disabled = true;
    spin?.classList.remove('hidden');

    try {
      await apiPost({ action: 'verifyOwnerLogin', ownerPin: pin }, resolved);
      apiUrl = resolved;
      ownerPin = pin;
      localStorage.setItem(STORAGE_API_KEY, resolved);
      if (remember) {
        localStorage.setItem(STORAGE_PIN_KEY, pin);
      } else {
        localStorage.removeItem(STORAGE_PIN_KEY);
      }
      showWorkspace(true);
      showToast('Owner Console Unlocked!', 'success');
      await syncOwnerDashboard({ silent: true });
    } catch (err) {
      showToast(err.message || 'Authentication failed.', 'error');
    } finally {
      if (btn) btn.disabled = false;
      spin?.classList.add('hidden');
    }
  }

  function logoutOwner() {
    ownerPin = '';
    localStorage.removeItem(STORAGE_PIN_KEY);
    setConnPill('locked', 'Locked');
    showWorkspace(false);
    setVal('owner-login-pin', '');
  }

  /* ==================== RENDERING ==================== */

  function getDueMembers() {
    return state.members
      .filter((m) => {
        const eff = getEffectiveStatus(m);
        if (eff === 'Expired') return true;
        if (eff === 'Active') {
          const left = daysUntil(m.expiryDate);
          return left !== null && left >= 0 && left <= 5;
        }
        return false;
      })
      .sort((a, b) => (daysUntil(a.expiryDate) ?? 999) - (daysUntil(b.expiryDate) ?? 999));
  }

  function preselectDueMembers() {
    const due = getDueMembers();
    const validDueIds = new Set(due.map((m) => String(m.uniqueId || m.memberId).toUpperCase()));
    if (bulkSelectedIds.size === 0) {
      validDueIds.forEach((id) => bulkSelectedIds.add(id));
    } else {
      // Keep only existing members
      bulkSelectedIds.forEach((id) => {
        if (!validDueIds.has(id)) bulkSelectedIds.delete(id);
      });
    }
  }

  function renderAll() {
    renderDashboardTab();
    renderMembersTab();
    renderRemindersTab();
    renderSettingsTab();
  }

  function renderDashboardTab() {
    const s = state.settings;
    const open = computeIstOpenStatus(s);
    const openBadge = document.getElementById('owner-open-badge');
    if (openBadge) {
      openBadge.textContent = open.label;
      openBadge.className = open.isOpen
        ? 'px-2 py-0.5 rounded-full text-[10px] font-bold border bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
        : 'px-2 py-0.5 rounded-full text-[10px] font-bold border bg-rose-500/15 border-rose-500/35 text-rose-300';
    }
    setText('owner-open-detail', open.detail);

    const k = state.kpis || {};
    const pending = getPendingList();
    setText('okpi-total', k.totalMembers ?? state.members.length);
    setText('okpi-active', k.activeMembers ?? 0);
    setText('okpi-expiring', k.expiringSoon ?? 0);
    setText('okpi-expired', k.expiredMembers ?? 0);
    setText('okpi-pending', pending.length);
    setText('okpi-collection', formatCurrency(k.monthlyCollection ?? 0));

    // Pending approvals (Name, Unique Member ID, Phone, Email, Selected Plan, Submission Date)
    setText('dash-pending-pill', pending.length);
    const pendingBox = document.getElementById('owner-dash-pending');
    if (pendingBox) {
      if (pending.length === 0) {
        pendingBox.innerHTML = `<div class="text-xs text-slate-400 text-center py-4">No pending registration requests.</div>`;
      } else {
        pendingBox.innerHTML = pending
          .map((m) => {
            const uid = m.uniqueId || m.memberId;
            const subDate = formatDisplayDate(m.submittedAt || m.joinDate || '');
            return `
              <div class="p-3.5 rounded-xl bg-[#090D16]/85 border border-amber-500/25 space-y-2.5">
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0 space-y-0.5">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <span class="text-sm font-bold text-white truncate">${escapeHtml(m.name)}</span>
                      <span class="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-mono text-emerald-300">${escapeHtml(uid)}</span>
                    </div>
                    <div class="text-[11px] text-slate-300">${escapeHtml(m.phone || '—')}${m.email ? ' · ' + escapeHtml(m.email) : ''}</div>
                    <div class="text-[11px] text-emerald-400 font-semibold">${escapeHtml(m.plan)} · ${formatCurrency(getPlanFee(m.plan))}</div>
                    <div class="text-[10px] text-slate-400">Submitted: ${escapeHtml(subDate)}</div>
                  </div>
                  <span class="shrink-0 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-300 border border-amber-500/35">Pending</span>
                </div>
                <div class="flex gap-2">
                  <button type="button" data-oaction="open-approve" data-id="${escapeHtml(uid)}"
                    class="flex-1 py-2 rounded-lg text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-slate-950 transition">
                    Approve &amp; Activate
                  </button>
                  <button type="button" data-oaction="reject" data-id="${escapeHtml(uid)}"
                    class="px-3 py-2 rounded-lg text-xs font-semibold bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 transition">
                    Reject
                  </button>
                </div>
              </div>`;
          })
          .join('');
      }
    }

    // Due for renewal list
    const due = getDueMembers();
    const remBadge = document.getElementById('nav-rem-badge');
    if (remBadge) {
      remBadge.textContent = String(due.length);
      remBadge.classList.toggle('hidden', due.length === 0);
    }

    const dueBox = document.getElementById('owner-dash-due');
    if (dueBox) {
      if (due.length === 0) {
        dueBox.innerHTML = `<div class="text-xs text-slate-400 text-center py-4">Everyone is up to date!</div>`;
      } else {
        dueBox.innerHTML = due
          .slice(0, 6)
          .map((m) => {
            const uid = m.uniqueId || m.memberId;
            const left = daysUntil(m.expiryDate);
            const tag =
              left < 0
                ? `<span class="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/35">Expired ${Math.abs(left)}d ago</span>`
                : `<span class="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/35">${left === 0 ? 'Today' : left + 'd left'}</span>`;
            return `
              <div class="p-3 rounded-xl bg-[#090D16]/85 border border-white/10 flex items-center justify-between gap-2">
                <div class="min-w-0">
                  <div class="flex items-center gap-1.5">
                    <span class="text-xs font-bold text-white truncate">${escapeHtml(m.name)}</span>
                    ${tag}
                  </div>
                  <div class="text-[11px] text-slate-400 mt-0.5">${escapeHtml(uid)} · Exp ${formatDisplayDate(m.expiryDate)}</div>
                </div>
                <button type="button" data-oaction="open-renew" data-id="${escapeHtml(uid)}"
                  class="shrink-0 px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                  Renew
                </button>
              </div>`;
          })
          .join('');
      }
    }
  }

  function renderMembersTab() {
    const q = memberSearch.trim().toLowerCase();
    const isPendingFilter = memberFilter === 'Pending';
    const sourceList = isPendingFilter ? getPendingList() : state.members;

    const filtered = sourceList.filter((m) => {
      if (!isPendingFilter) {
        const eff = getEffectiveStatus(m);
        const left = daysUntil(m.expiryDate);
        if (memberFilter === 'Expiring') {
          if (!(eff === 'Active' && left !== null && left >= 0 && left <= 5)) return false;
        } else if (memberFilter !== 'All' && eff !== memberFilter) {
          return false;
        }
      }
      if (q) {
        const hay = `${m.name} ${m.uniqueId || m.memberId} ${m.phone} ${m.email}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    setText(
      'owner-members-count',
      isPendingFilter
        ? `Showing ${filtered.length} of ${sourceList.length} pending requests`
        : `Showing ${filtered.length} of ${state.members.length} members`
    );
    const list = document.getElementById('owner-members-list');
    if (!list) return;

    if (filtered.length === 0) {
      list.innerHTML = `<div class="glass-card rounded-2xl p-6 text-center text-xs text-slate-400">${
        isPendingFilter ? 'No pending registration requests.' : 'No members match your filter.'
      }</div>`;
      return;
    }

    list.innerHTML = filtered
      .map((m) => {
        const uid = m.uniqueId || m.memberId;
        const eff = isPendingFilter ? 'Pending' : getEffectiveStatus(m);
        const left = eff === 'Pending' ? null : daysUntil(m.expiryDate);
        const isExpiring = eff === 'Active' && left !== null && left >= 0 && left <= 5;
        const badgeText = isExpiring ? `${left === 0 ? 'Today' : left + 'd left'}` : eff;
        const badgeCls =
          eff === 'Expired'
            ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
            : isExpiring
            ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
            : eff === 'Pending'
            ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
            : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35';

        const subLine =
          eff === 'Pending'
            ? `${escapeHtml(m.plan)} (${formatCurrency(getPlanFee(m.plan))}) · Submitted <strong class="text-white">${formatDisplayDate(m.submittedAt || m.joinDate)}</strong>`
            : `${escapeHtml(m.plan)} · Valid till <strong class="text-white">${formatDisplayDate(m.expiryDate)}</strong>`;

        return `
          <div class="glass-card rounded-2xl p-4 space-y-3">
            <div class="flex items-start justify-between gap-2">
              <div class="min-w-0">
                <div class="flex items-center gap-2">
                  <span class="text-sm font-bold text-white truncate">${escapeHtml(m.name)}</span>
                  <span class="px-1.5 py-0.5 rounded bg-slate-800 text-[10px] font-mono text-emerald-300">${escapeHtml(uid)}</span>
                </div>
                <div class="text-xs text-slate-400 mt-0.5">${escapeHtml(m.phone)}${m.email ? ' · ' + escapeHtml(m.email) : ''}</div>
                <div class="text-[11px] text-slate-300 mt-1">${subLine}</div>
              </div>
              <span class="shrink-0 px-2.5 py-1 rounded-full text-[10px] font-bold border ${badgeCls}">${escapeHtml(badgeText)}</span>
            </div>

            <div class="flex flex-wrap gap-1.5 pt-2 border-t border-white/10">
              ${
                eff === 'Pending'
                  ? `<button type="button" data-oaction="open-approve" data-id="${escapeHtml(uid)}" class="flex-1 py-2 px-2.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950">Approve</button>
                     <button type="button" data-oaction="wa-single" data-id="${escapeHtml(uid)}" class="py-2 px-3 rounded-xl text-xs font-semibold bg-green-600/20 text-green-300 border border-green-500/30">WhatsApp</button>
                     <button type="button" data-oaction="reject" data-id="${escapeHtml(uid)}" class="py-2 px-3 rounded-xl text-xs font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30">Reject</button>`
                  : `<button type="button" data-oaction="open-renew" data-id="${escapeHtml(uid)}" class="flex-1 py-2 px-2.5 rounded-xl text-xs font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">Renew</button>
                     <button type="button" data-oaction="wa-single" data-id="${escapeHtml(uid)}" class="py-2 px-3 rounded-xl text-xs font-semibold bg-green-600/20 text-green-300 border border-green-500/30">WhatsApp</button>
                     <button type="button" data-oaction="open-delete" data-id="${escapeHtml(uid)}" class="py-2 px-3 rounded-xl text-xs font-semibold bg-rose-500/15 text-rose-300 border border-rose-500/30">Delete</button>`
              }
            </div>
          </div>`;
      })
      .join('');
  }

  function renderRemindersTab() {
    const due = getDueMembers();
    const list = document.getElementById('bulk-members-list');
    const selectedList = due.filter((m) => bulkSelectedIds.has(String(m.uniqueId || m.memberId).toUpperCase()));

    setText('bulk-selected-count', `${selectedList.length} of ${due.length} due members selected`);
    const sendBtn = document.getElementById('btn-send-bulk-all');
    if (sendBtn) sendBtn.disabled = selectedList.length === 0;

    setText('wa-queue-progress', `${Math.min(waQueueIndex, selectedList.length)}/${selectedList.length}`);

    if (!list) return;
    if (due.length === 0) {
      list.innerHTML = `<div class="glass-card rounded-2xl p-6 text-center text-xs text-slate-400">No expiring or expired members right now!</div>`;
      return;
    }

    list.innerHTML = due
      .map((m) => {
        const uid = String(m.uniqueId || m.memberId);
        const checked = bulkSelectedIds.has(uid.toUpperCase());
        const left = daysUntil(m.expiryDate);
        const tag = left < 0 ? `Expired ${Math.abs(left)}d ago` : left === 0 ? 'Expires Today' : `${left}d left`;
        return `
          <label class="glass-card rounded-2xl p-3.5 flex items-center gap-3 cursor-pointer">
            <input type="checkbox" data-bulk-check="${escapeHtml(uid)}" ${checked ? 'checked' : ''}
              class="w-4 h-4 rounded border-slate-600 bg-[#090D16] text-emerald-500 shrink-0" />
            <div class="min-w-0 flex-1">
              <div class="flex items-center justify-between gap-2">
                <span class="text-xs font-bold text-white truncate">${escapeHtml(m.name)} <span class="text-slate-400 font-mono">(${escapeHtml(uid)})</span></span>
                <span class="text-[10px] font-bold ${left < 0 ? 'text-rose-400' : 'text-amber-300'} shrink-0">${escapeHtml(tag)}</span>
              </div>
              <div class="text-[11px] text-slate-400 mt-0.5 truncate">${escapeHtml(m.phone)} · ${escapeHtml(m.email || 'No email')}</div>
            </div>
          </label>`;
      })
      .join('');
  }

  function renderSettingsTab() {
    const s = state.settings || DEFAULT_SETTINGS;
    setVal('oset-morning-time', s.MorningTiming);
    setVal('oset-morning-days', s.MorningDays);
    setVal('oset-morning-closed', s.MorningClosedDay);
    setVal('oset-evening-time', s.EveningTiming);
    setVal('oset-evening-days', s.EveningDays);
    setVal('oset-evening-closed', s.EveningClosedDay);
    setVal('oset-fee-1m', s.OneMonthFee);
    setVal('oset-fee-3m', s.ThreeMonthFee);
    setVal('oset-fee-6m', s.SixMonthFee);
    setVal('oset-fee-1y', s.OneYearFee);
    setVal('oset-owner-phone', s.OwnerPhone || '');
    setVal('oset-otp-url', s.OtpWebhookUrl || '');
    setVal('oset-wa-phone-id', s.WhatsAppPhoneNumberId || '');
    setVal('oset-wa-url', s.WhatsAppWebhookUrl || '');
    setText('oset-otp-key-hint', s.hasOtpApiKey ? '(Configured ✓)' : '(Not set)');
    setText('oset-wa-token-hint', s.hasWhatsAppApiToken ? '(Configured ✓)' : '(Not set)');
  }

  /* ==================== ACTIONS & MODALS ==================== */

  function openModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.remove('hidden');
    el.classList.add('flex');
  }

  function closeModal(id) {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add('hidden');
    el.classList.remove('flex');
  }

  function openRenewModal(memberId) {
    const m = findMember(memberId);
    if (!m) return;
    setVal('renew-member-id', m.uniqueId || m.memberId);
    setText('renew-member-label', `${m.name} (${m.uniqueId || m.memberId}) · Current Exp: ${formatDisplayDate(m.expiryDate)}`);
    setVal('renew-plan', ['1 Month', '3 Months', '6 Months', '1 Year'].includes(m.plan) ? m.plan : '1 Month');
    setVal('renew-notes', '');
    updateRenewPreview();
    openModal('modal-owner-renew');
  }

  function updateRenewPreview() {
    const memberId = document.getElementById('renew-member-id')?.value;
    const m = findMember(memberId);
    const plan = document.getElementById('renew-plan')?.value || '1 Month';
    const customWrap = document.getElementById('renew-custom-days-wrap');
    customWrap?.classList.toggle('hidden', plan !== 'Custom');

    const amountEl = document.getElementById('renew-amount');
    if (amountEl && plan !== 'Custom') {
      amountEl.value = String(getPlanFee(plan));
    }

    const days = getPlanDays(plan, document.getElementById('renew-custom-days')?.value);
    const today = getTodayISO();
    const base = m && m.expiryDate && m.expiryDate > today ? m.expiryDate : today;
    const nextExp = addDays(base, days);
    setText('renew-preview-text', `New validity: ${formatDisplayDate(nextExp)} (+${days} days from ${formatDisplayDate(base)})`);
  }

  async function handleRenewSubmit(e) {
    e.preventDefault();
    const memberId = document.getElementById('renew-member-id')?.value;
    const plan = document.getElementById('renew-plan')?.value;
    const customDays = Number(document.getElementById('renew-custom-days')?.value) || 30;
    const amount = Number(document.getElementById('renew-amount')?.value);
    const method = document.getElementById('renew-method')?.value;
    const notes = document.getElementById('renew-notes')?.value.trim();

    const btn = document.getElementById('btn-submit-renew');
    if (btn) btn.disabled = true;
    try {
      const res = await apiPost({
        action: 'renewMembership',
        ownerPin,
        memberId,
        plan,
        customDays,
        amount,
        method,
        notes,
      });
      closeModal('modal-owner-renew');
      showToast(
        `Renewed until ${formatDisplayDate(res.expiryDate)}! Receipt ${res.paymentId}${res.emailSent ? ' · Email sent' : ''}`,
        'success'
      );
      await syncOwnerDashboard({ silent: true });
    } catch (err) {
      showToast(err.message || 'Renewal failed.', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function openAddMemberModal() {
    document.getElementById('form-owner-add-member')?.reset();
    setVal('oadd-amount', state.settings.OneMonthFee);
    openModal('modal-owner-add');
  }

  async function handleAddMemberSubmit(e) {
    e.preventDefault();
    const name = document.getElementById('oadd-name')?.value.trim();
    const uniqueId = document.getElementById('oadd-unique-id')?.value.trim().toUpperCase();
    const phone = document.getElementById('oadd-phone')?.value.trim();
    const email = document.getElementById('oadd-email')?.value.trim();
    const password = document.getElementById('oadd-password')?.value.trim();
    const plan = document.getElementById('oadd-plan')?.value || '1 Month';
    const amount = Number(document.getElementById('oadd-amount')?.value) || 0;
    const method = document.getElementById('oadd-method')?.value || 'Cash';

    const btn = document.getElementById('btn-submit-oadd');
    if (btn) btn.disabled = true;
    try {
      const joinDate = getTodayISO();
      const expiryDate = addDays(joinDate, getPlanDays(plan));
      const res = await apiPost({
        action: 'addMember',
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
        logPayment: amount > 0,
      });
      closeModal('modal-owner-add');
      showToast(`Added ${name} (${res.uniqueId})!`, 'success');
      await syncOwnerDashboard({ silent: true });
    } catch (err) {
      showToast(err.message || 'Failed to add member.', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function openDeleteModal(memberId) {
    const m = findMember(memberId);
    if (!m) return;
    const uid = m.uniqueId || m.memberId;
    setVal('delete-member-id', uid);
    setVal('delete-owner-pin', '');
    setText(
      'delete-member-warning',
      `You are permanently deleting ${m.name} (${uid} · ${m.phone}). This invalidates their login session and frees up their phone number & Unique ID. This action cannot be undone.`
    );
    openModal('modal-owner-delete');
  }

  async function handleDeleteSubmit(e) {
    e.preventDefault();
    const memberId = document.getElementById('delete-member-id')?.value;
    const confirmPin = document.getElementById('delete-owner-pin')?.value.trim();
    const btn = document.getElementById('btn-submit-delete');
    if (btn) btn.disabled = true;

    try {
      const res = await apiPost({ action: 'deleteMember', ownerPin: confirmPin, memberId });
      closeModal('modal-owner-delete');
      showToast(res.message || 'Member permanently deleted.', 'success');
      await syncOwnerDashboard({ silent: true });
    } catch (err) {
      showToast(err.message || 'Delete failed.', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function openApproveModal(memberId) {
    const m = findPending(memberId) || findMember(memberId);
    if (!m) {
      showToast('Pending registration not found.', 'error');
      return;
    }
    const uid = m.uniqueId || m.memberId;
    const plan = ['1 Month', '3 Months', '6 Months', '1 Year'].includes(m.plan) ? m.plan : '1 Month';
    const today = getTodayISO();

    setVal('oap-member-id', uid);
    setText('oap-member-label', `${m.name} (${uid})`);
    const metaEl = document.getElementById('oap-member-meta');
    if (metaEl) {
      metaEl.innerHTML = `
        <div><strong>Phone:</strong> ${escapeHtml(m.phone || '—')} · <strong>Email:</strong> ${escapeHtml(m.email || '—')}</div>
        <div><strong>Requested Plan:</strong> ${escapeHtml(m.plan)} · <strong>Submitted:</strong> ${escapeHtml(formatDisplayDate(m.submittedAt || m.joinDate || today))}</div>`;
    }
    setVal('oap-plan', plan);
    setVal('oap-join-date', today);
    setVal('oap-amount', getPlanFee(plan));
    setVal('oap-method', 'Cash');
    updateApprovePreview();
    openModal('modal-owner-approve');
  }

  function updateApprovePreview() {
    const plan = document.getElementById('oap-plan')?.value || '1 Month';
    const joinDate = document.getElementById('oap-join-date')?.value || getTodayISO();
    const days = getPlanDays(plan);
    const expiryDate = addDays(joinDate, days);
    setText(
      'oap-preview-text',
      `Will activate from ${formatDisplayDate(joinDate)} → ${formatDisplayDate(expiryDate)} (+${days}d), log initial payment, add dashboard notice & email confirmation.`
    );
  }

  async function handleApproveModalSubmit(e) {
    e.preventDefault();
    const memberId = document.getElementById('oap-member-id')?.value.trim();
    const plan = document.getElementById('oap-plan')?.value || '1 Month';
    const joinDate = document.getElementById('oap-join-date')?.value || getTodayISO();
    const expiryDate = addDays(joinDate, getPlanDays(plan));
    const amount = Number(document.getElementById('oap-amount')?.value) || 0;
    const method = document.getElementById('oap-method')?.value || 'Cash';

    const btn = document.getElementById('btn-submit-oap');
    if (btn) btn.disabled = true;
    try {
      const res = await apiPost({
        action: 'approveMember',
        ownerPin,
        memberId,
        plan,
        joinDate,
        expiryDate,
        amount,
        method,
      });
      closeModal('modal-owner-approve');
      showToast(
        `Approved & activated (${res.uniqueId || memberId})! Valid till ${formatDisplayDate(res.expiryDate)}${res.emailSent ? ' · Email sent' : ''}`,
        'success'
      );
      await syncOwnerDashboard({ silent: true });
    } catch (err) {
      showToast(err.message || 'Approval failed.', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  async function handleRejectPending(memberId) {
    const m = findPending(memberId) || findMember(memberId);
    if (!m) return;
    if (!window.confirm(`Reject and remove pending registration for ${m.name} (${m.uniqueId || m.memberId})? This will free up their Phone Number and Unique ID.`)) return;
    try {
      await apiPost({ action: 'rejectMember', ownerPin, memberId: m.uniqueId || m.memberId });
      showToast(`Rejected ${m.name}'s pending registration.`, 'info');
      await syncOwnerDashboard({ silent: true });
    } catch (err) {
      showToast(err.message || 'Reject failed.', 'error');
    }
  }

  async function handleBulkSendAll() {
    const due = getDueMembers();
    const selectedIds = due
      .map((m) => String(m.uniqueId || m.memberId))
      .filter((id) => bulkSelectedIds.has(id.toUpperCase()));
    if (selectedIds.length === 0) return;

    const btn = document.getElementById('btn-send-bulk-all');
    const spin = document.getElementById('bulk-send-spinner');
    const resBanner = document.getElementById('bulk-result-banner');
    if (btn) btn.disabled = true;
    spin?.classList.remove('hidden');

    try {
      const res = await apiPost({ action: 'sendBulkReminders', ownerPin, memberIds: selectedIds });
      const msg = `Batch complete! Emails sent: ${res.emailSent} | Auto-WhatsApp sent: ${res.whatsappSent} (out of ${res.totalSelected} selected).`;
      if (resBanner) {
        resBanner.textContent = msg + (!res.hasWhatsAppApi ? ' Tip: Use the Fast WhatsApp Queue below to blast WhatsApp messages in one tap each!' : '');
        resBanner.classList.remove('hidden');
      }
      showToast(msg, 'success');
    } catch (err) {
      showToast(err.message || 'Bulk reminder failed.', 'error');
    } finally {
      if (btn) btn.disabled = false;
      spin?.classList.add('hidden');
    }
  }

  function handleWaQueueNext() {
    const due = getDueMembers().filter((m) => bulkSelectedIds.has(String(m.uniqueId || m.memberId).toUpperCase()));
    if (due.length === 0) {
      showToast('No members selected in queue.', 'warning');
      return;
    }
    if (waQueueIndex >= due.length) {
      showToast('All selected WhatsApp reminders opened! Tap Reset to run again.', 'success');
      return;
    }
    const target = due[waQueueIndex];
    waQueueIndex++;
    setText('wa-queue-progress', `${waQueueIndex}/${due.length}`);

    const phone = formatWaPhone(target.phone);
    if (!phone) {
      showToast(`Skipped ${target.name} (invalid phone).`, 'warning');
      return;
    }
    const msg = buildReminderMessage(target);
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  }

  async function handleCopyWaBroadcast() {
    const due = getDueMembers().filter((m) => bulkSelectedIds.has(String(m.uniqueId || m.memberId).toUpperCase()));
    if (due.length === 0) {
      showToast('No members selected.', 'warning');
      return;
    }
    const lines = due.map((m) => `${m.name} (${m.phone}):\n${buildReminderMessage(m)}`).join('\n\n---\n\n');
    try {
      await navigator.clipboard.writeText(lines);
      showToast(`Copied ${due.length} personalized reminders to clipboard!`, 'success');
    } catch {
      showToast('Could not copy automatically.', 'error');
    }
  }

  async function handleSaveSettings(e) {
    e.preventDefault();
    const otpKeyVal = document.getElementById('oset-otp-key')?.value.trim();
    const waTokenVal = document.getElementById('oset-wa-token')?.value.trim();

    const payloadSettings = {
      MorningTiming: document.getElementById('oset-morning-time')?.value.trim(),
      MorningDays: document.getElementById('oset-morning-days')?.value.trim(),
      MorningClosedDay: document.getElementById('oset-morning-closed')?.value,
      EveningTiming: document.getElementById('oset-evening-time')?.value.trim(),
      EveningDays: document.getElementById('oset-evening-days')?.value.trim(),
      EveningClosedDay: document.getElementById('oset-evening-closed')?.value,
      OneMonthFee: Number(document.getElementById('oset-fee-1m')?.value),
      ThreeMonthFee: Number(document.getElementById('oset-fee-3m')?.value),
      SixMonthFee: Number(document.getElementById('oset-fee-6m')?.value),
      OneYearFee: Number(document.getElementById('oset-fee-1y')?.value),
      OwnerPhone: document.getElementById('oset-owner-phone')?.value.trim(),
      OtpWebhookUrl: document.getElementById('oset-otp-url')?.value.trim(),
      OtpApiKey: otpKeyVal ? otpKeyVal : '__KEEP__',
      WhatsAppPhoneNumberId: document.getElementById('oset-wa-phone-id')?.value.trim(),
      WhatsAppWebhookUrl: document.getElementById('oset-wa-url')?.value.trim(),
      WhatsAppApiToken: waTokenVal ? waTokenVal : '__KEEP__',
    };

    const btn = document.getElementById('btn-save-owner-mobile-settings');
    if (btn) btn.disabled = true;
    try {
      const res = await apiPost({ action: 'updateSettings', ownerPin, settings: payloadSettings });
      state.settings = { ...DEFAULT_SETTINGS, ...(res.settings || payloadSettings) };
      setVal('oset-otp-key', '');
      setVal('oset-wa-token', '');
      renderAll();
      showToast('Gym timings, fees & API settings saved!', 'success');
    } catch (err) {
      showToast(err.message || 'Could not save settings.', 'error');
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  function switchTab(tab) {
    ['dashboard', 'members', 'reminders', 'settings'].forEach((t) => {
      document.getElementById(`otab-${t}`)?.classList.toggle('hidden', t !== tab);
    });
    document.querySelectorAll('.onav-btn').forEach((btn) => {
      const active = btn.getAttribute('data-otab') === tab;
      btn.className = active
        ? 'onav-btn relative flex flex-col items-center justify-center py-1.5 rounded-xl text-[11px] font-semibold text-emerald-400 bg-emerald-500/10 transition'
        : 'onav-btn relative flex flex-col items-center justify-center py-1.5 rounded-xl text-[11px] font-semibold text-slate-400 hover:text-slate-200 transition';
    });
  }

  /* ==================== PWA & AUTO-UPDATE ==================== */

  function compareVersions(a, b) {
    const pa = String(a || '0.0.0').split('.').map(Number);
    const pb = String(b || '0.0.0').split('.').map(Number);
    for (let i = 0; i < 3; i++) {
      const diff = (pa[i] || 0) - (pb[i] || 0);
      if (diff !== 0) return diff;
    }
    return 0;
  }

  function showUpdateBanner(ver) {
    setText('owner-update-text', ver ? `New Update Available (v${ver}) — Update Now` : 'New Update Available — Update Now');
    document.getElementById('owner-update-banner')?.classList.remove('hidden');
  }

  async function checkVersion() {
    try {
      const res = await fetch(`../version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (data?.version && compareVersions(data.version, APP_VERSION) > 0) {
        showUpdateBanner(data.version);
      }
    } catch {
      // ignore
    }
  }

  function setupPwa() {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      document.getElementById('owner-install-banner')?.classList.remove('hidden');
    });
    document.getElementById('btn-owner-install')?.addEventListener('click', async () => {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        await deferredInstallPrompt.userChoice;
        deferredInstallPrompt = null;
        document.getElementById('owner-install-banner')?.classList.add('hidden');
      }
    });

    if ('serviceWorker' in navigator) {
      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloading) return;
        reloading = true;
        window.location.reload();
      });
      navigator.serviceWorker
        .register('./sw.js')
        .then((reg) => {
          if (reg.waiting) {
            waitingSw = reg.waiting;
            showUpdateBanner('');
          }
          reg.addEventListener('updatefound', () => {
            const nw = reg.installing;
            if (!nw) return;
            nw.addEventListener('statechange', () => {
              if (nw.state === 'installed' && navigator.serviceWorker.controller) {
                waitingSw = nw;
                showUpdateBanner('');
              }
            });
          });
        })
        .catch(() => {});
    }

    document.getElementById('btn-owner-apply-update')?.addEventListener('click', async () => {
      try {
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
        if (waitingSw) waitingSw.postMessage({ type: 'SKIP_WAITING' });
        else window.location.reload();
      } catch {
        window.location.reload();
      }
    });

    checkVersion();
  }

  /* ==================== INIT ==================== */

  document.addEventListener('DOMContentLoaded', () => {
    // Auto-link API from ?api=... or localStorage
    const params = new URLSearchParams(window.location.search);
    const paramApi = params.get('api');
    if (paramApi) {
      const resolved = resolveApiUrl(paramApi);
      if (resolved) {
        localStorage.setItem(STORAGE_API_KEY, resolved);
        apiUrl = resolved;
        try {
          window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.hash}`);
        } catch {
          // ignore
        }
      }
    }
    if (!apiUrl) apiUrl = localStorage.getItem(STORAGE_API_KEY) || '';
    ownerPin = localStorage.getItem(STORAGE_PIN_KEY) || '';
    if (apiUrl) setVal('owner-login-api', apiUrl);

    setupPwa();

    // Events
    document.getElementById('form-owner-login')?.addEventListener('submit', handleOwnerLogin);
    document.getElementById('btn-owner-refresh')?.addEventListener('click', () => syncOwnerDashboard({ silent: false }));
    document.getElementById('btn-owner-logout')?.addEventListener('click', () => {
      logoutOwner();
      showToast('Owner Console locked.', 'info');
    });

    document.querySelectorAll('.onav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.getAttribute('data-otab')));
    });
    document.getElementById('btn-goto-reminders')?.addEventListener('click', () => switchTab('reminders'));
    document.getElementById('btn-quick-add-member')?.addEventListener('click', openAddMemberModal);
    document.getElementById('btn-members-add')?.addEventListener('click', openAddMemberModal);

    // Search (debounced 150ms) & status filters
    document.getElementById('owner-member-search')?.addEventListener('input', (e) => {
      memberSearch = e.target.value;
      if (searchDebounce) clearTimeout(searchDebounce);
      searchDebounce = setTimeout(renderMembersTab, 150);
    });
    document.querySelectorAll('.mfilter-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        memberFilter = pill.getAttribute('data-mfilter');
        document.querySelectorAll('.mfilter-pill').forEach((p) => {
          const active = p.getAttribute('data-mfilter') === memberFilter;
          p.className = active
            ? 'mfilter-pill shrink-0 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-500 text-slate-950'
            : 'mfilter-pill shrink-0 px-3 py-1.5 rounded-xl text-xs font-semibold bg-slate-900 border border-white/10 text-slate-300';
        });
        renderMembersTab();
      });
    });

    // Bulk reminder controls
    document.getElementById('btn-bulk-select-all')?.addEventListener('click', () => {
      getDueMembers().forEach((m) => bulkSelectedIds.add(String(m.uniqueId || m.memberId).toUpperCase()));
      waQueueIndex = 0;
      renderRemindersTab();
    });
    document.getElementById('btn-bulk-clear-all')?.addEventListener('click', () => {
      bulkSelectedIds.clear();
      waQueueIndex = 0;
      renderRemindersTab();
    });
    document.getElementById('btn-send-bulk-all')?.addEventListener('click', handleBulkSendAll);
    document.getElementById('btn-wa-queue-next')?.addEventListener('click', handleWaQueueNext);
    document.getElementById('btn-wa-queue-reset')?.addEventListener('click', () => {
      waQueueIndex = 0;
      renderRemindersTab();
      showToast('WhatsApp queue reset.', 'info');
    });
    document.getElementById('btn-copy-wa-broadcast')?.addEventListener('click', handleCopyWaBroadcast);

    // Forms & Modals
    document.getElementById('renew-plan')?.addEventListener('change', updateRenewPreview);
    document.getElementById('renew-custom-days')?.addEventListener('input', updateRenewPreview);
    document.getElementById('form-owner-renew')?.addEventListener('submit', handleRenewSubmit);
    document.getElementById('oadd-plan')?.addEventListener('change', (e) => {
      setVal('oadd-amount', getPlanFee(e.target.value));
    });
    document.getElementById('oap-plan')?.addEventListener('change', (e) => {
      setVal('oap-amount', getPlanFee(e.target.value));
      updateApprovePreview();
    });
    document.getElementById('oap-join-date')?.addEventListener('change', updateApprovePreview);
    document.getElementById('form-owner-approve')?.addEventListener('submit', handleApproveModalSubmit);
    document.getElementById('form-owner-add-member')?.addEventListener('submit', handleAddMemberSubmit);
    document.getElementById('form-owner-delete')?.addEventListener('submit', handleDeleteSubmit);
    document.getElementById('form-owner-mobile-settings')?.addEventListener('submit', handleSaveSettings);

    document.querySelectorAll('[data-close-modal]').forEach((btn) => {
      btn.addEventListener('click', () => closeModal(btn.getAttribute('data-close-modal')));
    });
    document.querySelectorAll('.modal-overlay').forEach((overlay) => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) closeModal(overlay.id);
      });
    });

    // Delegated dynamic actions
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-oaction]');
      if (!btn) return;
      const action = btn.getAttribute('data-oaction');
      const id = btn.getAttribute('data-id');
      if (action === 'open-renew') openRenewModal(id);
      else if (action === 'open-delete') openDeleteModal(id);
      else if (action === 'open-approve' || action === 'approve') openApproveModal(id);
      else if (action === 'reject') handleRejectPending(id);
      else if (action === 'wa-single') {
        const m = findMember(id) || findPending(id);
        const phone = m && formatWaPhone(m.phone);
        if (!phone) {
          showToast('Invalid phone number.', 'error');
          return;
        }
        const msg =
          getEffectiveStatus(m) === 'Pending'
            ? `Welcome to ${state.settings.GymName || 'Unique Gym'}, ${m.name}! Your Unique Member ID is ${m.uniqueId || m.memberId}. Please complete payment for your ${m.plan} plan (₹${getPlanFee(m.plan)}) at reception so ${state.settings.OwnerName || 'Gagan'} can approve and activate your account.`
            : buildReminderMessage(m);
        window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
      }
    });

    document.addEventListener('change', (e) => {
      const cb = e.target.closest('[data-bulk-check]');
      if (!cb) return;
      const id = String(cb.getAttribute('data-bulk-check') || '').toUpperCase();
      if (cb.checked) bulkSelectedIds.add(id);
      else bulkSelectedIds.delete(id);
      waQueueIndex = 0;
      renderRemindersTab();
    });

    // Restore session + stale-while-revalidate instant cache render
    if (apiUrl && ownerPin) {
      showWorkspace(true);
      try {
        const cached = localStorage.getItem(STORAGE_CACHE_KEY);
        if (cached) {
          const parsed = JSON.parse(cached);
          state = {
            ...state,
            ...parsed,
            members: Array.isArray(parsed.members) ? parsed.members : [],
            pendingRequests: Array.isArray(parsed.pendingRequests) ? parsed.pendingRequests : [],
          };
          preselectDueMembers();
          renderAll();
        }
      } catch {
        // ignore
      }
      syncOwnerDashboard({ silent: true });
    } else {
      showWorkspace(false);
    }
  });
})();
