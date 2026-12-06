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
  return {
    memberId: String(pick(raw, 'memberId', 'MemberID', 'MemberId', 'id', 'ID') || `UG-${index + 1}`).trim(),
    name: String(pick(raw, 'name', 'Name', 'fullName', 'FullName') || '').trim(),
    phone: String(pick(raw, 'phone', 'Phone', 'mobile', 'Mobile') || '').trim(),
    email: String(pick(raw, 'email', 'Email') || '').trim(),
    plan: normalizePlanName(pick(raw, 'plan', 'Plan', 'membershipPlan')),
    joinDate: normalizeDateISO(pick(raw, 'joinDate', 'JoinDate', 'startDate')),
    expiryDate: normalizeDateISO(pick(raw, 'expiryDate', 'ExpiryDate', 'endDate')),
    status: String(pick(raw, 'status', 'Status') || 'Active').trim(),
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
  };
}

function normalizeAttendance(raw, index) {
  return {
    logId: String(
      pick(raw, 'logId', 'LogID', 'LogId', 'attendanceId', 'AttendanceID', 'AttendanceId', 'id', 'ID') ||
        `ATT-${index + 1}`
    ).trim(),
    memberId: String(pick(raw, 'memberId', 'MemberID', 'MemberId') || '').trim(),
    memberName: String(pick(raw, 'memberName', 'MemberName', 'name', 'Name') || '').trim(),
    date: normalizeDateISO(pick(raw, 'date', 'Date')),
    checkInTime: String(pick(raw, 'checkInTime', 'CheckInTime', 'time', 'Time') || '').trim(),
  };
}

function normalizeSettings(raw) {
  const s = raw && typeof raw === 'object' ? raw : {};
  return {
    OneMonthFee: Number(pick(s, 'OneMonthFee', 'oneMonthFee', 'MonthlyFee')) || APP_CONFIG.DEFAULT_SETTINGS.OneMonthFee,
    ThreeMonthFee:
      Number(pick(s, 'ThreeMonthFee', 'threeMonthFee', 'QuarterlyFee')) || APP_CONFIG.DEFAULT_SETTINGS.ThreeMonthFee,
    MorningTiming:
      String(pick(s, 'MorningTiming', 'morningTiming') || APP_CONFIG.DEFAULT_SETTINGS.MorningTiming).trim(),
    EveningTiming:
      String(pick(s, 'EveningTiming', 'eveningTiming') || APP_CONFIG.DEFAULT_SETTINGS.EveningTiming).trim(),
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
  const res = await fetch(`${targetUrl}${sep}action=getAll`, {
    method: 'GET',
    redirect: 'follow',
  });

  if (!res.ok) {
    throw new Error(`HTTP ${res.status}: Failed to connect to Google Sheets.`);
  }

  const data = await parseJsonSafe(res);
  if (data.ok === false || data.status === 'error' || data.error) {
    throw new Error(data.error || data.message || 'Server returned an error.');
  }

  if (!Array.isArray(data.members) && !Array.isArray(data.payments) && !Array.isArray(data.attendance)) {
    throw new Error('Unexpected response format. Expected { members, payments, attendance, settings }.');
  }

  return {
    members: (data.members || []).map(normalizeMember),
    payments: (data.payments || []).map(normalizePayment),
    attendance: (data.attendance || []).map(normalizeAttendance),
    settings: normalizeSettings(data.settings),
  };
}

export async function postAction(payload, overrideUrl = null) {
  const targetUrl = String(overrideUrl || getSavedApiUrl()).trim();
  if (!targetUrl) {
    throw new Error('Google Apps Script URL is not configured. Open Database Settings first.');
  }

  const res = await fetch(targetUrl, {
    method: 'POST',
    redirect: 'follow',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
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

  addMember: ({ name, phone, email, plan, joinDate, expiryDate }) =>
    postAction({
      action: 'addMember',
      name,
      phone,
      email,
      plan,
      joinDate,
      expiryDate,
    }),

  registerNewMember: ({ name, phone, email, plan, joinDate, expiryDate }) =>
    postAction({
      action: 'registerNewMember',
      name,
      phone,
      email,
      plan,
      joinDate,
      expiryDate,
    }),

  updateMemberStatus: ({ memberId, status, expiryDate }) =>
    postAction({
      action: 'updateMemberStatus',
      memberId,
      status,
      expiryDate,
    }),

  ownerEditMember: ({ ownerPin, memberId, plan, joinDate, expiryDate, status }) =>
    postAction({
      action: 'ownerEditMember',
      ownerPin,
      memberId,
      plan,
      joinDate,
      expiryDate,
      status,
    }),

  addPayment: ({ memberId, memberName, amount, paymentDate, method, notes }) =>
    postAction({
      action: 'addPayment',
      memberId,
      memberName,
      amount,
      paymentDate,
      method,
      notes,
    }),

  markAttendance: ({ memberId, memberName, date, checkInTime }) =>
    postAction({
      action: 'markAttendance',
      memberId,
      memberName,
      date,
      checkInTime,
    }),

  ownerEditAttendance: ({ ownerPin, logId, date, checkInTime }) =>
    postAction({
      action: 'ownerEditAttendance',
      ownerPin,
      logId,
      date,
      checkInTime,
    }),

  updateSettings: ({ ownerPin, settings }) =>
    postAction({
      action: 'updateSettings',
      ownerPin,
      settings,
    }),
};
