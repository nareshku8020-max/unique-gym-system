(() => {
  const APP_VERSION = '2.0.1';
  const STORAGE_API_KEY = 'unique_gym_member_api_url';
  const STORAGE_TOKEN_KEY = 'unique_gym_member_session_token';
  const STORAGE_DASH_CACHE = 'unique_gym_member_dashboard_cache_v2';
  const STORAGE_CONFIG_CACHE = 'unique_gym_member_public_config_v2';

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
  };

  let apiUrl = '';
  let sessionToken = '';
  let liveSettings = { ...DEFAULT_SETTINGS };
  let suggestedUniqueId = 'UG-1001';
  let currentDashboard = null;
  let activeDashTab = 'home';
  let deferredInstallPrompt = null;
  let waitingSw = null;
  let otpCountdownTimer = null;
  let idCheckDebounce = null;
  let lastCheckedUniqueId = { id: '', available: true };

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

  function normalizeDateISO(value) {
    if (!value) return '';
    const str = String(value).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
    const match = str.match(/^(\d{4}-\d{2}-\d{2})T/);
    if (match) return match[1];
    const dt = new Date(str);
    if (Number.isNaN(dt.getTime())) return str;
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }

  function addDays(dateIso, days) {
    const parts = normalizeDateISO(dateIso).split('-').map(Number);
    const dt = new Date(parts[0], parts[1] - 1, parts[2]);
    dt.setDate(dt.getDate() + days);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  }

  function formatDisplayDate(dateIso) {
    const norm = normalizeDateISO(dateIso);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(norm)) return norm || '—';
    const [y, m, d] = norm.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  }

  function daysBetween(fromIso, toIso) {
    const a = normalizeDateISO(fromIso);
    const b = normalizeDateISO(toIso);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a) || !/^\d{4}-\d{2}-\d{2}$/.test(b)) return null;
    const [fy, fm, fd] = a.split('-').map(Number);
    const [ty, tm, td] = b.split('-').map(Number);
    return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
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

  function compareVersions(a, b) {
    const pa = String(a || '0.0.0').split('.').map(Number);
    const pb = String(b || '0.0.0').split('.').map(Number);
    for (let i = 0; i < 3; i++) {
      const diff = (pa[i] || 0) - (pb[i] || 0);
      if (diff !== 0) return diff;
    }
    return 0;
  }

  /* ==================== IST OPEN / CLOSED ENGINE ==================== */

  function parseTimeToMinutes(str) {
    const m = String(str || '').trim().match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
    if (!m) return null;
    let h = parseInt(m[1], 10);
    const min = parseInt(m[2], 10);
    const ap = m[3].toUpperCase();
    if (ap === 'PM' && h !== 12) h += 12;
    if (ap === 'AM' && h === 12) h = 0;
    return h * 60 + min;
  }

  function parseRangeMinutes(rangeStr, fallbackStart, fallbackEnd) {
    const parts = String(rangeStr || '').split(/[-–]/);
    if (parts.length >= 2) {
      const s = parseTimeToMinutes(parts[0]);
      const e = parseTimeToMinutes(parts[1]);
      if (s !== null && e !== null) return [s, e];
    }
    return [fallbackStart, fallbackEnd];
  }

  function getIstDayAndMinutes() {
    try {
      const now = new Date();
      const fmt = new Intl.DateTimeFormat('en-US', {
        timeZone: 'Asia/Kolkata',
        weekday: 'long',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      });
      const parts = fmt.formatToParts(now);
      const dayName = parts.find((p) => p.type === 'weekday')?.value || '';
      const h = parseInt(parts.find((p) => p.type === 'hour')?.value || '0', 10) % 24;
      const m = parseInt(parts.find((p) => p.type === 'minute')?.value || '0', 10);
      return { dayName, minutes: h * 60 + m };
    } catch {
      const now = new Date();
      const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
      return { dayName: days[now.getDay()], minutes: now.getHours() * 60 + now.getMinutes() };
    }
  }

  function computeGymOpenStatus(settings) {
    const { dayName, minutes } = getIstDayAndMinutes();
    const mClosed = String(settings.MorningClosedDay || 'Monday').trim().toLowerCase();
    const eClosed = String(settings.EveningClosedDay || 'Sunday').trim().toLowerCase();
    const [mStart, mEnd] = parseRangeMinutes(settings.MorningTiming, 330, 630); // 5:30 AM - 10:30 AM
    const [eStart, eEnd] = parseRangeMinutes(settings.EveningTiming, 990, 1320); // 4:30 PM - 10:00 PM

    const dayLower = dayName.toLowerCase();
    const isMorningOpenDay = dayLower !== mClosed;
    const isEveningOpenDay = dayLower !== eClosed;

    if (isMorningOpenDay && minutes >= mStart && minutes <= mEnd) {
      return {
        isOpen: true,
        label: 'Open Now',
        detail: `Morning Session active (${settings.MorningTiming}) · ${dayName}`,
      };
    }
    if (isEveningOpenDay && minutes >= eStart && minutes <= eEnd) {
      return {
        isOpen: true,
        label: 'Open Now',
        detail: `Evening Session active (${settings.EveningTiming}) · ${dayName}`,
      };
    }

    let nextHint = '';
    if (!isMorningOpenDay && minutes < eStart) {
      nextHint = `${dayName} morning closed · Opens at Evening (${settings.EveningTiming})`;
    } else if (!isEveningOpenDay && minutes > mEnd) {
      nextHint = `${dayName} evening closed · Next: Tuesday Evening (${settings.EveningTiming})`;
    } else if (minutes < mStart && isMorningOpenDay) {
      nextHint = `Opens this morning (${settings.MorningTiming})`;
    } else if (minutes < eStart && isEveningOpenDay) {
      nextHint = `Next session: Today Evening (${settings.EveningTiming})`;
    } else {
      nextHint = `Closed for today · See weekly schedule`;
    }

    return { isOpen: false, label: 'Closed Now', detail: nextHint };
  }

  /* ==================== UI HELPERS ==================== */

  function showToast(msg, type = 'info') {
    const container = document.getElementById('pwa-toast-container');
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

  function setConnectionPill(status, label) {
    const pill = document.getElementById('pwa-connection-pill');
    const dot = document.getElementById('pwa-connection-dot');
    const text = document.getElementById('pwa-connection-text');
    if (!pill || !dot || !text) return;

    const styles = {
      connected: ['bg-emerald-500/15 border-emerald-500/35 text-emerald-300', 'bg-emerald-400'],
      syncing: ['bg-sky-500/15 border-sky-500/35 text-sky-300', 'bg-sky-400 animate-pulse'],
      error: ['bg-rose-500/15 border-rose-500/35 text-rose-300', 'bg-rose-400'],
      missing: ['bg-amber-500/15 border-amber-500/35 text-amber-300', 'bg-amber-400'],
    };
    const [pCls, dCls] = styles[status] || styles.missing;
    pill.className = `inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border ${pCls}`;
    dot.className = `w-1.5 h-1.5 rounded-full ${dCls}`;
    text.textContent = label;
  }

  function setText(id, val) {
    const el = document.getElementById(id);
    if (el) el.textContent = String(val ?? '');
  }

  /* ==================== API LAYER ==================== */

  function initApiFromUrlOrStorage() {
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
    if (!apiUrl) {
      apiUrl = localStorage.getItem(STORAGE_API_KEY) || '';
    }
    sessionToken = localStorage.getItem(STORAGE_TOKEN_KEY) || '';
    document.getElementById('api-missing-banner')?.classList.toggle('hidden', Boolean(apiUrl));
  }

  async function apiGet(queryParams) {
    if (!apiUrl) throw new Error('Please scan the Unique Gym QR code or connect your Gym URL first.');
    const sep = apiUrl.includes('?') ? '&' : '?';
    const qs = new URLSearchParams(queryParams).toString();
    const res = await fetch(`${apiUrl}${sep}${qs}`, { method: 'GET', redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = JSON.parse(await res.text());
    if (data.ok === false || data.error) throw new Error(data.error || 'Server error');
    return data;
  }

  async function apiPost(payload) {
    if (!apiUrl) throw new Error('Please scan the Unique Gym QR code or connect your Gym URL first.');
    const res = await fetch(apiUrl, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = JSON.parse(await res.text());
    if (data.ok === false || data.error) throw new Error(data.error || 'Request failed');
    return data;
  }

  /* ==================== PUBLIC CONFIG & LIVE SCHEDULE ==================== */

  function hydrateCachedConfig() {
    try {
      const raw = localStorage.getItem(STORAGE_CONFIG_CACHE);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.settings) liveSettings = { ...DEFAULT_SETTINGS, ...parsed.settings };
        if (parsed.suggestedUniqueId) suggestedUniqueId = parsed.suggestedUniqueId;
      }
    } catch {
      // ignore
    }
    renderLiveScheduleAndFees();
  }

  async function refreshPublicConfig({ silent = true } = {}) {
    if (!apiUrl) {
      setConnectionPill('missing', 'Not Linked');
      renderLiveScheduleAndFees();
      return;
    }
    setConnectionPill('syncing', 'Syncing');
    try {
      const data = await apiGet({ action: 'getPublicConfig' });
      liveSettings = { ...DEFAULT_SETTINGS, ...(data.settings || {}) };
      if (data.suggestedUniqueId) suggestedUniqueId = data.suggestedUniqueId;
      localStorage.setItem(STORAGE_CONFIG_CACHE, JSON.stringify({ settings: liveSettings, suggestedUniqueId }));
      setConnectionPill('connected', 'Live');
      renderLiveScheduleAndFees();
      if (!silent) showToast('Synced live gym timings & fees.', 'success');
    } catch (err) {
      setConnectionPill('error', 'Offline');
      if (!silent) showToast(`Sync failed: ${err.message}`, 'error');
    }
  }

  function renderLiveScheduleAndFees() {
    const s = liveSettings;
    const status = computeGymOpenStatus(s);

    // Header Open/Closed badge
    const badge = document.getElementById('live-open-badge');
    if (badge) {
      badge.className = status.isOpen
        ? 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
        : 'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border bg-rose-500/15 border-rose-500/35 text-rose-300';
      badge.innerHTML = `<span class="w-1.5 h-1.5 rounded-full ${status.isOpen ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'}"></span><span>${escapeHtml(status.label)}</span>`;
    }

    setText('auth-open-status-line', status.detail);
    setText('auth-morning-timing', s.MorningTiming);
    setText('auth-morning-days', s.MorningDays);
    setText('auth-morning-closed', `${s.MorningClosedDay} Morning Closed`);
    setText('auth-evening-timing', s.EveningTiming);
    setText('auth-evening-days', s.EveningDays);
    setText('auth-evening-closed', `${s.EveningClosedDay} Evening Closed`);

    setText('home-open-summary', `${status.label} · ${status.detail}`);

    const timingsPill = document.getElementById('timings-live-pill');
    if (timingsPill) {
      timingsPill.textContent = status.label;
      timingsPill.className = status.isOpen
        ? 'px-2.5 py-1 rounded-full text-[11px] font-bold border bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
        : 'px-2.5 py-1 rounded-full text-[11px] font-bold border bg-rose-500/15 border-rose-500/35 text-rose-300';
    }
    setText('timings-live-desc', status.detail);
    setText('sched-morning-days', s.MorningDays);
    setText('sched-morning-time', s.MorningTiming);
    setText('sched-morning-closed', `${s.MorningClosedDay} Morning Closed`);
    setText('sched-evening-days', s.EveningDays);
    setText('sched-evening-time', s.EveningTiming);
    setText('sched-evening-closed', `${s.EveningClosedDay} Evening Closed`);

    setText('signup-fee-1m', formatCurrency(s.OneMonthFee));
    setText('signup-fee-3m', formatCurrency(s.ThreeMonthFee));
    setText('sched-fee-1m', formatCurrency(s.OneMonthFee));
    setText('sched-fee-3m', formatCurrency(s.ThreeMonthFee));
    setText('sched-fee-6m', formatCurrency(s.SixMonthFee));
    setText('sched-fee-1y', formatCurrency(s.OneYearFee));

    updateSignupDatePreview();
  }

  function getPlanFee(plan) {
    const s = liveSettings || DEFAULT_SETTINGS;
    if (plan === '3 Months') return Number(s.ThreeMonthFee) || 3000;
    if (plan === '6 Months') return Number(s.SixMonthFee) || 5500;
    if (plan === '1 Year') return Number(s.OneYearFee) || 10000;
    return Number(s.OneMonthFee) || 1200;
  }

  function updateSignupDatePreview() {
    const preview = document.getElementById('signup-dates-preview');
    if (!preview) return;
    const checked = document.querySelector('input[name="signup-plan"]:checked');
    const plan = checked ? checked.value : '1 Month';
    const days = plan === '3 Months' ? 90 : 30;
    const fee = getPlanFee(plan);
    preview.textContent = `Selected Plan: ${plan} (${formatCurrency(fee)} · ${days} Days) — Validity starts after Gagan approves your payment at reception.`;
  }

  /* ==================== AUTH GATE TABS & HANDLERS ==================== */

  function switchAuthTab(tab) {
    const tabs = ['login', 'otp', 'signup'];
    tabs.forEach((t) => {
      document.getElementById(`panel-${t}`)?.classList.toggle('hidden', t !== tab);
      const btn = document.getElementById(`auth-tab-${t}`);
      if (btn) {
        btn.className =
          t === tab
            ? 'py-2.5 px-2 rounded-xl text-xs font-bold transition bg-emerald-500 text-slate-950 shadow'
            : 'py-2.5 px-2 rounded-xl text-xs font-bold transition text-slate-300 hover:text-white';
      }
    });
  }

  function enterDashboard(token, dashboardPayload) {
    sessionToken = token;
    currentDashboard = dashboardPayload;
    localStorage.setItem(STORAGE_TOKEN_KEY, token);
    localStorage.setItem(STORAGE_DASH_CACHE, JSON.stringify(dashboardPayload));
    if (dashboardPayload.settings) {
      liveSettings = { ...DEFAULT_SETTINGS, ...dashboardPayload.settings };
    }
    showLoggedInShell(true);
    renderDashboard();
    renderLiveScheduleAndFees();
  }

  function showLoggedInShell(isLoggedIn) {
    document.getElementById('auth-gate')?.classList.toggle('hidden', isLoggedIn);
    document.getElementById('member-dashboard')?.classList.toggle('hidden', !isLoggedIn);
    document.getElementById('member-bottom-nav')?.classList.toggle('hidden', !isLoggedIn);
    document.getElementById('btn-header-logout')?.classList.toggle('hidden', !isLoggedIn);
  }

  async function handleLoginSubmit(e) {
    e.preventDefault();
    const identifier = document.getElementById('login-identifier')?.value.trim();
    const password = document.getElementById('login-password')?.value.trim();
    if (!identifier || !password) {
      showToast('Enter your Unique ID / Phone / Email and Password.', 'warning');
      return;
    }

    const btn = document.getElementById('btn-submit-login');
    const spin = document.getElementById('login-spinner');
    if (btn) btn.disabled = true;
    spin?.classList.remove('hidden');

    try {
      const res = await apiPost({ action: 'memberLogin', identifier, password });
      const pendingState =
        Boolean(res.isPending) ||
        Boolean(res.dashboard?.isPending) ||
        String(res.dashboard?.member?.effectiveStatus || res.dashboard?.member?.status || '').toLowerCase() === 'pending';
      if (pendingState) {
        showToast("Your registration is waiting for Gagan's approval at Unique Gym reception.", 'warning');
      } else {
        showToast(`Welcome back, ${res.dashboard?.member?.name || 'Member'}!`, 'success');
      }
      enterDashboard(res.token, res.dashboard);
    } catch (err) {
      showToast(err.message || 'Login failed.', 'error');
    } finally {
      if (btn) btn.disabled = false;
      spin?.classList.add('hidden');
    }
  }

  async function handleRequestOtpSubmit(e) {
    e.preventDefault();
    const identifier = document.getElementById('otp-identifier')?.value.trim();
    if (!identifier) {
      showToast('Enter your registered phone, email, or Unique ID.', 'warning');
      return;
    }

    const btn = document.getElementById('btn-request-otp');
    const spin = document.getElementById('otp-req-spinner');
    if (btn) btn.disabled = true;
    spin?.classList.remove('hidden');

    try {
      const res = await apiPost({ action: 'requestOtp', identifier, purpose: 'login' });
      const verifyForm = document.getElementById('form-verify-otp');
      const sentBanner = document.getElementById('otp-sent-banner');
      verifyForm?.classList.remove('hidden');
      if (sentBanner) {
        const channelList = (res.channelsSent || []).map((c) => c.toUpperCase()).join(' + ');
        sentBanner.innerHTML = `<strong>OTP Sent (${escapeHtml(channelList || 'EMAIL')})</strong><br/>${escapeHtml(res.message)}`;
      }
      startOtpCountdown(res.expiresInSeconds || 300);
      showToast(res.message || '6-digit OTP sent!', 'success');
      document.getElementById('otp-code-input')?.focus();
    } catch (err) {
      showToast(err.message || 'Could not send OTP.', 'error');
    } finally {
      if (btn) btn.disabled = false;
      spin?.classList.add('hidden');
    }
  }

  function startOtpCountdown(seconds) {
    if (otpCountdownTimer) clearInterval(otpCountdownTimer);
    let remaining = seconds;
    const el = document.getElementById('otp-countdown');
    const tick = () => {
      if (!el) return;
      const m = String(Math.floor(remaining / 60)).padStart(2, '0');
      const s = String(remaining % 60).padStart(2, '0');
      el.textContent = `${m}:${s}`;
      if (remaining <= 0) {
        clearInterval(otpCountdownTimer);
        el.textContent = 'Expired';
      }
      remaining--;
    };
    tick();
    otpCountdownTimer = setInterval(tick, 1000);
  }

  async function handleVerifyOtpSubmit(e) {
    e.preventDefault();
    const identifier = document.getElementById('otp-identifier')?.value.trim();
    const otp = document.getElementById('otp-code-input')?.value.replace(/\D/g, '').trim();
    const newPassword = document.getElementById('otp-new-password')?.value.trim();

    if (otp.length !== 6) {
      showToast('Enter the 6-digit OTP code.', 'warning');
      return;
    }

    const btn = document.getElementById('btn-verify-otp');
    const spin = document.getElementById('otp-verify-spinner');
    if (btn) btn.disabled = true;
    spin?.classList.remove('hidden');

    try {
      const res = await apiPost({ action: 'verifyOtp', identifier, otp, newPassword });
      if (otpCountdownTimer) clearInterval(otpCountdownTimer);
      const pendingState =
        Boolean(res.isPending) ||
        Boolean(res.dashboard?.isPending) ||
        String(res.dashboard?.member?.effectiveStatus || res.dashboard?.member?.status || '').toLowerCase() === 'pending';
      if (pendingState) {
        showToast("OTP Verified! Your registration is awaiting Gagan's approval at reception.", 'warning');
      } else {
        showToast('OTP Verified! Loading your dashboard...', 'success');
      }
      enterDashboard(res.token, res.dashboard);
    } catch (err) {
      showToast(err.message || 'Invalid OTP.', 'error');
    } finally {
      if (btn) btn.disabled = false;
      spin?.classList.add('hidden');
    }
  }

  function triggerLiveUniqueIdCheck() {
    const input = document.getElementById('signup-unique-id');
    const statusEl = document.getElementById('signup-id-status');
    if (!input || !statusEl) return;

    const raw = input.value.trim().toUpperCase().replace(/\s+/g, '-');
    if (!raw) {
      statusEl.textContent = `Suggested ID: ${suggestedUniqueId} (or type a custom ID like UG-RAHUL)`;
      statusEl.className = 'text-[11px] text-slate-400 mt-1';
      return;
    }
    if (!/^[A-Z0-9][A-Z0-9_-]{2,23}$/.test(raw)) {
      statusEl.textContent = 'Use 3–24 letters, numbers, hyphens, or underscores.';
      statusEl.className = 'text-[11px] text-amber-300 mt-1';
      lastCheckedUniqueId = { id: raw, available: false };
      return;
    }

    statusEl.textContent = 'Checking availability...';
    statusEl.className = 'text-[11px] text-sky-300 mt-1';

    if (idCheckDebounce) clearTimeout(idCheckDebounce);
    idCheckDebounce = setTimeout(async () => {
      if (!apiUrl) return;
      try {
        const res = await apiGet({ action: 'checkUniqueId', uniqueId: raw });
        if (res.suggestedId) suggestedUniqueId = res.suggestedId;
        lastCheckedUniqueId = { id: raw, available: Boolean(res.available) };
        statusEl.textContent = res.message;
        statusEl.className = res.available
          ? 'text-[11px] text-emerald-400 font-medium mt-1'
          : 'text-[11px] text-rose-400 font-medium mt-1';
      } catch {
        statusEl.textContent = 'Will verify availability on submit.';
        statusEl.className = 'text-[11px] text-slate-400 mt-1';
      }
    }, 280);
  }

  async function handleSignupSubmit(e) {
    e.preventDefault();
    const errBox = document.getElementById('signup-error-box');
    if (errBox) {
      errBox.classList.add('hidden');
      errBox.textContent = '';
    }

    const name = document.getElementById('signup-name')?.value.trim();
    const uniqueId = document.getElementById('signup-unique-id')?.value.trim().toUpperCase();
    const phone = document.getElementById('signup-phone')?.value.trim();
    const email = document.getElementById('signup-email')?.value.trim();
    const password = document.getElementById('signup-password')?.value.trim();
    const confirmPassword = document.getElementById('signup-confirm-password')?.value.trim();
    const checked = document.querySelector('input[name="signup-plan"]:checked');
    const plan = checked ? checked.value : '1 Month';

    const digits = phone.replace(/\D/g, '');
    if (!name || digits.length < 10) {
      showToast('Enter your full name and a valid 10-digit phone number.', 'warning');
      return;
    }
    if (!email || !email.includes('@')) {
      showToast('Enter a valid email address for OTP & renewal notices.', 'warning');
      return;
    }
    if (!uniqueId || !/^[A-Z0-9][A-Z0-9_-]{2,23}$/.test(uniqueId)) {
      showToast('Enter a valid Unique Member ID (3–24 characters, e.g. UG-RAHUL).', 'warning');
      return;
    }
    if (lastCheckedUniqueId.id === uniqueId && !lastCheckedUniqueId.available) {
      showToast('That Unique Member ID is already taken. Choose another one.', 'error');
      return;
    }
    if (password.length < 4) {
      showToast('Password must be at least 4 characters.', 'warning');
      return;
    }
    if (password !== confirmPassword) {
      showToast('Passwords do not match.', 'warning');
      return;
    }

    const btn = document.getElementById('btn-submit-signup');
    const spin = document.getElementById('signup-spinner');
    if (btn) btn.disabled = true;
    spin?.classList.remove('hidden');

    try {
      const res = await apiPost({
        action: 'registerNewMember',
        name,
        uniqueId,
        phone,
        email,
        password,
        plan,
      });

      const createdId = res.uniqueId || uniqueId;
      const createdPlan = res.plan || plan;
      setText('signup-created-name', res.name || name);
      setText('signup-created-id', createdId);
      setText('signup-created-plan', `${createdPlan} (${formatCurrency(getPlanFee(createdPlan))})`);
      setText(
        'signup-success-message',
        res.message ||
          'Registration submitted for approval! Please complete payment at Unique Gym reception so Gagan can approve and activate your account.'
      );
      document.getElementById('form-member-signup')?.classList.add('hidden');
      document.getElementById('signup-success-box')?.classList.remove('hidden');
      showToast('Registration submitted for approval! Complete payment at Unique Gym reception.', 'success');
      // Pre-fill login input with newly created ID so member can check approval status
      const loginIdInput = document.getElementById('login-identifier');
      if (loginIdInput) loginIdInput.value = createdId;
      refreshPublicConfig({ silent: true });
    } catch (err) {
      if (errBox) {
        errBox.textContent = err.message || 'Registration failed.';
        errBox.classList.remove('hidden');
      }
      showToast(err.message || 'Registration failed.', 'error');
    } finally {
      if (btn) btn.disabled = false;
      spin?.classList.add('hidden');
    }
  }

  /* ==================== MEMBER DASHBOARD ==================== */

  async function refreshMemberDashboard({ silent = true } = {}) {
    if (!apiUrl || !sessionToken) return;

    const skel = document.getElementById('dash-skeleton');
    if (!currentDashboard) skel?.classList.remove('hidden');
    setConnectionPill('syncing', 'Syncing');

    try {
      const wasPending = isCurrentMemberPending();
      const data = await apiPost({ action: 'getMemberDashboard', token: sessionToken });
      currentDashboard = data;
      localStorage.setItem(STORAGE_DASH_CACHE, JSON.stringify(data));
      if (data.settings) {
        liveSettings = { ...DEFAULT_SETTINGS, ...data.settings };
      }
      setConnectionPill('connected', 'Live');
      skel?.classList.add('hidden');
      renderDashboard();
      renderLiveScheduleAndFees();
      if (wasPending && !isCurrentMemberPending()) {
        showToast('Your membership has been approved and activated!', 'success');
      } else if (!silent) {
        showToast(
          isCurrentMemberPending()
            ? 'Still awaiting Gagan\'s approval at Unique Gym reception.'
            : 'Dashboard refreshed!',
          isCurrentMemberPending() ? 'info' : 'success'
        );
      }
    } catch (err) {
      skel?.classList.add('hidden');
      if (/session|unauthorized|expired/i.test(err.message)) {
        clearSession(false);
        showToast('Session expired. Please login again.', 'warning');
      } else {
        setConnectionPill('error', 'Offline');
        if (!silent) showToast(`Refresh failed: ${err.message}`, 'error');
      }
    }
  }

  function isCurrentMemberPending() {
    if (!currentDashboard || !currentDashboard.member) return false;
    const m = currentDashboard.member;
    return (
      Boolean(currentDashboard.isPending) ||
      String(m.effectiveStatus || m.status || '').trim().toLowerCase() === 'pending'
    );
  }

  function renderDashboard() {
    if (!currentDashboard || !currentDashboard.member) return;
    const m = currentDashboard.member;
    const payments = currentDashboard.payments || [];
    const notifications = currentDashboard.notifications || [];

    const effStatus = m.effectiveStatus || m.status || 'Active';
    const isPending = isCurrentMemberPending();

    const pendingCard = document.getElementById('pending-approval-card');
    const activeSections = document.getElementById('active-member-sections');
    const navPayments = document.getElementById('nav-tab-payments');
    const navInbox = document.getElementById('nav-tab-inbox');
    const navGrid = document.getElementById('member-bottom-nav-grid');

    if (isPending) {
      pendingCard?.classList.remove('hidden');
      activeSections?.classList.add('hidden');
      navPayments?.classList.add('hidden');
      navInbox?.classList.add('hidden');
      if (navGrid) {
        navGrid.classList.remove('grid-cols-4');
        navGrid.classList.add('grid-cols-2');
      }

      setText('pending-card-name', m.name || 'Member');
      setText('pending-card-contact', `${m.phone || ''}${m.email ? ' · ' + m.email : ''}`);
      setText('pending-card-unique-id', m.uniqueId || m.memberId || '—');
      setText('pending-card-plan', m.plan || '1 Month');
      setText('pending-card-fee', formatCurrency(getPlanFee(m.plan || '1 Month')));
      setText('pending-card-date', formatDisplayDate(m.submittedAt || m.joinDate || getTodayISO()));

      // Ensure pending user is never shown Payments or Inbox tabs
      if (activeDashTab === 'payments' || activeDashTab === 'inbox') {
        switchDashTab('home');
      }
      const payList = document.getElementById('member-payments-list');
      if (payList) payList.innerHTML = '';
      setText('payments-total-paid', formatCurrency(0));
      return;
    }

    pendingCard?.classList.add('hidden');
    activeSections?.classList.remove('hidden');
    navPayments?.classList.remove('hidden');
    navInbox?.classList.remove('hidden');
    if (navGrid) {
      navGrid.classList.remove('grid-cols-2');
      navGrid.classList.add('grid-cols-4');
    }

    const daysLeft = m.daysLeft !== undefined && m.daysLeft !== null ? Number(m.daysLeft) : daysBetween(getTodayISO(), m.expiryDate);
    const isExpiringSoon = effStatus === 'Active' && daysLeft !== null && daysLeft >= 0 && daysLeft <= 5;
    const displayBadge = isExpiringSoon ? 'Expiring Soon' : effStatus;

    setText('card-unique-id', m.uniqueId || m.memberId);
    setText('card-member-name', m.name);
    setText('card-member-contact', `${m.phone || ''}${m.email ? ' · ' + m.email : ''}`);
    setText('card-plan-name', m.plan || '1 Month');
    setText('card-expiry-date', formatDisplayDate(m.expiryDate));

    const badgeEl = document.getElementById('card-status-badge');
    if (badgeEl) {
      const map = {
        Active: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
        'Expiring Soon': 'bg-amber-500/15 text-amber-300 border-amber-500/40',
        Pending: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
        Expired: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
        Inactive: 'bg-slate-700/60 text-slate-300 border-slate-600',
      };
      badgeEl.textContent = displayBadge;
      badgeEl.className = `shrink-0 px-3 py-1 rounded-full text-xs font-bold border ${map[displayBadge] || map.Inactive}`;
    }

    // Validity progress tracker
    setText('tracker-start-date', formatDisplayDate(m.joinDate));
    setText('tracker-end-date', formatDisplayDate(m.expiryDate));
    const totalDays = Math.max(daysBetween(m.joinDate, m.expiryDate) || 30, 1);
    const remainingClamped = Math.max(0, Math.min(totalDays, daysLeft ?? 0));
    const pct = effStatus === 'Expired' ? 0 : Math.round((remainingClamped / totalDays) * 100);

    const bar = document.getElementById('tracker-progress-bar');
    const pill = document.getElementById('tracker-days-pill');
    if (bar) {
      bar.style.width = `${pct}%`;
      bar.className =
        effStatus === 'Expired'
          ? 'h-full rounded-full bg-rose-500 transition-all duration-500'
          : isExpiringSoon
          ? 'h-full rounded-full bg-gradient-to-r from-amber-500 to-orange-400 transition-all duration-500'
          : 'h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-500';
    }
    if (pill) {
      if (effStatus === 'Pending') {
        pill.textContent = 'Awaiting Activation';
        pill.className = 'text-xs font-extrabold text-sky-300';
      } else if (effStatus === 'Expired') {
        pill.textContent = daysLeft !== null ? `Expired ${Math.abs(daysLeft)}d ago` : 'Expired';
        pill.className = 'text-xs font-extrabold text-rose-400';
      } else if (daysLeft === 0) {
        pill.textContent = 'Expires Today';
        pill.className = 'text-xs font-extrabold text-amber-300';
      } else {
        pill.textContent = `${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} left`;
        pill.className = isExpiringSoon ? 'text-xs font-extrabold text-amber-300' : 'text-xs font-extrabold text-emerald-300';
      }
    }

    // Owner-Only Renewal Alert Banner (strictly no self-renewal button)
    const alertBox = document.getElementById('dash-renewal-alert');
    const alertTitle = document.getElementById('dash-renewal-alert-title');
    const alertMsg = document.getElementById('dash-renewal-alert-msg');
    if (alertBox && alertTitle && alertMsg) {
      if (effStatus === 'Expired') {
        alertBox.className = 'rounded-2xl p-4 border bg-rose-500/10 border-rose-500/40 text-rose-100 space-y-1';
        alertTitle.textContent = 'Membership Expired';
        alertTitle.className = 'text-xs font-bold uppercase tracking-wider text-rose-300';
        alertMsg.textContent =
          'Your membership has expired. Please contact Gagan at Unique Gym reception to renew.';
      } else if (isExpiringSoon) {
        alertBox.className = 'rounded-2xl p-4 border bg-amber-500/10 border-amber-500/40 text-amber-100 space-y-1';
        alertTitle.textContent = 'Membership Expiring Soon';
        alertTitle.className = 'text-xs font-bold uppercase tracking-wider text-amber-300';
        alertMsg.textContent =
          'Your membership is expiring soon. Please contact Gagan at Unique Gym reception to renew.';
      } else if (effStatus === 'Pending') {
        alertBox.className = 'rounded-2xl p-4 border bg-sky-500/10 border-sky-500/40 text-sky-100 space-y-1';
        alertTitle.textContent = 'Activation Pending';
        alertTitle.className = 'text-xs font-bold uppercase tracking-wider text-sky-300';
        alertMsg.textContent =
          'Your account is created! Please meet Gagan at Unique Gym reception to activate your membership.';
      } else {
        alertBox.className = 'hidden';
      }
    }

    // Prominent Latest Renewal / Notification Banner on Home
    const unreadNotifs = notifications.filter((n) => String(n.read).toLowerCase() !== 'true');
    const navDot = document.getElementById('nav-inbox-dot');
    navDot?.classList.toggle('hidden', unreadNotifs.length === 0);

    const latestBannerNotif = unreadNotifs[0] || (notifications[0] && notifications[0].type === 'renewal' ? notifications[0] : null);
    const notifBanner = document.getElementById('dash-notif-banner');
    if (notifBanner) {
      if (latestBannerNotif) {
        notifBanner.classList.remove('hidden');
        setText('dash-notif-banner-title', latestBannerNotif.title || 'Unique Gym Update');
        setText('dash-notif-banner-msg', latestBannerNotif.message);
      } else {
        notifBanner.classList.add('hidden');
      }
    }

    // Payments List
    const totalPaid = payments.reduce((sum, p) => sum + (Number(p.amount) || 0), 0);
    setText('payments-total-paid', formatCurrency(totalPaid));
    const payList = document.getElementById('member-payments-list');
    if (payList) {
      if (payments.length === 0) {
        payList.innerHTML = `
          <div class="glass-card rounded-2xl p-6 text-center text-xs text-slate-400">
            No payment receipts recorded yet. Payments logged by Gagan at reception will appear here.
          </div>`;
      } else {
        payList.innerHTML = payments
          .map(
            (p) => `
          <div class="glass-card rounded-2xl p-4 flex items-start justify-between gap-3">
            <div class="min-w-0">
              <div class="flex items-center gap-2">
                <span class="text-sm font-bold text-white">${escapeHtml(p.plan || m.plan || 'Membership')}</span>
                <span class="px-2 py-0.5 rounded-md text-[10px] font-semibold bg-slate-800 border border-white/10 text-slate-300">${escapeHtml(p.method || 'Cash')}</span>
              </div>
              <p class="text-xs text-slate-400 mt-1">${formatDisplayDate(p.paymentDate)} · Ref: <span class="font-mono text-slate-300">${escapeHtml(p.paymentId)}</span></p>
              ${p.notes ? `<p class="text-[11px] text-slate-400 mt-1">${escapeHtml(p.notes)}</p>` : ''}
            </div>
            <div class="text-base font-extrabold text-emerald-400 shrink-0">${formatCurrency(p.amount)}</div>
          </div>`
          )
          .join('');
      }
    }

    // Inbox List
    const inboxList = document.getElementById('member-inbox-list');
    if (inboxList) {
      if (notifications.length === 0) {
        inboxList.innerHTML = `
          <div class="glass-card rounded-2xl p-6 text-center text-xs text-slate-400">
            No notifications yet. Renewal confirmations &amp; gym updates will show up here.
          </div>`;
      } else {
        inboxList.innerHTML = notifications
          .map((n) => {
            const isUnread = String(n.read).toLowerCase() !== 'true';
            const borderCls =
              n.type === 'renewal'
                ? 'border-emerald-500/40'
                : n.type === 'reminder'
                ? 'border-amber-500/35'
                : 'border-white/10';
            return `
              <div class="glass-card rounded-2xl p-4 ${borderCls} space-y-1.5">
                <div class="flex items-center justify-between gap-2">
                  <div class="flex items-center gap-2">
                    ${isUnread ? '<span class="w-2 h-2 rounded-full bg-emerald-400"></span>' : ''}
                    <span class="text-xs font-bold text-white">${escapeHtml(n.title || 'Update')}</span>
                  </div>
                  <span class="text-[10px] text-slate-400">${formatDisplayDate(n.createdAt)}</span>
                </div>
                <p class="text-xs text-slate-300 leading-relaxed">${escapeHtml(n.message)}</p>
              </div>`;
          })
          .join('');
      }
    }
  }

  function switchDashTab(tab) {
    if (isCurrentMemberPending() && (tab === 'payments' || tab === 'inbox')) {
      tab = 'home';
    }
    activeDashTab = tab;
    ['home', 'payments', 'inbox', 'timings'].forEach((t) => {
      document.getElementById(`dash-tab-${t}`)?.classList.toggle('hidden', t !== tab);
    });
    document.querySelectorAll('.dash-nav-btn').forEach((btn) => {
      const btnTab = btn.getAttribute('data-dash-tab');
      const hiddenWhilePending = isCurrentMemberPending() && (btnTab === 'payments' || btnTab === 'inbox');
      const active = btnTab === tab;
      btn.className = `${hiddenWhilePending ? 'hidden ' : ''}dash-nav-btn relative flex flex-col items-center justify-center py-1.5 rounded-xl text-[11px] font-semibold ${
        active ? 'text-emerald-400 bg-emerald-500/10' : 'text-slate-400 hover:text-slate-200'
      } transition`;
    });
  }

  async function markAllNotificationsRead() {
    if (!sessionToken) return;
    try {
      await apiPost({ action: 'markNotificationsRead', token: sessionToken });
      if (currentDashboard && Array.isArray(currentDashboard.notifications)) {
        currentDashboard.notifications.forEach((n) => {
          n.read = 'true';
        });
        localStorage.setItem(STORAGE_DASH_CACHE, JSON.stringify(currentDashboard));
        renderDashboard();
      }
      showToast('All notifications marked as read.', 'success');
    } catch {
      // silent
    }
  }

  async function clearSession(notifyServer = true) {
    const oldToken = sessionToken;
    sessionToken = '';
    currentDashboard = null;
    localStorage.removeItem(STORAGE_TOKEN_KEY);
    localStorage.removeItem(STORAGE_DASH_CACHE);
    showLoggedInShell(false);
    switchAuthTab('login');
    if (notifyServer && oldToken && apiUrl) {
      try {
        await apiPost({ action: 'memberLogout', token: oldToken });
      } catch {
        // ignore
      }
    }
  }

  /* ==================== PWA INSTALL & IN-APP AUTO-UPDATE ==================== */

  function showUpdateBanner(newVersion) {
    const banner = document.getElementById('update-banner');
    const text = document.getElementById('update-banner-text');
    if (text) {
      text.textContent = newVersion
        ? `New Update Available (v${newVersion}) — Tap to refresh!`
        : 'New Update Available — Update Now!';
    }
    banner?.classList.remove('hidden');
  }

  async function checkRemoteVersion() {
    try {
      const res = await fetch(`../version.json?t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.version && compareVersions(data.version, APP_VERSION) > 0) {
        showUpdateBanner(data.version);
      }
    } catch {
      // ignore offline
    }
  }

  function setupPwaAndUpdates() {
    const banner = document.getElementById('install-banner');
    const bannerSub = document.getElementById('install-banner-sub');
    const installBtn = document.getElementById('btn-install-app');
    const iosModal = document.getElementById('modal-ios-guide');

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    if (!isStandalone) {
      const isIOS = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
      if (isIOS && banner) {
        banner.classList.remove('hidden');
        if (bannerSub) bannerSub.textContent = 'Add Unique Gym to your iPhone Home Screen.';
      }

      window.addEventListener('beforeinstallprompt', (e) => {
        e.preventDefault();
        deferredInstallPrompt = e;
        banner?.classList.remove('hidden');
      });

      installBtn?.addEventListener('click', async () => {
        if (deferredInstallPrompt) {
          deferredInstallPrompt.prompt();
          const choice = await deferredInstallPrompt.userChoice;
          if (choice?.outcome === 'accepted') banner?.classList.add('hidden');
          deferredInstallPrompt = null;
        } else if (isIOS && iosModal) {
          iosModal.classList.remove('hidden');
          iosModal.classList.add('flex');
        } else {
          showToast('Use your browser menu → "Install app" or "Add to Home Screen".', 'info');
        }
      });

      const closeIos = () => {
        iosModal?.classList.add('hidden');
        iosModal?.classList.remove('flex');
      };
      document.getElementById('btn-close-ios-guide')?.addEventListener('click', closeIos);
      document.getElementById('btn-ios-got-it')?.addEventListener('click', closeIos);
    }

    if ('serviceWorker' in navigator) {
      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (refreshing) return;
        refreshing = true;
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
            const newWorker = reg.installing;
            if (!newWorker) return;
            newWorker.addEventListener('statechange', () => {
              if (newWorker.state === 'installed' && navigator.serviceWorker.controller) {
                waitingSw = newWorker;
                showUpdateBanner('');
              }
            });
          });
          setInterval(() => reg.update().catch(() => {}), 30 * 60 * 1000);
        })
        .catch(() => {});
    }

    document.getElementById('btn-apply-update')?.addEventListener('click', async () => {
      try {
        if ('caches' in window) {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        }
        if (waitingSw) {
          waitingSw.postMessage({ type: 'SKIP_WAITING' });
        } else {
          window.location.reload();
        }
      } catch {
        window.location.reload();
      }
    });

    checkRemoteVersion();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        checkRemoteVersion();
        renderLiveScheduleAndFees();
      }
    });
  }

  /* ==================== INIT ==================== */

  document.addEventListener('DOMContentLoaded', () => {
    initApiFromUrlOrStorage();
    hydrateCachedConfig();
    setupPwaAndUpdates();

    // Auth tab buttons
    document.getElementById('auth-tab-login')?.addEventListener('click', () => switchAuthTab('login'));
    document.getElementById('auth-tab-otp')?.addEventListener('click', () => switchAuthTab('otp'));
    document.getElementById('auth-tab-signup')?.addEventListener('click', () => switchAuthTab('signup'));
    document.getElementById('btn-goto-otp')?.addEventListener('click', () => switchAuthTab('otp'));
    document.getElementById('btn-goto-signup')?.addEventListener('click', () => switchAuthTab('signup'));
    document.getElementById('btn-auth-refresh')?.addEventListener('click', () => refreshPublicConfig({ silent: false }));

    // Forms
    document.getElementById('form-member-login')?.addEventListener('submit', handleLoginSubmit);
    document.getElementById('form-request-otp')?.addEventListener('submit', handleRequestOtpSubmit);
    document.getElementById('form-verify-otp')?.addEventListener('submit', handleVerifyOtpSubmit);
    document.getElementById('form-member-signup')?.addEventListener('submit', handleSignupSubmit);

    // Signup live Unique ID check & auto-suggest
    document.getElementById('signup-unique-id')?.addEventListener('input', triggerLiveUniqueIdCheck);
    document.getElementById('btn-suggest-id')?.addEventListener('click', () => {
      const inp = document.getElementById('signup-unique-id');
      if (inp) {
        inp.value = suggestedUniqueId;
        triggerLiveUniqueIdCheck();
      }
    });
    document.querySelectorAll('input[name="signup-plan"]').forEach((r) => {
      r.addEventListener('change', updateSignupDatePreview);
    });
    document.getElementById('btn-signup-goto-login')?.addEventListener('click', () => {
      document.getElementById('form-member-signup')?.reset();
      document.getElementById('form-member-signup')?.classList.remove('hidden');
      document.getElementById('signup-success-box')?.classList.add('hidden');
      switchAuthTab('login');
    });
    document.getElementById('btn-signup-another')?.addEventListener('click', () => {
      document.getElementById('form-member-signup')?.reset();
      document.getElementById('form-member-signup')?.classList.remove('hidden');
      document.getElementById('signup-success-box')?.classList.add('hidden');
      updateSignupDatePreview();
    });

    // Dashboard controls
    document.querySelectorAll('.dash-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchDashTab(btn.getAttribute('data-dash-tab')));
    });
    document.getElementById('btn-open-inbox-from-banner')?.addEventListener('click', () => switchDashTab('inbox'));
    document.getElementById('btn-dash-refresh')?.addEventListener('click', () => refreshMemberDashboard({ silent: false }));
    document.getElementById('btn-pending-refresh')?.addEventListener('click', () => refreshMemberDashboard({ silent: false }));
    document.getElementById('btn-pending-logout')?.addEventListener('click', () => {
      clearSession(true);
      showToast('Signed out.', 'info');
    });
    document.getElementById('btn-mark-notifs-read')?.addEventListener('click', markAllNotificationsRead);
    document.getElementById('btn-header-logout')?.addEventListener('click', () => {
      clearSession(true);
      showToast('Signed out.', 'info');
    });
    document.getElementById('btn-logout-full')?.addEventListener('click', () => {
      clearSession(true);
      showToast('Signed out.', 'info');
    });

    // Manual API link
    document.getElementById('form-manual-api')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const resolved = resolveApiUrl(document.getElementById('manual-api-input')?.value);
      if (!resolved) {
        showToast('Enter a valid Apps Script Deployment ID or /exec URL.', 'error');
        return;
      }
      apiUrl = resolved;
      localStorage.setItem(STORAGE_API_KEY, resolved);
      document.getElementById('api-missing-banner')?.classList.add('hidden');
      await refreshPublicConfig({ silent: false });
    });

    // Stale-while-revalidate instant restore if already logged in
    if (sessionToken) {
      showLoggedInShell(true);
      try {
        const cached = localStorage.getItem(STORAGE_DASH_CACHE);
        if (cached) {
          currentDashboard = JSON.parse(cached);
          if (currentDashboard.settings) {
            liveSettings = { ...DEFAULT_SETTINGS, ...currentDashboard.settings };
          }
          renderDashboard();
          renderLiveScheduleAndFees();
        }
      } catch {
        // ignore
      }
      refreshMemberDashboard({ silent: true });
    } else {
      showLoggedInShell(false);
      refreshPublicConfig({ silent: true });
    }

    // Keep IST Open/Closed indicator fresh every minute
    setInterval(renderLiveScheduleAndFees, 60000);
  });
})();
