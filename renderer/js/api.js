import { APP_CONFIG, getSavedApiUrl } from './config.js';
import { normalizeDateISO, normalizePlanName } from './utils.js';

function pick(obj, ...keys) {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const k of keys) {
    if (obj[k] !== undefined && obj[k] !== null && obj[k] !== '') {
      return obj[k];
    }
  }
  return undefined;
}

function normalizeMember(raw, index) {
  const uid = String(pick(raw, 'uniqueId', 'UniqueID', 'memberId', 'MemberID', 'MemberId', 'id') || `UG-${index + 1}`).trim();
  return {
    memberId: uid,
    uniqueId: uid,
    name: String(pick(raw, 'name', 'Name', 'fullName', 'FullName') || '').trim(),
    phone: String(pick(raw, 'phone', 'Phone', 'mobile', 'Mobile') || '').trim(),
    email: String(pick(raw, 'email', 'Email') || '').trim(),
    plan: normalizePlanName(pick(raw, 'plan', 'Plan', 'membershipPlan')),
    joinDate: normalizeDateISO(pick(raw, 'joinDate', 'JoinDate', 'startDate')),
    expiryDate: normalizeDateISO(pick(raw, 'expiryDate', 'ExpiryDate', 'endDate')),
    status: String(pick(raw, 'status', 'Status') || 'Active').trim(),
    hasPassword: Boolean(raw.hasPassword),
  };
}

function normalizePending(raw, index) {
  const uid = String(pick(raw, 'uniqueId', 'UniqueID', 'memberId', 'MemberID', 'pendingId', 'id') || `PEND-${index + 1}`).trim();
  return {
    pendingId: String(pick(raw, 'pendingId', 'PendingID', 'id') || uid).trim(),
    memberId: uid,
    uniqueId: uid,
    name: String(pick(raw, 'name', 'Name', 'fullName', 'FullName') || '').trim(),
    phone: String(pick(raw, 'phone', 'Phone', 'mobile', 'Mobile') || '').trim(),
    email: String(pick(raw, 'email', 'Email') || '').trim(),
    plan: normalizePlanName(pick(raw, 'plan', 'Plan', 'membershipPlan')),
    submittedAt: normalizeDateISO(pick(raw, 'submittedAt', 'SubmittedAt', 'joinDate', 'JoinDate')),
    joinDate: '',
    expiryDate: '',
    status: 'Pending',
    hasPassword: Boolean(raw.hasPassword),
  };
}

function normalizePayment(raw, index) {
  return {
    paymentId: String(pick(raw, 'paymentId', 'PaymentID', 'PaymentId', 'id', 'ID') || `PAY-${index + 1}`).trim(),
    memberId: String(pick(raw, 'memberId', 'MemberID', 'MemberId') || '').trim(),
    memberName: String(pick(raw, 'memberName', 'MemberName', 'name', 'Name') || '').trim(),
    amount: Number(pick(raw, 'amount', 'Amount')) || 0,
    paymentDate: normalizeDateISO(pick(raw, 'paymentDate', 'PaymentDate', 'date', 'Date')),
    method: String(pick(raw, 'method', 'Method', 'paymentMethod') || 'Cash').trim(),
    notes: String(pick(raw, 'notes', 'Notes', 'note') || '').trim(),
    plan: String(pick(raw, 'plan', 'Plan') || '').trim(),
  };
}

function normalizeAttendance(raw, index) {
  return {
    logId: String(
      pick(raw, 'logId', 'LogID', 'LogId', 'attendanceId', 'AttendanceID', 'id', 'ID') || `ATT-${index + 1}`
    ).trim(),
    memberId: String(pick(raw, 'memberId', 'MemberID', 'MemberId') || '').trim(),
    memberName: String(pick(raw, 'memberName', 'MemberName', 'name', 'Name') || '').trim(),
    date: normalizeDateISO(pick(raw, 'date', 'Date')),
    checkInTime: String(pick(raw, 'checkInTime', 'CheckInTime', 'time', 'Time') || '').trim(),
  };
}

function normalizeSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  const d = APP_CONFIG.DEFAULT_SETTINGS;
  return {
    OneMonthFee: Number(pick(s, 'OneMonthFee', 'oneMonthFee', 'MonthlyFee')) || d.OneMonthFee,
    ThreeMonthFee: Number(pick(s, 'ThreeMonthFee', 'threeMonthFee', 'QuarterlyFee')) || d.ThreeMonthFee,
    SixMonthFee: Number(pick(s, 'SixMonthFee', 'sixMonthFee')) || d.SixMonthFee,
    OneYearFee: Number(pick(s, 'OneYearFee', 'oneYearFee')) || d.OneYearFee,
    MorningTiming: String(pick(s, 'MorningTiming', 'morningTiming') || d.MorningTiming).trim(),
    MorningDays: String(pick(s, 'MorningDays', 'morningDays') || d.MorningDays).trim(),
    MorningClosedDay: String(pick(s, 'MorningClosedDay', 'morningClosedDay') || d.MorningClosedDay).trim(),
    EveningTiming: String(pick(s, 'EveningTiming', 'eveningTiming') || d.EveningTiming).trim(),
    EveningDays: String(pick(s, 'EveningDays', 'eveningDays') || d.EveningDays).trim(),
    EveningClosedDay: String(pick(s, 'EveningClosedDay', 'eveningClosedDay') || d.EveningClosedDay).trim(),
    GymName: String(pick(s, 'GymName') || d.GymName).trim(),
    OwnerName: String(pick(s, 'OwnerName') || d.OwnerName).trim(),
    OwnerPhone: String(pick(s, 'OwnerPhone') || '').trim(),
    OtpWebhookUrl: String(pick(s, 'OtpWebhookUrl') || '').trim(),
    WhatsAppWebhookUrl: String(pick(s, 'WhatsAppWebhookUrl') || '').trim(),
    WhatsAppPhoneNumberId: String(pick(s, 'WhatsAppPhoneNumberId') || '').trim(),
    hasOtpApiKey: Boolean(s.hasOtpApiKey),
    hasWhatsAppApiToken: Boolean(s.hasWhatsAppApiToken),
  };
}

