import { APP_CONFIG } from './config.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatCurrency(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return '₹0';
  return '₹' + num.toLocaleString('en-IN');
}

export function getTodayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getCurrentTime12h() {
  const now = new Date();
  return now.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function normalizeDateISO(value) {
  if (!value) return '';
  const str = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const isoMatch = str.match(/^(\d{4}-\d{2}-\d{2})T/);
  if (isoMatch) return isoMatch[1];

  const d = new Date(str);
  if (Number.isNaN(d.getTime())) return str;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysToISO(dateIso, days) {
  const base = normalizeDateISO(dateIso) || getTodayISO();
  const parts = base.split('-').map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return getTodayISO();
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  dt.setDate(dt.getDate() + Number(days || 0));
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function normalizePlanName(plan) {
  const raw = String(plan || '').trim().toLowerCase();
  if (raw.includes('year') || raw.includes('12') || raw === 'annual') return '1 Year';
  if (raw.includes('6') || raw === 'half-yearly') return '6 Months';
  if (raw.includes('3') || raw === 'quarterly' || raw === '90 days') return '3 Months';
  if (raw.includes('custom')) return 'Custom';
  return '1 Month';
}

export function getPlanDays(plan, customDays = 30) {
  const norm = normalizePlanName(plan);
  if (norm === 'Custom') return Math.max(1, Number(customDays) || 30);
  return (APP_CONFIG.PLANS[norm] && APP_CONFIG.PLANS[norm].days) || 30;
}

export function calculateExpiryDate(joinDateIso, plan, customDays = 30) {
  return addDaysToISO(joinDateIso || getTodayISO(), getPlanDays(plan, customDays));
}

export function getPlanFee(plan, settings) {
  const normalized = normalizePlanName(plan);
  const planMeta = APP_CONFIG.PLANS[normalized] || APP_CONFIG.PLANS['1 Month'];
  const merged = { ...APP_CONFIG.DEFAULT_SETTINGS, ...(settings || {}) };
  return Number(merged[planMeta.feeKey]) || 0;
}

export function daysUntil(dateIso) {
  const norm = normalizeDateISO(dateIso);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(norm)) return null;
  const todayStr = getTodayISO();
  const [ty, tm, td] = todayStr.split('-').map(Number);
  const [ey, em, ed] = norm.split('-').map(Number);
  const todayUtc = Date.UTC(ty, tm - 1, td);
  const expUtc = Date.UTC(ey, em - 1, ed);
  return Math.round((expUtc - todayUtc) / 86400000);
}

export function formatDisplayDate(dateIso) {
  const norm = normalizeDateISO(dateIso);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(norm)) return norm || '—';
  const [y, m, d] = norm.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function getEffectiveStatus(member) {
  const rawStatus = String(member?.status || 'Active').trim();
  const lower = rawStatus.toLowerCase();
  if (lower === 'pending') return 'Pending';
  if (lower === 'inactive') return 'Inactive';
  if (lower === 'expired') return 'Expired';

  const remaining = daysUntil(member?.expiryDate);
  if (remaining !== null && remaining < 0) {
    return 'Expired';
  }
  return 'Active';
}

export function isExpiringWithinDays(member, maxDays = 5) {
  const status = getEffectiveStatus(member);
  if (status !== 'Active') return false;
  const remaining = daysUntil(member.expiryDate);
  return remaining !== null && remaining >= 0 && remaining <= maxDays;
}

export function debounce(fn, delayMs = 150) {
  let timer = null;
  return (...args) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delayMs);
  };
}

export function compareVersions(a, b) {
  const pa = String(a || '0.0.0').split('.').map(Number);
  const pb = String(b || '0.0.0').split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/* ==================== IST LIVE OPEN / CLOSED ==================== */

function parseTimeMin(str) {
  const m = String(str || '').trim().match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!m) return null;
  let h = parseInt(m[1], 10);
  const min = parseInt(m[2], 10);
  if (m[3].toUpperCase() === 'PM' && h !== 12) h += 12;
  if (m[3].toUpperCase() === 'AM' && h === 12) h = 0;
  return h * 60 + min;
}

