(() => {
  const STORAGE_API_KEY = 'unique_gym_member_api_url';
  const DEFAULT_SETTINGS = {
    OneMonthFee: 1200,
    ThreeMonthFee: 3000,
    MorningTiming: '5:30 AM - 10:30 AM',
    EveningTiming: '4:30 PM - 10:00 PM',
  };

  let apiUrl = '';
  let liveSettings = { ...DEFAULT_SETTINGS };
  let liveMembers = [];
  let deferredInstallPrompt = null;

  /* ---------- Utilities ---------- */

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
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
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

  function daysUntil(dateIso) {
    const norm = normalizeDateISO(dateIso);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(norm)) return null;
    const [ty, tm, td] = getTodayISO().split('-').map(Number);
    const [ey, em, ed] = norm.split('-').map(Number);
    return Math.round((Date.UTC(ey, em - 1, ed) - Date.UTC(ty, tm - 1, td)) / 86400000);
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

  function normalizePlan(plan) {
    const raw = String(plan || '').trim().toLowerCase();
    return raw.includes('3') || raw === 'quarterly' ? '3 Months' : '1 Month';
  }

  function pick(obj, ...keys) {
    if (!obj || typeof obj !== 'object') return undefined;
    for (const k of keys) {
      if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') return obj[k];
    }
    return undefined;
  }

  function normalizePhoneDigits(phone) {
    const d = String(phone || '').replace(/\D/g, '');
    return d.length >= 10 ? d.slice(-10) : d;
  }

  function getEffectiveStatus(member) {
    const raw = String(member.status || 'Active').trim().toLowerCase();
    if (raw === 'pending') return 'Pending';
    if (raw === 'inactive') return 'Inactive';
    if (raw === 'expired') return 'Expired';
    const left = daysUntil(member.expiryDate);
    if (left !== null && left < 0) return 'Expired';
    return 'Active';
  }

  function showToast(msg, type = 'info') {
    const container = document.getElementById('pwa-toast-container');
    if (!container) return;
    const colors = {
      success: 'bg-emerald-950/95 border-emerald-500/50 text-emerald-100',
      error: 'bg-rose-950/95 border-rose-500/50 text-rose-100',
      warning: 'bg-amber-950/95 border-amber-500/50 text-amber-100',
      info: 'bg-slate-900/95 border-slate-600 text-slate-100',
    };
    const el = document.createElement('div');
    el.className = `pointer-events-auto px-4 py-3 rounded-xl border text-xs font-medium shadow-xl ${colors[type] || colors.info}`;
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => el.remove(), 4000);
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
    pill.className = `inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border shrink-0 ${pCls}`;
    dot.className = `w-2 h-2 rounded-full ${dCls}`;
    text.textContent = label;
  }

  /* ---------- API & Sync ---------- */

  function initApiFromUrlOrStorage() {
    const params = new URLSearchParams(window.location.search);
    const paramApi = params.get('api');
    if (paramApi) {
      const resolved = resolveApiUrl(paramApi);
      if (resolved) {
        localStorage.setItem(STORAGE_API_KEY, resolved);
        apiUrl = resolved;
        // Clean query param visually while keeping saved value
        try {
          const cleanUrl = `${window.location.pathname}${window.location.hash}`;
          window.history.replaceState({}, document.title, cleanUrl);
        } catch {
          // ignore
        }
      }
    }

    if (!apiUrl) {
      apiUrl = localStorage.getItem(STORAGE_API_KEY) || '';
    }

    const missingBanner = document.getElementById('api-missing-banner');
    if (missingBanner) {
      missingBanner.classList.toggle('hidden', Boolean(apiUrl));
    }
  }

  async function syncGymData({ silent = true } = {}) {
    if (!apiUrl) {
      setConnectionPill('missing', 'Not Linked');
      updateLiveUI();
      return false;
    }

    setConnectionPill('syncing', 'Syncing');
    try {
      const sep = apiUrl.includes('?') ? '&' : '?';
      const res = await fetch(`${apiUrl}${sep}action=getAll`, {
        method: 'GET',
        redirect: 'follow',
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const data = JSON.parse(text);
      if (data.ok === false || data.error) throw new Error(data.error || 'Server error');

      const s = data.settings || {};
      liveSettings = {
        OneMonthFee: Number(pick(s, 'OneMonthFee', 'oneMonthFee', 'MonthlyFee')) || DEFAULT_SETTINGS.OneMonthFee,
        ThreeMonthFee: Number(pick(s, 'ThreeMonthFee', 'threeMonthFee', 'QuarterlyFee')) || DEFAULT_SETTINGS.ThreeMonthFee,
        MorningTiming: String(pick(s, 'MorningTiming', 'morningTiming') || DEFAULT_SETTINGS.MorningTiming).trim(),
        EveningTiming: String(pick(s, 'EveningTiming', 'eveningTiming') || DEFAULT_SETTINGS.EveningTiming).trim(),
      };

      liveMembers = (data.members || []).map((m, i) => ({
        memberId: String(pick(m, 'memberId', 'MemberID', 'id') || `UG-${i + 1}`).trim(),
        name: String(pick(m, 'name', 'Name') || '').trim(),
        phone: String(pick(m, 'phone', 'Phone') || '').trim(),
        email: String(pick(m, 'email', 'Email') || '').trim(),
        plan: normalizePlan(pick(m, 'plan', 'Plan')),
        joinDate: normalizeDateISO(pick(m, 'joinDate', 'JoinDate')),
        expiryDate: normalizeDateISO(pick(m, 'expiryDate', 'ExpiryDate')),
        status: String(pick(m, 'status', 'Status') || 'Active').trim(),
      }));

      setConnectionPill('connected', 'Live');
      updateLiveUI();
      if (!silent) showToast('Updated live fees & gym timings!', 'success');
      return true;
    } catch (err) {
      setConnectionPill('error', 'Offline');
      updateLiveUI();
      if (!silent) showToast(`Sync failed: ${err.message}`, 'error');
      return false;
    }
  }

  function updateLiveUI() {
    const mEl = document.getElementById('pwa-morning-timing');
    const eEl = document.getElementById('pwa-evening-timing');
    const f1 = document.getElementById('signup-fee-1m');
    const f3 = document.getElementById('signup-fee-3m');

    if (mEl) mEl.textContent = liveSettings.MorningTiming;
    if (eEl) eEl.textContent = liveSettings.EveningTiming;
    if (f1) f1.textContent = formatCurrency(liveSettings.OneMonthFee);
    if (f3) f3.textContent = formatCurrency(liveSettings.ThreeMonthFee);

    updateSignupDatePreview();
  }

  function getSelectedSignupPlan() {
    const checked = document.querySelector('input[name="signup-plan"]:checked');
    return checked ? normalizePlan(checked.value) : '1 Month';
  }

  function updateSignupDatePreview() {
    const preview = document.getElementById('signup-dates-preview');
    if (!preview) return;
    const plan = getSelectedSignupPlan();
    const joinDate = getTodayISO();
    const expiryDate = addDays(joinDate, plan === '3 Months' ? 90 : 30);
    const fee = plan === '3 Months' ? liveSettings.ThreeMonthFee : liveSettings.OneMonthFee;
    preview.textContent = `Plan: ${plan} (${formatCurrency(fee)}) · Valid ${formatDisplayDate(joinDate)} → ${formatDisplayDate(expiryDate)}`;
  }

  /* ---------- Tabs ---------- */

  function switchTab(tab) {
    const isSignup = tab === 'signup';
    document.getElementById('tab-signup')?.classList.toggle('hidden', !isSignup);
    document.getElementById('tab-check')?.classList.toggle('hidden', isSignup);

    const btnS = document.getElementById('tab-btn-signup');
    const btnC = document.getElementById('tab-btn-check');
    if (btnS && btnC) {
      btnS.className = isSignup
        ? 'py-2.5 px-3 rounded-xl text-xs font-bold transition bg-emerald-500 text-slate-950 shadow'
        : 'py-2.5 px-3 rounded-xl text-xs font-bold transition text-slate-300 hover:text-white';
      btnC.className = !isSignup
        ? 'py-2.5 px-3 rounded-xl text-xs font-bold transition bg-emerald-500 text-slate-950 shadow'
        : 'py-2.5 px-3 rounded-xl text-xs font-bold transition text-slate-300 hover:text-white';
    }
  }

  /* ---------- Sign-Up Submit ---------- */

  async function handleSignupSubmit(e) {
    e.preventDefault();
    if (!apiUrl) {
      showToast('Please scan the Unique Gym QR code first to connect.', 'error');
      return;
    }

    const name = document.getElementById('signup-name')?.value.trim();
    const phone = document.getElementById('signup-phone')?.value.trim();
    const email = document.getElementById('signup-email')?.value.trim() || '';
    const plan = getSelectedSignupPlan();
    const joinDate = getTodayISO();
    const expiryDate = addDays(joinDate, plan === '3 Months' ? 90 : 30);

    const digits = phone.replace(/\D/g, '');
    if (!name || digits.length < 10) {
      showToast('Please enter your full name and a valid 10-digit phone number.', 'warning');
      return;
    }

    const btn = document.getElementById('btn-submit-signup');
    const spinner = document.getElementById('signup-spinner');
    if (btn) btn.disabled = true;
    spinner?.classList.remove('hidden');

    try {
      const res = await fetch(apiUrl, {
        method: 'POST',
        redirect: 'follow',
        headers: {
          'Content-Type': 'text/plain;charset=utf-8',
        },
        body: JSON.stringify({
          action: 'registerNewMember',
          name,
          phone,
          email,
          plan,
          joinDate,
          expiryDate,
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const data = JSON.parse(text);
      if (data.ok === false || data.error) {
        throw new Error(data.error || 'Could not submit registration.');
      }

      document.getElementById('form-member-signup')?.classList.add('hidden');
      document.getElementById('signup-success-box')?.classList.remove('hidden');
      showToast('Registration submitted! Meet Gagan at Unique Gym reception to activate.', 'success');
      await syncGymData({ silent: true });
    } catch (err) {
      showToast(err.message || 'Registration failed. Please try again.', 'error');
    } finally {
      if (btn) btn.disabled = false;
      spinner?.classList.add('hidden');
    }
  }

  /* ---------- Check Membership ---------- */

  async function handleCheckMembership(e) {
    e.preventDefault();
    const phoneInput = document.getElementById('check-phone')?.value.trim();
    const resultEl = document.getElementById('check-result');
    const btn = document.getElementById('btn-check-status');
    const spinner = document.getElementById('check-spinner');

    const targetDigits = normalizePhoneDigits(phoneInput);
    if (targetDigits.length < 10) {
      showToast('Enter a valid 10-digit registered phone number.', 'warning');
      return;
    }

    if (btn) btn.disabled = true;
    spinner?.classList.remove('hidden');

    try {
      if (apiUrl) {
        await syncGymData({ silent: true });
      }
      const matches = liveMembers.filter((m) => normalizePhoneDigits(m.phone) === targetDigits);
      if (!resultEl) return;
      resultEl.classList.remove('hidden');

      if (matches.length === 0) {
        resultEl.innerHTML = `
          <div class="p-4 rounded-xl bg-rose-500/10 border border-rose-500/35 text-xs text-rose-200 space-y-1">
            <p class="font-bold text-sm">Membership Not Found</p>
            <p>No record found for <strong>${escapeHtml(phoneInput)}</strong>. If you are a new member, switch to "New Member Sign-Up".</p>
          </div>`;
        return;
      }

      // Show most recent matching record
      const member = matches[matches.length - 1];
      const status = getEffectiveStatus(member);
      const left = daysUntil(member.expiryDate);

      const badgeStyles = {
        Active: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
        Pending: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
        Expired: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
        Inactive: 'bg-slate-700/60 text-slate-300 border-slate-600',
      };

      let statusNote = '';
      if (status === 'Pending') {
        statusNote = 'Your registration is pending activation. Meet Gagan at Unique Gym reception.';
      } else if (status === 'Active' && left !== null) {
        statusNote = left === 0 ? 'Your plan expires today. Please renew at reception.' : `${left} days remaining in your current plan.`;
      } else if (status === 'Expired') {
        statusNote = 'Your membership has expired. Visit reception to renew (1 Month or 3 Months).';
      }

      resultEl.innerHTML = `
        <div class="p-4 rounded-2xl bg-slate-950/90 border border-slate-800 space-y-3">
          <div class="flex items-start justify-between gap-2">
            <div>
              <h3 class="text-base font-bold text-white">${escapeHtml(member.name)}</h3>
              <p class="text-xs text-slate-400">${escapeHtml(member.memberId)} · ${escapeHtml(member.phone)}</p>
            </div>
            <span class="px-2.5 py-1 rounded-full text-xs font-bold border ${badgeStyles[status] || badgeStyles.Inactive}">
              ${escapeHtml(status)}
            </span>
          </div>

          ${statusNote ? `<p class="text-xs text-slate-300 bg-slate-900 rounded-xl px-3 py-2 border border-slate-800">${escapeHtml(statusNote)}</p>` : ''}

          <div class="grid grid-cols-2 gap-2.5 text-xs">
            <div class="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
              <div class="text-slate-400">Plan</div>
              <div class="font-bold text-white mt-0.5">${escapeHtml(member.plan)}</div>
            </div>
            <div class="p-2.5 rounded-xl bg-slate-900 border border-slate-800">
              <div class="text-slate-400">Expiry Date</div>
              <div class="font-bold text-emerald-300 mt-0.5">${formatDisplayDate(member.expiryDate)}</div>
            </div>
          </div>

          <div class="pt-2 border-t border-slate-800 space-y-1.5 text-xs">
            <div class="text-[11px] font-bold uppercase tracking-wider text-slate-400">Live Unique Gym Timings</div>
            <div class="flex justify-between text-slate-200">
              <span class="text-slate-400">Morning:</span>
              <span class="font-semibold">${escapeHtml(liveSettings.MorningTiming)}</span>
            </div>
            <div class="flex justify-between text-slate-200">
              <span class="text-slate-400">Evening:</span>
              <span class="font-semibold">${escapeHtml(liveSettings.EveningTiming)}</span>
            </div>
          </div>
        </div>`;
    } finally {
      if (btn) btn.disabled = false;
      spinner?.classList.add('hidden');
    }
  }

  /* ---------- PWA Install Handling (Android + iOS) ---------- */

  function setupPwaInstall() {
    const banner = document.getElementById('install-banner');
    const bannerSub = document.getElementById('install-banner-sub');
    const installBtn = document.getElementById('btn-install-app');
    const iosModal = document.getElementById('modal-ios-guide');

    const isStandalone =
      window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    if (isStandalone) return;

    const isIOS = /iphone|ipad|ipod/i.test(window.navigator.userAgent);
    if (isIOS && banner) {
      banner.classList.remove('hidden');
      if (bannerSub) bannerSub.textContent = 'Add Unique Gym to your iPhone Home Screen.';
    }

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      deferredInstallPrompt = e;
      if (banner) banner.classList.remove('hidden');
      if (bannerSub) bannerSub.textContent = 'Install for quick offline access & status checks.';
    });

    installBtn?.addEventListener('click', async () => {
      if (deferredInstallPrompt) {
        deferredInstallPrompt.prompt();
        const choice = await deferredInstallPrompt.userChoice;
        if (choice?.outcome === 'accepted') {
          banner?.classList.add('hidden');
          showToast('Installing Unique Gym App...', 'success');
        }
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

    window.addEventListener('appinstalled', () => {
      banner?.classList.add('hidden');
      showToast('Unique Gym App installed!', 'success');
    });

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {
        // Ignore registration error on file:// preview
      });
    }
  }

  /* ---------- Init ---------- */

  document.addEventListener('DOMContentLoaded', () => {
    initApiFromUrlOrStorage();
    setupPwaInstall();

    document.getElementById('tab-btn-signup')?.addEventListener('click', () => switchTab('signup'));
    document.getElementById('tab-btn-check')?.addEventListener('click', () => switchTab('check'));
    document.getElementById('btn-pwa-refresh')?.addEventListener('click', () => syncGymData({ silent: false }));

    document.querySelectorAll('input[name="signup-plan"]').forEach((radio) => {
      radio.addEventListener('change', updateSignupDatePreview);
    });

    document.getElementById('form-member-signup')?.addEventListener('submit', handleSignupSubmit);
    document.getElementById('btn-signup-another')?.addEventListener('click', () => {
      document.getElementById('form-member-signup')?.reset();
      document.getElementById('form-member-signup')?.classList.remove('hidden');
      document.getElementById('signup-success-box')?.classList.add('hidden');
      updateSignupDatePreview();
    });

    document.getElementById('form-check-membership')?.addEventListener('submit', handleCheckMembership);

    document.getElementById('form-manual-api')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const raw = document.getElementById('manual-api-input')?.value.trim();
      const resolved = resolveApiUrl(raw);
      if (!resolved) {
        showToast('Enter a valid Apps Script Deployment ID or /exec URL.', 'error');
        return;
      }
      apiUrl = resolved;
      localStorage.setItem(STORAGE_API_KEY, resolved);
      document.getElementById('api-missing-banner')?.classList.add('hidden');
      await syncGymData({ silent: false });
    });

    updateLiveUI();
    syncGymData({ silent: true });
  });
})();
