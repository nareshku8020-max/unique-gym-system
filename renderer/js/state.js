import { APP_CONFIG } from './config.js';
import { getTodayISO } from './utils.js';

export const state = {
  activeView: 'dashboard',
  dbStatus: 'disconnected', // 'connected' | 'syncing' | 'disconnected' | 'error'
  dbStatusMessage: 'Not Connected',
  isLoading: false,
  lastSyncedAt: null,
  members: [],
  payments: [],
  attendance: [],
  settings: { ...APP_CONFIG.DEFAULT_SETTINGS },
  filters: {
    memberSearch: '',
    memberStatus: 'All',
    memberPlan: 'All',
    paymentSearch: '',
    attendanceDate: getTodayISO(),
    attendanceCheckInSearch: '',
  },
  qrDataUrl: '',
  qrTargetUrl: '',
};

export function findMemberById(memberId) {
  const id = String(memberId || '').trim().toUpperCase();
  return state.members.find((m) => String(m.memberId || '').trim().toUpperCase() === id) || null;
}

export function findAttendanceById(logId) {
  const id = String(logId || '').trim().toUpperCase();
  return state.attendance.find((a) => String(a.logId || '').trim().toUpperCase() === id) || null;
}