async function parseJsonSafe(response) {
  const text = await response.text();
  if (!text) {
    throw new Error('Empty response received from Google Apps Script.');
  }
  try {
    return JSON.parse(text);
  } catch {
    const snippet = text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140);
    throw new Error(
      `Invalid JSON response from Apps Script. Make sure Web App is deployed with "Anyone" access. (${snippet})`
    );
  }
}

export async function fetchAllFromUrl(apiUrl) {
  const targetUrl = String(apiUrl || getSavedApiUrl()).trim();
  if (!targetUrl) {
    throw new Error('Google Apps Script URL is not configured.');
  }

  const sep = targetUrl.includes('?') ? '&' : '?';
  // Prefer single combined getOwnerDashboard endpoint; fall back to getAll for legacy deployments
  let res = await fetch(`${targetUrl}${sep}action=getOwnerDashboard`, { method: 'GET', redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to connect to Google Sheets.`);
  let data = await parseJsonSafe(res);

  if (data.ok === false && /Unsupported GET action/i.test(String(data.error || ''))) {
    res = await fetch(`${targetUrl}${sep}action=getAll`, { method: 'GET', redirect: 'follow' });
    if (!res.ok) throw new Error(`HTTP ${res.status}: Failed to connect to Google Sheets.`);
    data = await parseJsonSafe(res);
  }

  if (data.ok === false || data.status === 'error' || data.error) {
    throw new Error(data.error || data.message || 'Server returned an error.');
  }

  if (!Array.isArray(data.members) && !Array.isArray(data.payments) && !Array.isArray(data.attendance)) {
    throw new Error('Unexpected response format. Expected { members, payments, attendance, settings }.');
  }

  const allNormalizedMembers = (data.members || []).map(normalizeMember);
  const legacyPending = allNormalizedMembers
    .filter((m) => String(m.status || '').trim().toLowerCase() === 'pending')
    .map(normalizePending);
  const nonPendingMembers = allNormalizedMembers.filter(
    (m) => String(m.status || '').trim().toLowerCase() !== 'pending'
  );
  const normalizedPending = Array.isArray(data.pendingRequests)
    ? data.pendingRequests.map(normalizePending)
    : legacyPending;

  return {
    members: nonPendingMembers,
    pendingRequests: normalizedPending,
    payments: (data.payments || []).map(normalizePayment),
    attendance: (data.attendance || []).map(normalizeAttendance),
    reminderLogs: Array.isArray(data.reminderLogs) ? data.reminderLogs : [],
    settings: normalizeSettings(data.settings),
  };
}

export async function postAction(payload, overrideUrl = null) {
  const targetUrl = String(overrideUrl || getSavedApiUrl()).trim();
  if (!targetUrl) {
    throw new Error('Google Apps Script URL is not configured. Open Settings first.');
  }

  const res = await fetch(targetUrl, {
    method: 'POST',
    redirect: 'follow',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: Request failed.`);
  }

  const data = await parseJsonSafe(res);
  if (data.ok === false || data.success === false || data.status === 'error' || data.error) {
    throw new Error(data.error || data.message || 'Operation failed.');
  }

  return data;
}

export const api = {
  getAll: (url) => fetchAllFromUrl(url),

  checkUniqueId: async (uniqueId) => {
    const targetUrl = getSavedApiUrl();
    if (!targetUrl) throw new Error('API URL not configured.');
    const sep = targetUrl.includes('?') ? '&' : '?';
    const res = await fetch(`${targetUrl}${sep}action=checkUniqueId&uniqueId=${encodeURIComponent(uniqueId)}`, {
      method: 'GET',
      redirect: 'follow',
    });
    return parseJsonSafe(res);
  },

  addMember: (payload) => postAction({ action: 'addMember', ...payload }),

  approveMember: (payload) => postAction({ action: 'approveMember', ...payload }),

  rejectMember: (payload) => postAction({ action: 'rejectMember', ...payload }),

  renewMembership: (payload) => postAction({ action: 'renewMembership', ...payload }),

  deleteMember: (payload) => postAction({ action: 'deleteMember', ...payload }),

  sendBulkReminders: (payload) => postAction({ action: 'sendBulkReminders', ...payload }),

  updateMemberStatus: ({ memberId, status, expiryDate, plan }) =>
    postAction({ action: 'updateMemberStatus', memberId, status, expiryDate, plan }),

  ownerEditMember: (payload) => postAction({ action: 'ownerEditMember', ...payload }),

  addPayment: ({ memberId, memberName, amount, paymentDate, method, notes, plan }) =>
    postAction({ action: 'addPayment', memberId, memberName, amount, paymentDate, method, notes, plan }),

  markAttendance: ({ memberId, memberName, date, checkInTime }) =>
    postAction({ action: 'markAttendance', memberId, memberName, date, checkInTime }),

  ownerEditAttendance: ({ ownerPin, logId, date, checkInTime }) =>
    postAction({ action: 'ownerEditAttendance', ownerPin, logId, date, checkInTime }),

  updateSettings: ({ ownerPin, settings }) =>
    postAction({ action: 'updateSettings', ownerPin, settings }),
};
