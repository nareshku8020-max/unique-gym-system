import { APP_CONFIG } from './config.js';
import { getTodayISO } from './utils.js';

export const state = {
  activeView: 'dashboard',
  dbStatus: 'disconnected', // 'connected' | 'syncing' | 'disconnected' | 'error'
  dbStatusMessage: 'Not Connected',
  isLoading: false,
  lastSyncedAt: null,
  members: [],
  pendingRequests: [],
  payments: [],
  attendance: [],
  reminderLogs: [],
  sessionOwnerPin: '',
  settings: { ...APP_CONFIG.DEFAULT_SETTINGS },
  filters: {
    memberSearch: '',
    memberStatus: 'All',
    memberPlan: 'All',
    paymentSearch: '',
    attendanceDate: getTodayISO(),
    attendanceCheckInSearch: '',
  },
  bulkSelectedIds: new Set(),
  waQueueIndex: 0,
  qrMode: 'member', // 'member' | 'owner'
  qrDataUrl: '',
  qrTargetUrl: '',
};

export function findMemberById(memberId) {
  const id = String(memberId || '').trim().toUpperCase();
  return (
    state.members.find(
      (m) =>
        String(m.memberId || '').trim().toUpperCase() === id ||
        String(m.uniqueId || '').trim().toUpperCase() === id
    ) || null
  );
}

export function findPendingById(memberId) {
  const id = String(memberId || '').trim().toUpperCase();
  return (
    (state.pendingRequests || []).find(
      (p) =>
        String(p.uniqueId || '').trim().toUpperCase() === id ||
        String(p.memberId || '').trim().toUpperCase() === id ||
        String(p.pendingId || '').trim().toUpperCase() === id
    ) || null
  );
}

export function findAttendanceById(logId) {
  const id = String(logId || '').trim().toUpperCase();
  return state.attendance.find((a) => String(a.logId || '').trim().toUpperCase() === id) || null;
}

export function saveDashboardCache() {
  try {
    const payload = {
      members: state.members,
      pendingRequests: state.pendingRequests,
      payments: state.payments,
      attendance: state.attendance,
      reminderLogs: state.reminderLogs,
      settings: state.settings,
      savedAt: Date.now(),
    };
    localStorage.setItem(APP_CONFIG.STORAGE_KEYS.DASHBOARD_CACHE, JSON.stringify(payload));
  } catch {
    // ignore storage quota
  }
}

export function hydrateDashboardCache() {
  try {
    const raw = localStorage.getItem(APP_CONFIG.STORAGE_KEYS.DASHBOARD_CACHE);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.members)) {
      state.members = parsed.members.filter((m) => String(m.status || '').trim().toLowerCase() !== 'pending');
    }
    if (Array.isArray(parsed.pendingRequests)) {
      state.pendingRequests = parsed.pendingRequests;
    } else if (Array.isArray(parsed.members)) {
      state.pendingRequests = parsed.members.filter((m) => String(m.status || '').trim().toLowerCase() === 'pending');
    }
    if (Array.isArray(parsed.payments)) state.payments = parsed.payments;
    if (Array.isArray(parsed.attendance)) state.attendance = parsed.attendance;
    if (Array.isArray(parsed.reminderLogs)) state.reminderLogs = parsed.reminderLogs;
    if (parsed.settings) state.settings = { ...APP_CONFIG.DEFAULT_SETTINGS, ...parsed.settings };
    return true;
  } catch {
    return false;
  }
}