export function computeGymOpenStatus(settings) {
  const s = { ...APP_CONFIG.DEFAULT_SETTINGS, ...(settings || {}) };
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
    minutes =
      (parseInt(parts.find((p) => p.type === 'hour')?.value || '0', 10) % 24) * 60 +
      parseInt(parts.find((p) => p.type === 'minute')?.value || '0', 10);
  } catch {
    const now = new Date();
    dayName = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][now.getDay()];
    minutes = now.getHours() * 60 + now.getMinutes();
  }

  const mParts = String(s.MorningTiming || '5:30 AM - 10:30 AM').split(/[-–]/);
  const eParts = String(s.EveningTiming || '4:30 PM - 10:00 PM').split(/[-–]/);
  const mS = parseTimeMin(mParts[0]) ?? 330;
  const mE = parseTimeMin(mParts[1]) ?? 630;
  const eS = parseTimeMin(eParts[0]) ?? 990;
  const eE = parseTimeMin(eParts[1]) ?? 1320;

  const dayLow = dayName.toLowerCase();
  const morningOpenDay = dayLow !== String(s.MorningClosedDay || 'Monday').trim().toLowerCase();
  const eveningOpenDay = dayLow !== String(s.EveningClosedDay || 'Sunday').trim().toLowerCase();

  if (morningOpenDay && minutes >= mS && minutes <= mE) {
    return { isOpen: true, label: 'Open Now', detail: `${dayName} Morning (${s.MorningTiming})` };
  }
  if (eveningOpenDay && minutes >= eS && minutes <= eE) {
    return { isOpen: true, label: 'Open Now', detail: `${dayName} Evening (${s.EveningTiming})` };
  }

  let detail = `${dayName} · Currently Closed`;
  if (!morningOpenDay && minutes < eS) {
    detail = `${dayName} Morning Closed · Evening opens at ${s.EveningTiming}`;
  } else if (!eveningOpenDay && minutes > mE) {
    detail = `${dayName} Evening Closed · See weekly schedule`;
  } else if (minutes < mS && morningOpenDay) {
    detail = `Opens Morning: ${s.MorningTiming}`;
  } else if (minutes < eS && eveningOpenDay) {
    detail = `Opens Evening: ${s.EveningTiming}`;
  }
  return { isOpen: false, label: 'Closed Now', detail };
}

/* ==================== WHATSAPP HELPERS ==================== */

export function formatWhatsAppPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length === 10) return `${APP_CONFIG.DEFAULT_COUNTRY_CODE}${digits}`;
  if (digits.length === 11 && digits.startsWith('0')) return `${APP_CONFIG.DEFAULT_COUNTRY_CODE}${digits.slice(1)}`;
  if (digits.length >= 11 && digits.length <= 15) return digits;
  return null;
}

export function buildWhatsAppUrl(phone, message) {
  const formatted = formatWhatsAppPhone(phone);
  if (!formatted) return null;
  return `https://wa.me/${formatted}?text=${encodeURIComponent(String(message || ''))}`;
}

