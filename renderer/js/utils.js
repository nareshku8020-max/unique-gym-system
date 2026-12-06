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

export function calculateExpiryDate(joinDateIso, plan) {
  const planMeta = APP_CONFIG.PLANS[normalizePlanName(plan)] || APP_CONFIG.PLANS['1 Month'];
  return addDaysToISO(joinDateIso || getTodayISO(), planMeta.days);
}

export function normalizePlanName(plan) {
  const raw = String(plan || '').trim().toLowerCase();
  if (raw === '3 months' || raw === '3 month' || raw === 'quarterly' || raw === '90 days') {
    return '3 Months';
  }
  return '1 Month';
}

export function getPlanFee(plan, settings) {
  const normalized = normalizePlanName(plan);
  const planMeta = APP_CONFIG.PLANS[normalized];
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

export function isExpiringWithinDays(member, maxDays = 7) {
  const status = getEffectiveStatus(member);
  if (status !== 'Active') return false;
  const remaining = daysUntil(member.expiryDate);
  return remaining !== null && remaining >= 0 && remaining <= maxDays;
}

/**
 * Strip non-digits; if 10 digits, prepend DEFAULT_COUNTRY_CODE ("91").
 * Returns formatted digits or null if invalid.
 */
export function formatWhatsAppPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length === 10) {
    return `${APP_CONFIG.DEFAULT_COUNTRY_CODE}${digits}`;
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return `${APP_CONFIG.DEFAULT_COUNTRY_CODE}${digits.slice(1)}`;
  }
  if (digits.length >= 11 && digits.length <= 15) {
    return digits;
  }
  return null;
}

export function buildWhatsAppUrl(phone, message) {
  const formatted = formatWhatsAppPhone(phone);
  if (!formatted) return null;
  return `https://wa.me/${formatted}?text=${encodeURIComponent(String(message || ''))}`;
}

export function buildWhatsAppTemplate(templateType, member, settings) {
  const name = member?.name || 'Member';
  const plan = normalizePlanName(member?.plan);
  const fee = getPlanFee(plan, settings);
  const expiryDate = member?.expiryDate ? formatDisplayDate(member.expiryDate) : 'N/A';
  const mergedSettings = { ...APP_CONFIG.DEFAULT_SETTINGS, ...(settings || {}) };

  switch (templateType) {
    case 'feeReminder':
      return `Hi ${name}, your ${plan} membership at ${APP_CONFIG.GYM_NAME} expires on ${expiryDate}. Renewal fee is ₹${fee}. Please renew on time! - ${APP_CONFIG.OWNER_NAME} (${APP_CONFIG.GYM_NAME})`;
    case 'welcome':
      return `Welcome to ${APP_CONFIG.GYM_NAME}, ${name}! We received your ${plan} registration (₹${fee}). Visit reception to complete activation. - ${APP_CONFIG.OWNER_NAME} (${APP_CONFIG.GYM_NAME})`;
    case 'timingUpdate':
      return `Hi ${name}, ${APP_CONFIG.GYM_NAME} timings update — Morning: ${mergedSettings.MorningTiming} | Evening: ${mergedSettings.EveningTiming}. See you at the gym! - ${APP_CONFIG.OWNER_NAME} (${APP_CONFIG.GYM_NAME})`;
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
    Active: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    Pending: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    Expired: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    Inactive: 'bg-slate-700/60 text-slate-300 border-slate-600/60',
  };
  const cls = map[status] || map.Inactive;
  return `<span class="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${cls}">${escapeHtml(status)}</span>`;
}

export function showToast(message, type = 'info') {
  const container = document.getElementById('toast-container');
  if (!container) return;

  const palette = {
    success: 'bg-emerald-950/95 border-emerald-500/50 text-emerald-100',
    error: 'bg-rose-950/95 border-rose-500/50 text-rose-100',
    warning: 'bg-amber-950/95 border-amber-500/50 text-amber-100',
    info: 'bg-slate-900/95 border-slate-600/70 text-slate-100',
  };
  const iconMap = {
    success: '✓',
    error: '✕',
    warning: '!',
    info: 'i',
  };
  const dotColor = {
    success: 'bg-emerald-500 text-slate-950',
    error: 'bg-rose-500 text-white',
    warning: 'bg-amber-400 text-slate-950',
    info: 'bg-sky-500 text-slate-950',
  };

  const el = document.createElement('div');
  el.className = `fade-in pointer-events-auto flex items-start gap-3 px-4 py-3 rounded-xl border shadow-xl backdrop-blur-md max-w-sm ${palette[type] || palette.info}`;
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