export function buildWhatsAppTemplate(templateType, member, settings) {
  const name = member?.name || 'Member';
  const uid = member?.uniqueId || member?.memberId || '';
  const plan = normalizePlanName(member?.plan);
  const fee = getPlanFee(plan, settings);
  const expiryDate = member?.expiryDate ? formatDisplayDate(member.expiryDate) : 'N/A';
  const merged = { ...APP_CONFIG.DEFAULT_SETTINGS, ...(settings || {}) };

  switch (templateType) {
    case 'feeReminder': {
      const left = daysUntil(member?.expiryDate);
      if (left !== null && left < 0) {
        return `Hi ${name} (${uid}), your ${plan} membership at ${APP_CONFIG.GYM_NAME} expired on ${expiryDate}. Renewal fee is ₹${fee}. Please contact ${APP_CONFIG.OWNER_NAME} at reception to renew!`;
      }
      return `Hi ${name} (${uid}), your ${plan} membership at ${APP_CONFIG.GYM_NAME} expires on ${expiryDate}. Renewal fee is ₹${fee}. Please renew on time at reception! - ${APP_CONFIG.OWNER_NAME} (${APP_CONFIG.GYM_NAME})`;
    }
    case 'welcome':
      return `Welcome to ${APP_CONFIG.GYM_NAME}, ${name}! Your Unique Member ID is ${uid}. We received your ${plan} registration (₹${fee}). Visit reception to complete activation. - ${APP_CONFIG.OWNER_NAME}`;
    case 'timingUpdate':
      return `Hi ${name}, ${APP_CONFIG.GYM_NAME} weekly schedule — Morning (${merged.MorningDays}): ${merged.MorningTiming} (${merged.MorningClosedDay} Morning Closed) | Evening (${merged.EveningDays}): ${merged.EveningTiming} (${merged.EveningClosedDay} Evening Closed). - ${APP_CONFIG.OWNER_NAME}`;
    case 'custom':
    default:
      return `Hi ${name}, `;
  }
}

export async function openWhatsAppLink(phone, message) {
  const url = buildWhatsAppUrl(phone, message);
  if (!url) {
    showToast('Invalid phone number for WhatsApp.', 'error');
    return false;
  }

  try {
    if (window.uniqueGymAPI && typeof window.uniqueGymAPI.openWhatsApp === 'function') {
      const res = await window.uniqueGymAPI.openWhatsApp(url);
      if (!res?.ok) {
        showToast(res?.error || 'Could not open WhatsApp.', 'error');
        return false;
      }
      return true;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
    return true;
  } catch (err) {
    showToast(err.message || 'Failed to launch WhatsApp.', 'error');
    return false;
  }
}

export function getStatusBadgeHtml(status) {
  const map = {
    Active: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
    Pending: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
    Expired: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
    Inactive: 'bg-slate-700/60 text-slate-300 border-slate-600/60',
  };
  const cls = map[status] || map.Inactive;
  return `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${cls}">${escapeHtml(status)}</span>`;
}

export function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const palette = {
    success: 'bg-emerald-950/95 border-emerald-500/50 text-emerald-100',
    error: 'bg-rose-950/95 border-rose-500/50 text-rose-100',
    warning: 'bg-amber-950/95 border-amber-500/50 text-amber-100',
    info: 'bg-slate-900/95 border-white/15 text-slate-100',
  };
  const iconMap = { success: '✓', error: '✕', warning: '!', info: 'i' };
  const dotColor = {
    success: 'bg-emerald-500 text-slate-950',
    error: 'bg-rose-500 text-white',
    warning: 'bg-amber-400 text-slate-950',
    info: 'bg-sky-500 text-slate-950',
  };

  const el = document.createElement('div');
  el.className = `fade-in pointer-events-auto flex items-start gap-3 px-4 py-3 rounded-xl border shadow-2xl backdrop-blur-md max-w-sm ${palette[type] || palette.info}`;
  el.innerHTML = `
    <span class="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${dotColor[type] || dotColor.info}">${iconMap[type] || 'i'}</span>
    <p class="text-sm leading-snug break-words flex-1">${escapeHtml(message)}</p>
    <button type="button" class="text-slate-400 hover:text-white text-sm leading-none ml-1" aria-label="Close">×</button>
  `;

  const closeBtn = el.querySelector('button');
  const remove = () => {
    if (el.parentNode) el.remove();
  };
  closeBtn.addEventListener('click', remove);
  container.appendChild(el);
  setTimeout(remove, 4200);
}
