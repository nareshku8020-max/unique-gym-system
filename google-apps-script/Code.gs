/**
 * Unique Gym Management System (Owner: Gagan) — v2.0.1
 * Google Apps Script Web App Backend
 *
 * Auto-created & Auto-migrated Spreadsheet Tabs (preserves all existing data):
 *   1. Members       : memberId | name | phone | email | plan | joinDate | expiryDate | status | UniqueID | PasswordHash | SessionToken
 *   2. Pending       : pendingId | uniqueId | name | phone | email | plan | PasswordHash | submittedAt | status | SessionToken
 *   3. Payments      : paymentId | memberId | memberName | amount | paymentDate | method | notes | plan
 *   4. Attendance    : logId | memberId | memberName | date | checkInTime
 *   5. OTP_Logs      : otpId | identifier | memberId | email | phone | otpHash | purpose | expiresAt | createdAt | used
 *   6. Notifications : notificationId | memberId | type | title | message | createdAt | read
 *   7. Reminder_Logs : reminderId | memberId | memberName | phone | email | expiryDate | channel | sentDate | status | details
 *   8. Settings      : Key | Value
 *
 * SECURITY SETUP:
 *   In Apps Script Editor -> Project Settings -> Script Properties, add:
 *     Property: OWNER_PIN
 *     Value:    <your secret owner PIN>
 *
 * ONE-CLICK DAILY REMINDERS SETUP:
 *   Run `setupDailyTrigger()` once from the Apps Script Editor to schedule
 *   automatic expiry reminders every day at 9:00 AM IST.
 */

const APP_VERSION = "2.0.1";
const TIMEZONE = "Asia/Kolkata";
const FALLBACK_OWNER_PIN = "CHANGE_ME_OWNER_PIN";
const OTP_EXPIRY_MS = 5 * 60 * 1000; // 5 minutes

const CACHE_KEYS = {
  SETTINGS: "ug_v2_settings",
  PUBLIC: "ug_v2_public",
  OWNER_DASH: "ug_v2_owner_dash",
};

const SHEETS = {
  MEMBERS: "Members",
  PENDING: "Pending",
  PAYMENTS: "Payments",
  ATTENDANCE: "Attendance",
  OTP_LOGS: "OTP_Logs",
  NOTIFICATIONS: "Notifications",
  REMINDER_LOGS: "Reminder_Logs",
  SETTINGS: "Settings",
};

const HEADERS = {
  Members: [
    "memberId",
    "name",
    "phone",
    "email",
    "plan",
    "joinDate",
    "expiryDate",
    "status",
    "UniqueID",
    "PasswordHash",
    "SessionToken",
  ],
  Pending: [
    "pendingId",
    "uniqueId",
    "name",
    "phone",
    "email",
    "plan",
    "PasswordHash",
    "submittedAt",
    "status",
    "SessionToken",
  ],
  Payments: [
    "paymentId",
    "memberId",
    "memberName",
    "amount",
    "paymentDate",
    "method",
    "notes",
    "plan",
  ],
  Attendance: ["logId", "memberId", "memberName", "date", "checkInTime"],
  OTP_Logs: [
    "otpId",
    "identifier",
    "memberId",
    "email",
    "phone",
    "otpHash",
    "purpose",
    "expiresAt",
    "createdAt",
    "used",
  ],
  Notifications: [
    "notificationId",
    "memberId",
    "type",
    "title",
    "message",
    "createdAt",
    "read",
  ],
  Reminder_Logs: [
    "reminderId",
    "memberId",
    "memberName",
    "phone",
    "email",
    "expiryDate",
    "channel",
    "sentDate",
    "status",
    "details",
  ],
  Settings: ["Key", "Value"],
};

const DEFAULT_SETTINGS = {
  OneMonthFee: 1200,
  ThreeMonthFee: 3000,
  SixMonthFee: 5500,
  OneYearFee: 10000,
  MorningTiming: "5:30 AM - 10:30 AM",
  MorningDays: "Tuesday – Sunday",
  MorningClosedDay: "Monday",
  EveningTiming: "4:30 PM - 10:00 PM",
  EveningDays: "Monday – Saturday",
  EveningClosedDay: "Sunday",
  GymName: "Unique Gym",
  OwnerName: "Gagan",
  OwnerPhone: "",
  OtpWebhookUrl: "",
  OtpApiKey: "",
  WhatsAppWebhookUrl: "",
  WhatsAppApiToken: "",
  WhatsAppPhoneNumberId: "",
};

const SECRET_SETTING_KEYS = ["OtpApiKey", "WhatsAppApiToken"];

const PLAN_DAYS_MAP = {
  "1 Month": 30,
  "3 Months": 90,
  "6 Months": 180,
  "1 Year": 365,
};

/* ======================== SETUP & TRIGGERS ======================== */

function setupSheets() {
  ensureSheets_();
  invalidateCache_();
  Logger.log("Unique Gym v" + APP_VERSION + " sheets initialized successfully.");
}

/**
 * Run once from Apps Script Editor to enable automatic 9:00 AM IST expiry reminders.
 */
function setupDailyTrigger() {
  const triggers = ScriptApp.getProjectTriggers();
  for (let i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === "runDailyExpiryReminders") {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  ScriptApp.newTrigger("runDailyExpiryReminders")
    .timeBased()
    .everyDays(1)
    .atHour(9)
    .inTimezone(TIMEZONE)
    .create();
  Logger.log("Daily 9:00 AM IST trigger created for runDailyExpiryReminders().");
  return { ok: true, message: "Daily 9:00 AM IST reminder trigger configured." };
}

/* ======================== HTTP ENTRYPOINTS ======================== */

function doGet(e) {
  try {
    const params = (e && e.parameter) || {};
    const action = String(params.action || "getAll").trim();

    switch (action) {
      case "getAll":
        return jsonOut_(getAllData_(false));
      case "getPublicConfig":
        return jsonOut_(getPublicConfig_());
      case "checkUniqueId":
        return jsonOut_(checkUniqueIdAvailability_(params.uniqueId || ""));
      case "getOwnerDashboard":
        return jsonOut_(getOwnerDashboard_({ ownerPin: params.ownerPin || "" }));
      case "getMemberDashboard":
        return jsonOut_(getMemberDashboard_({ token: params.token || "" }));
      case "ping":
        return jsonOut_({ ok: true, version: APP_VERSION, timestamp: new Date().toISOString() });
      default:
        return jsonOut_({ ok: false, error: "Unsupported GET action: " + action });
    }
  } catch (err) {
    return jsonOut_({ ok: false, error: err.message || String(err) });
  }
}

function doPost(e) {
  try {
    const raw = (e && e.postData && e.postData.contents) || "{}";
    const payload = JSON.parse(raw);
    const action = String(payload.action || "").trim();

    switch (action) {
      /* --- Read / Auth (POST for security so secrets aren't in URLs) --- */
      case "verifyOwnerLogin":
        return jsonOut_(verifyOwnerLogin_(payload));
      case "getOwnerDashboard":
        return jsonOut_(getOwnerDashboard_(payload));
      case "getMemberDashboard":
        return jsonOut_(getMemberDashboard_(payload));
      case "checkUniqueId":
        return jsonOut_(checkUniqueIdAvailability_(payload.uniqueId || ""));

      /* --- Member Auth & OTP --- */
      case "memberLogin":
        return jsonOut_(withLock_(function () { return memberLogin_(payload); }));
      case "memberLogout":
        return jsonOut_(withLock_(function () { return memberLogout_(payload); }));
      case "requestOtp":
        return jsonOut_(withLock_(function () { return requestOtp_(payload); }));
      case "verifyOtp":
        return jsonOut_(withLock_(function () { return verifyOtp_(payload); }));
      case "markNotificationsRead":
        return jsonOut_(withLock_(function () { return markNotificationsRead_(payload); }));

      /* --- Member Registration & Management --- */
      case "addMember":
        return jsonOut_(withLock_(function () { return createMember_(payload, "Active"); }));
      case "registerNewMember":
        return jsonOut_(withLock_(function () { return registerPendingMember_(payload); }));
      case "approveMember":
        return jsonOut_(withLock_(function () { return approveMember_(payload); }));
      case "rejectMember":
        return jsonOut_(withLock_(function () { return rejectMember_(payload); }));
      case "renewMembership":
        return jsonOut_(withLock_(function () { return renewMembership_(payload); }));
      case "deleteMember":
        return jsonOut_(withLock_(function () { return deleteMember_(payload); }));
      case "updateMemberStatus":
        return jsonOut_(withLock_(function () { return updateMemberStatus_(payload); }));
      case "ownerEditMember":
        return jsonOut_(withLock_(function () { return ownerEditMember_(payload); }));

      /* --- Payments, Attendance, Settings, Reminders --- */
      case "addPayment":
        return jsonOut_(withLock_(function () { return addPayment_(payload); }));
      case "markAttendance":
        return jsonOut_(withLock_(function () { return markAttendance_(payload); }));
      case "ownerEditAttendance":
        return jsonOut_(withLock_(function () { return ownerEditAttendance_(payload); }));
      case "updateSettings":
        return jsonOut_(withLock_(function () { return updateSettings_(payload); }));
      case "sendBulkReminders":
        return jsonOut_(withLock_(function () { return sendBulkReminders_(payload); }));

      default:
        throw new Error("Unsupported POST action: " + action);
    }
  } catch (err) {
    return jsonOut_({ ok: false, error: err.message || String(err) });
  }
}

/* ======================== COMBINED READ ENDPOINTS ======================== */

function getAllData_(includeSecrets) {
  const sheets = ensureSheets_();
  const settings = readSettingsCached_(sheets.settings);
  const rawMembers = readTable_(sheets.members, HEADERS.Members).map(sanitizeMember_);
  const members = rawMembers.filter(function (m) {
    return String(m.status || "").trim().toLowerCase() !== "pending";
  });
  const pendingRequests = collectAllPendingRequests_(sheets, rawMembers);
  const payments = readTable_(sheets.payments, HEADERS.Payments);
  const attendance = readTable_(sheets.attendance, HEADERS.Attendance);
  const reminderLogs = readTable_(sheets.reminder_logs, HEADERS.Reminder_Logs).slice(-100);

  return {
    ok: true,
    version: APP_VERSION,
    members: members,
    pendingRequests: pendingRequests,
    payments: payments,
    attendance: attendance,
    reminderLogs: reminderLogs,
    settings: includeSecrets ? settings : sanitizeSettingsForClient_(settings),
  };
}

function getPublicConfig_() {
  const cache = CacheService.getScriptCache();
  const cached = cache.get(CACHE_KEYS.PUBLIC);
  if (cached) {
    try {
      return JSON.parse(cached);
    } catch (_e) {
      // ignore corrupted cache
    }
  }

  const sheets = ensureSheets_();
  const settings = readSettingsCached_(sheets.settings);
  const suggestedId = generateNextIdAcrossSheets_(sheets, "UG-", 1000);
  const result = {
    ok: true,
    version: APP_VERSION,
    suggestedUniqueId: suggestedId,
    settings: sanitizeSettingsForPublic_(settings),
  };

  try {
    cache.put(CACHE_KEYS.PUBLIC, JSON.stringify(result), 180);
  } catch (_e) {
    // ignore
  }
  return result;
}

function verifyOwnerLogin_(data) {
  verifyOwnerPin_(data.ownerPin);
  const sheets = ensureSheets_();
  const settings = readSettingsCached_(sheets.settings);
  return {
    ok: true,
    version: APP_VERSION,
    gymName: settings.GymName || DEFAULT_SETTINGS.GymName,
    ownerName: settings.OwnerName || DEFAULT_SETTINGS.OwnerName,
  };
}

function getOwnerDashboard_(data) {
  // If ownerPin is provided, verify it and include full non-masked settings flags.
  // For Desktop App backward compatibility when calling without PIN, still enforce PIN if explicitly required by owner-app.
  let pinVerified = false;
  if (data && data.ownerPin) {
    verifyOwnerPin_(data.ownerPin);
    pinVerified = true;
  } else if (data && data.requirePin) {
    throw new Error("Owner PIN is required.");
  }

  if (!pinVerified) {
    const cache = CacheService.getScriptCache();
    const cached = cache.get(CACHE_KEYS.OWNER_DASH);
    if (cached) {
      try {
        return JSON.parse(cached);
      } catch (_e) {
        // ignore
      }
    }
  }

  const sheets = ensureSheets_();
  const settings = readSettingsCached_(sheets.settings);
  const rawMembers = readTable_(sheets.members, HEADERS.Members).map(sanitizeMember_);
  const pendingRequests = collectAllPendingRequests_(sheets, rawMembers);
  const members = rawMembers.filter(function (m) {
    return String(m.status || "").trim().toLowerCase() !== "pending";
  });
  const payments = readTable_(sheets.payments, HEADERS.Payments);
  const attendance = readTable_(sheets.attendance, HEADERS.Attendance);
  const reminderLogs = readTable_(sheets.reminder_logs, HEADERS.Reminder_Logs).slice(-120);

  const today = getTodayISO_();
  const currentMonth = today.slice(0, 7);

  let activeCount = 0;
  let expiringSoonCount = 0;
  let expiredCount = 0;
  const pendingCount = pendingRequests.length;

  for (let i = 0; i < members.length; i++) {
    const m = members[i];
    const eff = computeEffectiveStatus_(m, today);
    m.effectiveStatus = eff;
    m.daysLeft = daysBetweenISO_(today, m.expiryDate);

    if (eff === "Expired") {
      expiredCount++;
    } else if (eff === "Active") {
      activeCount++;
      if (m.daysLeft !== null && m.daysLeft >= 0 && m.daysLeft <= 5) {
        expiringSoonCount++;
      }
    }
  }

  let monthlyCollection = 0;
  for (let i = 0; i < payments.length; i++) {
    if (String(payments[i].paymentDate || "").indexOf(currentMonth) === 0) {
      monthlyCollection += Number(payments[i].amount) || 0;
    }
  }

  let todaysCheckins = 0;
  for (let i = 0; i < attendance.length; i++) {
    if (String(attendance[i].date || "") === today) {
      todaysCheckins++;
    }
  }

  const response = {
    ok: true,
    version: APP_VERSION,
    syncedAt: new Date().toISOString(),
    kpis: {
      totalMembers: members.length,
      activeMembers: activeCount,
      expiringSoon: expiringSoonCount,
      expiredMembers: expiredCount,
      pendingRequests: pendingCount,
      monthlyCollection: monthlyCollection,
      todaysCheckins: todaysCheckins,
    },
    members: members,
    pendingRequests: pendingRequests,
    payments: payments,
    attendance: attendance,
    reminderLogs: reminderLogs,
    settings: sanitizeSettingsForClient_(settings),
  };

  if (!pinVerified) {
    try {
      const json = JSON.stringify(response);
      if (json.length < 90000) {
        CacheService.getScriptCache().put(CACHE_KEYS.OWNER_DASH, json, 45);
      }
    } catch (_e) {
      // ignore cache size limit
    }
  }

  return response;
}

function getMemberDashboard_(data) {
  const token = String((data && data.token) || "").trim();
  if (!token) {
    throw new Error("Session expired. Please login again.");
  }

  const sheets = ensureSheets_();
  const match = findAccountByToken_(sheets, token);
  if (!match) {
    throw new Error("Session invalid or expired. Please login again.");
  }

  if (match.isPending) {
    return buildPendingDashboardPayload_(sheets, match.obj);
  }
  return buildMemberDashboardPayload_(sheets, match.obj);
}

function buildPendingDashboardPayload_(sheets, rawPending) {
  const settings = readSettingsCached_(sheets.settings);
  const pendingMember = sanitizePending_(rawPending);
  return {
    ok: true,
    version: APP_VERSION,
    isPending: true,
    member: pendingMember,
    payments: [],
    notifications: [],
    settings: sanitizeSettingsForPublic_(settings),
  };
}

function buildMemberDashboardPayload_(sheets, rawMember) {
  if (String(rawMember.status || "").trim().toLowerCase() === "pending") {
    return buildPendingDashboardPayload_(sheets, rawMember);
  }
  const settings = readSettingsCached_(sheets.settings);
  const member = sanitizeMember_(rawMember);
  const today = getTodayISO_();
  member.effectiveStatus = computeEffectiveStatus_(member, today);
  member.daysLeft = daysBetweenISO_(today, member.expiryDate);

  const memberIdsSet = {};
  if (member.memberId) memberIdsSet[String(member.memberId).toUpperCase()] = true;
  if (member.uniqueId) memberIdsSet[String(member.uniqueId).toUpperCase()] = true;

  const allPayments = readTable_(sheets.payments, HEADERS.Payments);
  const memberPayments = allPayments
    .filter(function (p) {
      return memberIdsSet[String(p.memberId || "").trim().toUpperCase()];
    })
    .sort(function (a, b) {
      return String(b.paymentDate || "").localeCompare(String(a.paymentDate || ""));
    });

  const allNotifs = readTable_(sheets.notifications, HEADERS.Notifications);
  const memberNotifs = allNotifs
    .filter(function (n) {
      return memberIdsSet[String(n.memberId || "").trim().toUpperCase()];
    })
    .sort(function (a, b) {
      return String(b.createdAt || "").localeCompare(String(a.createdAt || ""));
    })
    .slice(0, 30);

  return {
    ok: true,
    version: APP_VERSION,
    isPending: false,
    member: member,
    payments: memberPayments,
    notifications: memberNotifs,
    settings: sanitizeSettingsForPublic_(settings),
  };
}

/* ======================== UNIQUE ID CHECK ======================== */

function checkUniqueIdAvailability_(rawId) {
  const sheets = ensureSheets_();
  const normalized = normalizeUniqueId_(rawId);
  const suggested = generateNextIdAcrossSheets_(sheets, "UG-", 1000);

  if (!normalized) {
    return {
      ok: true,
      available: false,
      normalizedId: "",
      suggestedId: suggested,
      message: "Enter 3–24 letters, numbers, or hyphens (e.g. UG-RAHUL).",
    };
  }

  if (!isValidUniqueId_(normalized)) {
    return {
      ok: true,
      available: false,
      normalizedId: normalized,
      suggestedId: suggested,
      message: "Use 3–24 alphanumeric characters, hyphens (-), or underscores (_).",
    };
  }

  const allPending = readTable_(sheets.pending, HEADERS.Pending);
  const existsInPending = allPending.some(function (p) {
    return String(p.uniqueId || "").trim().toUpperCase() === normalized;
  });
  if (existsInPending) {
    return {
      ok: true,
      available: false,
      normalizedId: normalized,
      suggestedId: suggested,
      message: "This Unique Member ID is already pending approval. Try " + suggested + ".",
    };
  }

  const allMembers = readTable_(sheets.members, HEADERS.Members);
  const existsInMembers = allMembers.some(function (m) {
    const id1 = String(m.memberId || "").trim().toUpperCase();
    const id2 = String(m.UniqueID || "").trim().toUpperCase();
    return id1 === normalized || id2 === normalized;
  });

  return {
    ok: true,
    available: !existsInMembers,
    normalizedId: normalized,
    suggestedId: suggested,
    message: existsInMembers
      ? "This Unique Member ID is already taken. Try " + suggested + "."
      : normalized + " is available!",
  };
}

/* ======================== MEMBER REGISTRATION ======================== */

/**
 * Strict self-registration flow from member-app/.
 * Writes ONLY to the isolated Pending sheet — NEVER activates, NEVER assigns start/expiry dates,
 * and NEVER writes to Members or Payments until Gagan explicitly approves.
 */
function registerPendingMember_(data) {
  const sheets = ensureSheets_();

  const name = String(data.name || "").trim();
  if (!name) throw new Error("Full name is required.");

  const rawPhone = String(data.phone || "").trim();
  const phoneDigits = normalizePhone10_(rawPhone);
  if (phoneDigits.length !== 10) {
    throw new Error("A valid 10-digit phone number is required.");
  }

  const email = String(data.email || "").trim().toLowerCase();
  if (!email || email.indexOf("@") === -1) {
    throw new Error("A valid email address is required for OTP verification and notifications.");
  }

  const password = String(data.password || "").trim();
  if (password.length < 4) {
    throw new Error("Please create a password (minimum 4 characters).");
  }

  let uniqueId = normalizeUniqueId_(data.uniqueId || data.memberId || "");
  if (uniqueId) {
    if (!isValidUniqueId_(uniqueId)) {
      throw new Error("Unique Member ID must be 3–24 characters (letters, numbers, hyphens, underscores).");
    }
  } else {
    uniqueId = generateNextIdAcrossSheets_(sheets, "UG-", 1000);
  }

  // Strict Duplicate Protection across BOTH Members AND Pending requests
  assertNoDuplicatePhoneOrId_(sheets, phoneDigits, uniqueId, "");

  const plan = normalizePlan_(data.plan);
  const passwordHash = hashPassword_(password);
  const submittedAt = getTodayISO_();
  const pendingId = "PEND-" + new Date().getTime() + "-" + Math.floor(10 + Math.random() * 89);

  appendRowByHeaders_(sheets.pending, HEADERS.Pending, {
    pendingId: pendingId,
    uniqueId: uniqueId,
    name: name,
    phone: phoneDigits,
    email: email,
    plan: plan,
    PasswordHash: passwordHash,
    submittedAt: submittedAt,
    status: "Pending",
    SessionToken: "",
  });

  invalidateCache_();
  return {
    ok: true,
    pending: true,
    pendingId: pendingId,
    memberId: uniqueId,
    uniqueId: uniqueId,
    name: name,
    plan: plan,
    submittedAt: submittedAt,
    status: "Pending",
    message:
      "Registration submitted for approval! Please complete payment at Unique Gym reception so Gagan can approve and activate your account.",
  };
}

/**
 * Owner-initiated direct active member creation (from Desktop App / Owner Mobile App).
 */
function createMember_(data, initialStatus) {
  if (String(initialStatus || "").toLowerCase() === "pending") {
    return registerPendingMember_(data);
  }

  const sheets = ensureSheets_();
  const membersSheet = sheets.members;
  const settings = readSettingsCached_(sheets.settings);

  const name = String(data.name || "").trim();
  if (!name) throw new Error("Full name is required.");

  const rawPhone = String(data.phone || "").trim();
  const phoneDigits = normalizePhone10_(rawPhone);
  if (phoneDigits.length !== 10) {
    throw new Error("A valid 10-digit phone number is required.");
  }

  const email = String(data.email || "").trim().toLowerCase();
  const password = String(data.password || "").trim();

  // Unique Member ID validation or auto-generation
  let uniqueId = normalizeUniqueId_(data.uniqueId || data.memberId || "");
  if (uniqueId) {
    if (!isValidUniqueId_(uniqueId)) {
      throw new Error("Unique Member ID must be 3–24 characters (letters, numbers, hyphens, underscores).");
    }
  } else {
    uniqueId = generateNextIdAcrossSheets_(sheets, "UG-", 1000);
  }

  // Strict Duplicate Protection across BOTH Members AND Pending requests
  assertNoDuplicatePhoneOrId_(sheets, phoneDigits, uniqueId, "");

  const plan = normalizePlan_(data.plan);
  const joinDate = String(data.joinDate || getTodayISO_()).trim();
  const expiryDate = String(
    data.expiryDate || addDaysISO_(joinDate, getPlanDays_(plan, data.customDays))
  ).trim();
  const passwordHash = password ? hashPassword_(password) : "";

  appendRowByHeaders_(membersSheet, HEADERS.Members, {
    memberId: uniqueId,
    name: name,
    phone: phoneDigits,
    email: email,
    plan: plan,
    joinDate: joinDate,
    expiryDate: expiryDate,
    status: "Active",
    UniqueID: uniqueId,
    PasswordHash: passwordHash,
    SessionToken: "",
  });

  const amount = Number(data.amount) || 0;
  if (amount > 0 && data.logPayment !== false) {
    appendPaymentRow_(sheets.payments, {
      memberId: uniqueId,
      memberName: name,
      amount: amount,
      paymentDate: joinDate,
      method: String(data.method || "Cash").trim(),
      notes: String(data.notes || "Initial Membership (" + plan + ")").trim(),
      plan: plan,
    });
  }
  appendNotificationRow_(sheets.notifications, {
    memberId: uniqueId,
    type: "welcome",
    title: "Welcome to " + (settings.GymName || "Unique Gym") + "!",
    message:
      "Your " +
      plan +
      " membership is active! Valid until " +
      formatDisplayDate_(expiryDate) +
      ".",
  });

  invalidateCache_();
  return {
    ok: true,
    memberId: uniqueId,
    uniqueId: uniqueId,
    status: "Active",
    message: "Member " + name + " (" + uniqueId + ") added successfully!",
  };
}

/* ======================== MEMBER LOGIN & OTP ======================== */

function memberLogin_(data) {
  const identifier = String(data.identifier || "").trim();
  const password = String(data.password || "").trim();
  if (!identifier || !password) {
    throw new Error("Please enter your Unique ID / Phone / Email and Password.");
  }

  const sheets = ensureSheets_();
  const match = findAccountByIdentifier_(sheets, identifier);
  if (!match) {
    throw new Error("Account not found. Please check your Unique ID, phone, or email.");
  }

  const storedHash = String(match.obj.PasswordHash || "").trim();
  if (!storedHash) {
    throw new Error(
      "Password not set for this legacy account yet. Please use OTP Login below to access your dashboard."
    );
  }

  if (!verifyPassword_(password, storedHash)) {
    throw new Error("Incorrect password. Please try again or login using OTP.");
  }

  const token = generateSecureToken_();
  const targetSheet = match.source === "pending" ? sheets.pending : sheets.members;
  setCellByHeader_(targetSheet, match.rowNum, "SessionToken", token);
  match.obj.SessionToken = token;

  const dashboard = match.isPending
    ? buildPendingDashboardPayload_(sheets, match.obj)
    : buildMemberDashboardPayload_(sheets, match.obj);

  return {
    ok: true,
    isPending: Boolean(match.isPending),
    token: token,
    dashboard: dashboard,
  };
}

function memberLogout_(data) {
  const token = String((data && data.token) || "").trim();
  if (!token) return { ok: true };

  const sheets = ensureSheets_();
  const match = findAccountByToken_(sheets, token);
  if (match) {
    const targetSheet = match.source === "pending" ? sheets.pending : sheets.members;
    setCellByHeader_(targetSheet, match.rowNum, "SessionToken", "");
  }
  return { ok: true };
}

function requestOtp_(data) {
  const identifier = String(data.identifier || "").trim();
  const purpose = String(data.purpose || "login").trim();
  if (!identifier) {
    throw new Error("Please enter your registered Phone Number, Email, or Unique Member ID.");
  }

  const sheets = ensureSheets_();
  const settings = readSettingsCached_(sheets.settings);
  const match = findAccountByIdentifier_(sheets, identifier);
  if (!match) {
    throw new Error("No member account found for \"" + identifier + "\". Please register first.");
  }

  const member = match.isPending ? sanitizePending_(match.obj) : sanitizeMember_(match.obj);
  const hasEmail = Boolean(member.email && member.email.indexOf("@") !== -1);
  const hasSmsWebhook = Boolean(settings.OtpWebhookUrl && settings.OtpApiKey);
  const hasWaApi = Boolean(
    (settings.WhatsAppWebhookUrl || settings.WhatsAppPhoneNumberId) && settings.WhatsAppApiToken
  );

  if (!hasEmail && !hasSmsWebhook && !hasWaApi) {
    throw new Error(
      "No email address is linked to this account and SMS/WhatsApp OTP API is not configured. Please ask Gagan at Unique Gym reception to update your email."
    );
  }

  // Clean expired OTPs first
  cleanupOtpSheet_(sheets.otp_logs, null);

  const otpCode = String(Math.floor(100000 + Math.random() * 900000));
  const otpHash = sha256Hex_("otp:" + member.uniqueId + ":" + otpCode);
  const now = Date.now();
  const expiresAt = now + OTP_EXPIRY_MS;
  const otpId = "OTP-" + now + "-" + Math.floor(Math.random() * 1000);

  const channelsSent = [];
  const errors = [];

  // 1. Free Email OTP via MailApp
  if (hasEmail) {
    try {
      const gymName = settings.GymName || "Unique Gym";
      const subject = otpCode + " is your " + gymName + " verification OTP";
      const plainBody =
        "Hi " +
        member.name +
        ",\n\n" +
        "Your 6-digit verification OTP for " +
        gymName +
        " (" +
        member.uniqueId +
        ") is: " +
        otpCode +
        "\n\n" +
        "This code expires in 5 minutes. Do not share it with anyone.\n\n" +
        "- " +
        (settings.OwnerName || "Gagan") +
        " (" +
        gymName +
        ")";
      const htmlBody =
        '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:480px;margin:0 auto;background:#090D16;color:#f8fafc;padding:28px;border-radius:16px;border:1px solid #1e293b;">' +
        '<div style="color:#10b981;font-size:12px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;">' +
        escapeHtmlGs_(gymName) +
        " · Verification Code</div>" +
        '<h2 style="margin:12px 0 8px;font-size:20px;color:#ffffff;">Hi ' +
        escapeHtmlGs_(member.name) +
        ",</h2>" +
        '<p style="color:#cbd5e1;font-size:14px;line-height:1.6;margin:0 0 20px;">Use the 6-digit OTP below to verify your membership account (<strong>' +
        escapeHtmlGs_(member.uniqueId) +
        "</strong>):</p>" +
        '<div style="background:#0f172a;border:1px solid #10b981;border-radius:12px;padding:18px;text-align:center;font-size:32px;font-weight:800;letter-spacing:8px;color:#34d399;">' +
        otpCode +
        "</div>" +
        '<p style="color:#94a3b8;font-size:12px;margin:18px 0 0;">Valid for 5 minutes. If you did not request this code, you can ignore this email.</p>' +
        "</div>";

      MailApp.sendEmail({
        to: member.email,
        subject: subject,
        body: plainBody,
        htmlBody: htmlBody,
      });
      channelsSent.push("email");
    } catch (emailErr) {
      errors.push("Email failed: " + emailErr.message);
    }
  }

  // 2. Optional SMS / WhatsApp OTP Webhook (Fast2SMS / custom webhook)
  if (hasSmsWebhook && member.phone) {
    try {
      sendOtpViaWebhook_(settings, member, otpCode);
      channelsSent.push("sms");
    } catch (smsErr) {
      errors.push("SMS webhook failed: " + smsErr.message);
    }
  }

  // 3. Optional WhatsApp Cloud API / Webhook
  if (hasWaApi && member.phone) {
    try {
      const waMsg =
        "Your " +
        (settings.GymName || "Unique Gym") +
        " OTP is " +
        otpCode +
        " (valid for 5 minutes). ID: " +
        member.uniqueId;
      sendWhatsAppApiMessage_(settings, member.phone, waMsg);
      channelsSent.push("whatsapp");
    } catch (waErr) {
      errors.push("WhatsApp failed: " + waErr.message);
    }
  }

  if (channelsSent.length === 0) {
    throw new Error("Could not deliver OTP. " + errors.join(" | "));
  }

  const otpRow = [
    otpId,
    identifier.toLowerCase(),
    member.uniqueId,
    member.email,
    member.phone,
    otpHash,
    purpose,
    String(expiresAt),
    new Date(now).toISOString(),
    "false",
  ];
  const nextRow = sheets.otp_logs.getLastRow() + 1;
  sheets.otp_logs.getRange(nextRow, 1, 1, otpRow.length).setNumberFormat("@").setValues([otpRow]);

  return {
    ok: true,
    maskedEmail: member.email ? maskEmail_(member.email) : "",
    maskedPhone: member.phone ? maskPhone_(member.phone) : "",
    channelsSent: channelsSent,
    expiresInSeconds: 300,
    message:
      channelsSent.indexOf("email") !== -1
        ? "6-digit OTP sent to " + maskEmail_(member.email) + (channelsSent.length > 1 ? " & phone." : ".")
        : "6-digit OTP sent to " + maskPhone_(member.phone) + ".",
  };
}

function verifyOtp_(data) {
  const identifier = String(data.identifier || "").trim();
  const otp = String(data.otp || "").replace(/\D/g, "").trim();
  const newPassword = String(data.newPassword || "").trim();

  if (!identifier || otp.length !== 6) {
    throw new Error("Please enter the 6-digit OTP code.");
  }

  const sheets = ensureSheets_();
  const match = findAccountByIdentifier_(sheets, identifier);
  if (!match) {
    throw new Error("Member account not found.");
  }

  const member = match.isPending ? sanitizePending_(match.obj) : sanitizeMember_(match.obj);
  const expectedHash = sha256Hex_("otp:" + member.uniqueId + ":" + otp);
  const now = Date.now();

  const lastRow = sheets.otp_logs.getLastRow();
  if (lastRow <= 1) {
    throw new Error("OTP expired or not found. Please request a new OTP.");
  }

  const values = sheets.otp_logs.getRange(2, 1, lastRow - 1, HEADERS.OTP_Logs.length).getValues();
  let matchedOtpId = null;
  let expiredMatch = false;

  for (let i = values.length - 1; i >= 0; i--) {
    const rowMemberId = String(values[i][2] || "").trim().toUpperCase();
    const rowHash = String(values[i][5] || "").trim();
    const rowExpiresAt = Number(values[i][7]) || 0;
    const rowUsed = String(values[i][9] || "false").toLowerCase() === "true";

    if (rowMemberId === member.uniqueId.toUpperCase() && !rowUsed && rowHash === expectedHash) {
      if (now <= rowExpiresAt) {
        matchedOtpId = String(values[i][0] || "");
        break;
      } else {
        expiredMatch = true;
      }
    }
  }

  if (!matchedOtpId) {
    if (expiredMatch) {
      throw new Error("This OTP has expired (5-minute limit). Please request a new OTP.");
    }
    throw new Error("Invalid 6-digit OTP. Please check the code and try again.");
  }

  // Auto-clean used & expired OTP rows
  cleanupOtpSheet_(sheets.otp_logs, member.uniqueId);

  // Issue session token (and optionally set password if provided)
  const token = generateSecureToken_();
  const targetSheet = match.source === "pending" ? sheets.pending : sheets.members;
  setCellByHeader_(targetSheet, match.rowNum, "SessionToken", token);
  match.obj.SessionToken = token;

  if (newPassword && newPassword.length >= 4) {
    const hash = hashPassword_(newPassword);
    setCellByHeader_(targetSheet, match.rowNum, "PasswordHash", hash);
    match.obj.PasswordHash = hash;
  }

  const dashboard = match.isPending
    ? buildPendingDashboardPayload_(sheets, match.obj)
    : buildMemberDashboardPayload_(sheets, match.obj);
  return {
    ok: true,
    verified: true,
    isPending: Boolean(match.isPending),
    token: token,
    dashboard: dashboard,
  };
}

function markNotificationsRead_(data) {
  const token = String((data && data.token) || "").trim();
  if (!token) throw new Error("Unauthorized");

  const sheets = ensureSheets_();
  const match = findAccountByToken_(sheets, token);
  if (!match) throw new Error("Session invalid.");
  if (match.isPending) return { ok: true };

  const uniqueId = String(match.obj.UniqueID || match.obj.memberId || "").trim().toUpperCase();
  const notifSheet = sheets.notifications;
  const lastRow = notifSheet.getLastRow();
  if (lastRow <= 1) return { ok: true };

  const values = notifSheet.getRange(2, 1, lastRow - 1, HEADERS.Notifications.length).getValues();
  let changed = false;
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][1] || "").trim().toUpperCase() === uniqueId && String(values[i][6]).toLowerCase() !== "true") {
      values[i][6] = "true";
      changed = true;
    }
  }
  if (changed) {
    notifSheet.getRange(2, 1, values.length, HEADERS.Notifications.length).setValues(values);
  }
  return { ok: true };
}

/* ======================== OWNER MEMBER ACTIONS ======================== */

function approveMember_(data) {
  // Strictly owner-only action — always require valid OWNER_PIN
  verifyOwnerPin_(data.ownerPin);

  const sheets = ensureSheets_();
  const settings = readSettingsCached_(sheets.settings);
  const targetId = String(data.memberId || data.pendingId || data.uniqueId || "").trim();
  if (!targetId) throw new Error("Member ID is required to approve.");

  const pendingMatch = findPendingRowById_(sheets.pending, targetId);
  let legacyMemberMatch = null;
  if (!pendingMatch) {
    legacyMemberMatch = findMemberRowById_(sheets.members, targetId);
    if (!legacyMemberMatch) {
      throw new Error("Pending registration not found: " + targetId);
    }
    if (String(legacyMemberMatch.obj.status || "").trim().toLowerCase() !== "pending") {
      throw new Error("Member " + targetId + " is already approved (" + legacyMemberMatch.obj.status + ").");
    }
  }

  let member;
  const plan = normalizePlan_(data.plan || (pendingMatch ? pendingMatch.obj.plan : legacyMemberMatch.obj.plan));
  const joinDate = String(data.joinDate || getTodayISO_()).trim();
  const expiryDate = String(
    data.expiryDate || addDaysISO_(joinDate, getPlanDays_(plan, data.customDays))
  ).trim();
  const fee = data.amount !== undefined && Number(data.amount) > 0 ? Number(data.amount) : getPlanFee_(plan, settings);
  const method = String(data.method || "Cash").trim();
  const notes = String(data.notes || "Initial Activation (" + plan + ")").trim();

  if (pendingMatch) {
    const rawP = pendingMatch.obj;
    const uniqueId = normalizeUniqueId_(rawP.uniqueId || rawP.pendingId);
    const phoneDigits = normalizePhone10_(rawP.phone);
    const name = String(rawP.name || "").trim();
    const email = String(rawP.email || "").trim().toLowerCase();
    const passwordHash = String(rawP.PasswordHash || "").trim();
    const sessionToken = String(rawP.SessionToken || "").trim();

    // Guard against concurrent duplicate creation in Members
    const existingMembers = readTable_(sheets.members, HEADERS.Members);
    const conflict = existingMembers.some(function (m) {
      const mPhone = normalizePhone10_(m.phone);
      const id1 = String(m.memberId || "").trim().toUpperCase();
      const id2 = String(m.UniqueID || "").trim().toUpperCase();
      return (phoneDigits && mPhone === phoneDigits) || id1 === uniqueId || id2 === uniqueId;
    });
    if (conflict) {
      throw new Error("Cannot approve: a member with this Phone Number or Unique Member ID already exists in Members.");
    }

    // Move pending record into Members sheet as Active while preserving UniqueID, PasswordHash & SessionToken
    appendRowByHeaders_(sheets.members, HEADERS.Members, {
      memberId: uniqueId,
      name: name,
      phone: phoneDigits,
      email: email,
      plan: plan,
      joinDate: joinDate,
      expiryDate: expiryDate,
      status: "Active",
      UniqueID: uniqueId,
      PasswordHash: passwordHash,
      SessionToken: sessionToken,
    });

    // Remove from Pending sheet cleanly
    sheets.pending.deleteRow(pendingMatch.rowNum);

    member = {
      memberId: uniqueId,
      uniqueId: uniqueId,
      name: name,
      phone: phoneDigits,
      email: email,
      plan: plan,
      joinDate: joinDate,
      expiryDate: expiryDate,
      status: "Active",
    };
  } else {
    // Legacy Pending row already inside Members sheet
    member = sanitizeMember_(legacyMemberMatch.obj);
    setCellByHeader_(sheets.members, legacyMemberMatch.rowNum, "plan", plan);
    setCellByHeader_(sheets.members, legacyMemberMatch.rowNum, "joinDate", joinDate);
    setCellByHeader_(sheets.members, legacyMemberMatch.rowNum, "expiryDate", expiryDate);
    setCellByHeader_(sheets.members, legacyMemberMatch.rowNum, "status", "Active");
  }

  // Log initial payment automatically in Payments sheet
  let paymentId = "";
  if (fee > 0) {
    paymentId = appendPaymentRow_(sheets.payments, {
      memberId: member.uniqueId,
      memberName: member.name,
      amount: fee,
      paymentDate: getTodayISO_(),
      method: method,
      notes: notes,
      plan: plan,
    });
  }

  // Save welcome/approved notification so it appears in member dashboard
  appendNotificationRow_(sheets.notifications, {
    memberId: member.uniqueId,
    type: "approved",
    title: "Membership Approved & Activated!",
    message:
      "Welcome to " +
      (settings.GymName || "Unique Gym") +
      "! Gagan has approved your " +
      plan +
      " membership. Valid until " +
      formatDisplayDate_(expiryDate) +
      (fee > 0 ? " (Paid ₹" + fee + " via " + method + ")." : "."),
  });

  // Send approval confirmation email via MailApp.sendEmail()
  let emailSent = false;
  if (member.email && member.email.indexOf("@") !== -1) {
    try {
      sendActivationEmail_(settings, member, plan, expiryDate, fee, paymentId);
      emailSent = true;
    } catch (_e) {
      // Non-blocking
    }
  }

  // Trigger optional WhatsApp webhook / Cloud API if configured
  let whatsappSent = false;
  if (
    member.phone &&
    (settings.WhatsAppWebhookUrl || settings.WhatsAppPhoneNumberId) &&
    settings.WhatsAppApiToken
  ) {
    try {
      const waMsg =
        "Welcome to " +
        (settings.GymName || "Unique Gym") +
        ", " +
        member.name +
        "! Your membership (" +
        member.uniqueId +
        ") has been approved & activated. Plan: " +
        plan +
        " | Valid until: " +
        formatDisplayDate_(expiryDate) +
        (fee > 0 ? " | Paid: ₹" + fee + " (" + method + ")" : "") +
        ". - " +
        (settings.OwnerName || "Gagan");
      sendWhatsAppApiMessage_(settings, member.phone, waMsg);
      whatsappSent = true;
    } catch (_e) {
      // Non-blocking
    }
  }

  invalidateCache_();
  return {
    ok: true,
    memberId: member.uniqueId,
    uniqueId: member.uniqueId,
    status: "Active",
    plan: plan,
    joinDate: joinDate,
    expiryDate: expiryDate,
    amount: fee,
    paymentId: paymentId,
    emailSent: emailSent,
    whatsappSent: whatsappSent,
  };
}

function rejectMember_(data) {
  verifyOwnerPin_(data.ownerPin);
  const sheets = ensureSheets_();
  const targetId = String(data.memberId || data.pendingId || data.uniqueId || "").trim();
  if (!targetId) throw new Error("Pending request ID is required.");

  const pendingMatch = findPendingRowById_(sheets.pending, targetId);
  if (pendingMatch) {
    const uid = String(pendingMatch.obj.uniqueId || pendingMatch.obj.pendingId || targetId).trim();
    sheets.pending.deleteRow(pendingMatch.rowNum);
    cleanupNotificationsForMember_(sheets.notifications, uid);
    cleanupOtpSheet_(sheets.otp_logs, uid);
    invalidateCache_();
    return {
      ok: true,
      deletedMemberId: uid,
      message: "Pending registration rejected & removed. Phone number and Unique Member ID are now available again.",
    };
  }

  // Fallback: legacy Pending row in Members sheet
  const legacyMatch = findMemberRowById_(sheets.members, targetId);
  if (!legacyMatch) throw new Error("Pending registration not found: " + targetId);
  if (String(legacyMatch.obj.status || "").trim().toLowerCase() !== "pending") {
    throw new Error("Cannot reject an already active member. Use Delete Member instead.");
  }

  const member = sanitizeMember_(legacyMatch.obj);
  sheets.members.deleteRow(legacyMatch.rowNum);
  cleanupNotificationsForMember_(sheets.notifications, member.uniqueId);
  cleanupOtpSheet_(sheets.otp_logs, member.uniqueId);
  invalidateCache_();

  return {
    ok: true,
    deletedMemberId: member.uniqueId,
    message: "Pending registration rejected & removed. Phone number and Unique Member ID are now available again.",
  };
}

function renewMembership_(data) {
  verifyOwnerPin_(data.ownerPin);

  const sheets = ensureSheets_();
  const settings = readSettingsCached_(sheets.settings);
  const match = findMemberRowById_(sheets.members, data.memberId);
  if (!match) throw new Error("Member not found: " + data.memberId);

  const member = sanitizeMember_(match.obj);
  const plan = normalizePlan_(data.plan || member.plan);
  const days = getPlanDays_(plan, data.customDays);
  const today = getTodayISO_();
  const startBase =
    data.startDate
      ? String(data.startDate).trim()
      : member.expiryDate && member.expiryDate > today
      ? member.expiryDate
      : today;
  const newExpiry = data.expiryDate ? String(data.expiryDate).trim() : addDaysISO_(startBase, days);
  const amount =
    data.amount !== undefined && Number(data.amount) > 0
      ? Number(data.amount)
      : getPlanFee_(plan, settings);
  const method = String(data.method || "Cash").trim();
  const notes = String(data.notes || "Renewal (" + plan + ")").trim();

  // Update Members row: plan (col 5), expiryDate (col 7), status (col 8)
  sheets.members.getRange(match.rowNum, 5).setNumberFormat("@").setValue(plan);
  sheets.members.getRange(match.rowNum, 7, 1, 2).setNumberFormat("@").setValues([[newExpiry, "Active"]]);

  // Add entry to Payments sheet
  const paymentId = appendPaymentRow_(sheets.payments, {
    memberId: member.uniqueId,
    memberName: member.name,
    amount: amount,
    paymentDate: today,
    method: method,
    notes: notes,
    plan: plan,
  });

  // Add renewal notification to member's dashboard inbox
  const formattedExpiry = formatDisplayDate_(newExpiry);
  appendNotificationRow_(sheets.notifications, {
    memberId: member.uniqueId,
    type: "renewal",
    title: "Membership Renewed!",
    message:
      "Your membership has been renewed! Plan: " +
      plan +
      " (₹" +
      amount +
      " via " +
      method +
      "). New validity: " +
      formattedExpiry +
      ". Receipt: " +
      paymentId,
  });

  // Send renewal confirmation email automatically
  let emailSent = false;
  if (member.email && member.email.indexOf("@") !== -1) {
    try {
      sendRenewalEmail_(settings, member, plan, newExpiry, amount, method, paymentId);
      emailSent = true;
    } catch (_e) {
      // non-blocking
    }
  }

  // Optional WhatsApp Cloud API / Webhook confirmation
  let whatsappSent = false;
  if (
    member.phone &&
    (settings.WhatsAppWebhookUrl || settings.WhatsAppPhoneNumberId) &&
    settings.WhatsAppApiToken
  ) {
    try {
      const waText =
        "Hi " +
        member.name +
        ", your " +
        (settings.GymName || "Unique Gym") +
        " membership (" +
        member.uniqueId +
        ") has been renewed! Plan: " +
        plan +
        " | Paid: ₹" +
        amount +
        " | New validity: " +
        formattedExpiry +
        ". - " +
        (settings.OwnerName || "Gagan");
      sendWhatsAppApiMessage_(settings, member.phone, waText);
      whatsappSent = true;
    } catch (_e) {
      // non-blocking
    }
  }

  invalidateCache_();
  return {
    ok: true,
    memberId: member.uniqueId,
    plan: plan,
    expiryDate: newExpiry,
    amount: amount,
    paymentId: paymentId,
    emailSent: emailSent,
    whatsappSent: whatsappSent,
  };
}

function deleteMember_(data) {
  verifyOwnerPin_(data.ownerPin);

  const sheets = ensureSheets_();
  const match = findMemberRowById_(sheets.members, data.memberId);
  if (!match) throw new Error("Member not found: " + data.memberId);

  const member = sanitizeMember_(match.obj);

  // Permanently delete from Members (invalidates sessionToken, frees phone & UniqueID)
  sheets.members.deleteRow(match.rowNum);

  // Clean up member's OTP logs & notifications
  cleanupOtpSheet_(sheets.otp_logs, member.uniqueId);
  cleanupNotificationsForMember_(sheets.notifications, member.uniqueId);

  invalidateCache_();
  return {
    ok: true,
    deletedMemberId: member.uniqueId,
    deletedName: member.name,
    message: "Member " + member.name + " (" + member.uniqueId + ") permanently deleted.",
  };
}

function updateMemberStatus_(data) {
  verifyOwnerPin_(data.ownerPin);
  const sheets = ensureSheets_();
  const settings = readSettingsCached_(sheets.settings);
  const match = findMemberRowById_(sheets.members, data.memberId);
  if (!match) throw new Error("Member not found: " + data.memberId);

  const member = sanitizeMember_(match.obj);
  const nextStatus = String(data.status || member.status || "Active").trim();
  const nextExpiry = data.expiryDate ? String(data.expiryDate).trim() : String(member.expiryDate || "").trim();
  const nextPlan = data.plan ? normalizePlan_(data.plan) : member.plan;

  sheets.members.getRange(match.rowNum, 5).setNumberFormat("@").setValue(nextPlan);
  sheets.members.getRange(match.rowNum, 7, 1, 2).setNumberFormat("@").setValues([[nextExpiry, nextStatus]]);

  if (member.status === "Pending" && nextStatus === "Active") {
    appendNotificationRow_(sheets.notifications, {
      memberId: member.uniqueId,
      type: "approved",
      title: "Membership Activated!",
      message:
        "Welcome to " +
        (settings.GymName || "Unique Gym") +
        "! Your membership is active until " +
        formatDisplayDate_(nextExpiry) +
        ".",
    });
  } else if (data.expiryDate && data.expiryDate !== member.expiryDate && nextStatus === "Active") {
    appendNotificationRow_(sheets.notifications, {
      memberId: member.uniqueId,
      type: "renewal",
      title: "Membership Renewed!",
      message: "Your membership has been renewed! New validity: " + formatDisplayDate_(nextExpiry) + ".",
    });
  }

  invalidateCache_();
  return { ok: true, memberId: member.uniqueId, status: nextStatus, expiryDate: nextExpiry, plan: nextPlan };
}

function ownerEditMember_(data) {
  verifyOwnerPin_(data.ownerPin);

  const sheets = ensureSheets_();
  const match = findMemberRowById_(sheets.members, data.memberId);
  if (!match) throw new Error("Member not found: " + data.memberId);

  const cur = match.obj;
  const nextName = data.name ? String(data.name).trim() : String(cur.name || "");
  const nextPhone = data.phone ? normalizePhone10_(data.phone) : String(cur.phone || "");
  const nextEmail = data.email !== undefined ? String(data.email).trim().toLowerCase() : String(cur.email || "");
  const nextPlan = data.plan ? normalizePlan_(data.plan) : normalizePlan_(cur.plan);
  const nextJoin = data.joinDate ? String(data.joinDate).trim() : String(cur.joinDate || "");
  const nextExpiry = data.expiryDate ? String(data.expiryDate).trim() : String(cur.expiryDate || "");
  const nextStatus = data.status ? String(data.status).trim() : String(cur.status || "Active");

  // If phone changed, verify no duplicate across BOTH Members and Pending
  if (nextPhone && nextPhone !== normalizePhone10_(cur.phone)) {
    const all = readTable_(sheets.members, HEADERS.Members);
    const conflict = all.some(function (m) {
      return (
        String(m.memberId || "").toUpperCase() !== String(cur.memberId || "").toUpperCase() &&
        normalizePhone10_(m.phone) === nextPhone
      );
    });
    const allPending = readTable_(sheets.pending, HEADERS.Pending);
    const pendingConflict = allPending.some(function (p) {
      return normalizePhone10_(p.phone) === nextPhone;
    });
    if (conflict || pendingConflict) {
      throw new Error("Another member or pending registration already uses phone number " + nextPhone + ".");
    }
  }

  sheets.members
    .getRange(match.rowNum, 2, 1, 7)
    .setNumberFormat("@")
    .setValues([[nextName, nextPhone, nextEmail, nextPlan, nextJoin, nextExpiry, nextStatus]]);

  if (data.newPassword && String(data.newPassword).trim().length >= 4) {
    const hash = hashPassword_(String(data.newPassword).trim());
    sheets.members.getRange(match.rowNum, 10).setNumberFormat("@").setValue(hash);
  }

  invalidateCache_();
  return {
    ok: true,
    memberId: cur.UniqueID || cur.memberId,
    name: nextName,
    phone: nextPhone,
    email: nextEmail,
    plan: nextPlan,
    joinDate: nextJoin,
    expiryDate: nextExpiry,
    status: nextStatus,
  };
}

/* ======================== PAYMENTS, ATTENDANCE & SETTINGS ======================== */

function addPayment_(data) {
  const sheets = ensureSheets_();
  const paymentId = appendPaymentRow_(sheets.payments, {
    memberId: String(data.memberId || "").trim(),
    memberName: String(data.memberName || "").trim(),
    amount: Number(data.amount) || 0,
    paymentDate: String(data.paymentDate || getTodayISO_()).trim(),
    method: String(data.method || "Cash").trim(),
    notes: String(data.notes || "").trim(),
    plan: data.plan ? normalizePlan_(data.plan) : "",
  });

  invalidateCache_();
  return { ok: true, paymentId: paymentId };
}

function appendPaymentRow_(paymentsSheet, p) {
  const paymentId = "PAY-" + new Date().getTime() + "-" + Math.floor(10 + Math.random() * 89);
  const row = [
    paymentId,
    String(p.memberId || "").trim(),
    String(p.memberName || "").trim(),
    Number(p.amount) || 0,
    String(p.paymentDate || getTodayISO_()).trim(),
    String(p.method || "Cash").trim(),
    String(p.notes || "").trim(),
    String(p.plan || "").trim(),
  ];
  const nextRow = paymentsSheet.getLastRow() + 1;
  paymentsSheet.getRange(nextRow, 1, 1, row.length).setValues([row]);
  paymentsSheet.getRange(nextRow, 5).setNumberFormat("@");
  return paymentId;
}

function markAttendance_(data) {
  const sheets = ensureSheets_();
  const attendance = sheets.attendance;
  const memberId = String(data.memberId || "").trim();
  const dateStr = String(data.date || getTodayISO_()).trim();

  const lastRow = attendance.getLastRow();
  if (lastRow > 1) {
    const existing = attendance.getRange(2, 1, lastRow - 1, HEADERS.Attendance.length).getValues();
    for (let i = 0; i < existing.length; i++) {
      const rowMember = String(existing[i][1] || "").trim().toUpperCase();
      const rowDate = formatCellDate_(existing[i][3]);
      if (rowMember === memberId.toUpperCase() && rowDate === dateStr) {
        throw new Error("Member is already checked in on " + dateStr + ".");
      }
    }
  }

  const logId = "ATT-" + new Date().getTime();
  const row = [
    logId,
    memberId,
    String(data.memberName || "").trim(),
    dateStr,
    String(data.checkInTime || "").trim(),
  ];

  const nextRow = attendance.getLastRow() + 1;
  attendance.getRange(nextRow, 1, 1, row.length).setNumberFormat("@").setValues([row]);
  invalidateCache_();
  return { ok: true, logId: logId };
}

function ownerEditAttendance_(data) {
  verifyOwnerPin_(data.ownerPin);

  const sheets = ensureSheets_();
  const attendance = sheets.attendance;
  const targetLogId = String(data.logId || "").trim().toUpperCase();
  if (!targetLogId) throw new Error("logId is required.");

  const lastRow = attendance.getLastRow();
  if (lastRow <= 1) throw new Error("Attendance log not found: " + targetLogId);

  const values = attendance.getRange(2, 1, lastRow - 1, HEADERS.Attendance.length).getValues();
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][0] || "").trim().toUpperCase() === targetLogId) {
      const rowNum = i + 2;
      const nextDate = data.date ? String(data.date).trim() : formatCellDate_(values[i][3]);
      const nextTime = data.checkInTime ? String(data.checkInTime).trim() : String(values[i][4] || "");
      attendance.getRange(rowNum, 4, 1, 2).setNumberFormat("@").setValues([[nextDate, nextTime]]);
      invalidateCache_();
      return { ok: true, logId: values[i][0], date: nextDate, checkInTime: nextTime };
    }
  }
  throw new Error("Attendance log not found: " + targetLogId);
}

function updateSettings_(data) {
  verifyOwnerPin_(data.ownerPin);

  const sheets = ensureSheets_();
  const current = readSettingsFromSheet_(sheets.settings);
  const incoming = data.settings || {};
  const keys = Object.keys(DEFAULT_SETTINGS);

  const rows = keys.map(function (key) {
    let val = current[key];
    if (incoming[key] !== undefined && incoming[key] !== null) {
      // For secret keys, keep existing value if UI sends empty placeholder "__KEEP__"
      if (SECRET_SETTING_KEYS.indexOf(key) !== -1 && incoming[key] === "__KEEP__") {
        val = current[key];
      } else {
        val = typeof DEFAULT_SETTINGS[key] === "number" ? Number(incoming[key]) : String(incoming[key]).trim();
      }
    }
    return [key, val];
  });

  sheets.settings.clearContents();
  sheets.settings.getRange(1, 1, 1, 2).setValues([HEADERS.Settings]);
  sheets.settings.getRange(2, 1, rows.length, 2).setValues(rows);

  invalidateCache_();
  const updated = readSettingsCached_(sheets.settings);
  return { ok: true, settings: sanitizeSettingsForClient_(updated) };
}

/* ======================== AUTO & BULK EXPIRY REMINDERS ======================== */

/**
 * Automatic daily expiry reminder job (run at 9:00 AM IST via setupDailyTrigger).
 * Detects members expiring in 3 days, 1 day, or today (0 days).
 * Prevents duplicate reminders on the same day via Reminder_Logs.
 */
function runDailyExpiryReminders() {
  const sheets = ensureSheets_();
  const settings = readSettingsCached_(sheets.settings);
  const members = readTable_(sheets.members, HEADERS.Members).map(sanitizeMember_);
  const logs = readTable_(sheets.reminder_logs, HEADERS.Reminder_Logs);
  const today = getTodayISO_();

  const alreadySentToday = {};
  for (let i = 0; i < logs.length; i++) {
    if (String(logs[i].sentDate || "") === today) {
      alreadySentToday[String(logs[i].memberId || "").toUpperCase()] = true;
    }
  }

  const targetDays = { 3: true, 1: true, 0: true };
  let sentCount = 0;
  let skippedCount = 0;

  for (let i = 0; i < members.length; i++) {
    const m = members[i];
    const eff = computeEffectiveStatus_(m, today);
    if (eff !== "Active") continue;

    const daysLeft = daysBetweenISO_(today, m.expiryDate);
    if (daysLeft === null || !targetDays[daysLeft]) continue;

    if (alreadySentToday[String(m.uniqueId || "").toUpperCase()]) {
      skippedCount++;
      continue;
    }

    const res = dispatchReminderToMember_(sheets, settings, m, daysLeft, today);
    if (res.sent) {
      sentCount++;
      alreadySentToday[String(m.uniqueId || "").toUpperCase()] = true;
    }
  }

  invalidateCache_();
  Logger.log("Daily reminders completed. Sent: " + sentCount + ", Skipped (already sent): " + skippedCount);
  return { ok: true, sentCount: sentCount, skippedCount: skippedCount };
}

/**
 * Owner 1-Click Bulk Fee Reminders endpoint.
 * Sends Email + configured WhatsApp API reminders to all selected members in one batch call.
 */
function sendBulkReminders_(data) {
  verifyOwnerPin_(data.ownerPin);

  const memberIds = Array.isArray(data.memberIds) ? data.memberIds : [];
  if (memberIds.length === 0) {
    throw new Error("Please select at least one member to send reminders.");
  }

  const sheets = ensureSheets_();
  const settings = readSettingsCached_(sheets.settings);
  const allMembers = readTable_(sheets.members, HEADERS.Members).map(sanitizeMember_);
  const today = getTodayISO_();

  const targetMap = {};
  for (let i = 0; i < memberIds.length; i++) {
    targetMap[String(memberIds[i] || "").trim().toUpperCase()] = true;
  }

  let emailSent = 0;
  let whatsappSent = 0;
  let skippedCount = 0;
  const results = [];

  for (let i = 0; i < allMembers.length; i++) {
    const m = allMembers[i];
    const idKey = String(m.uniqueId || m.memberId || "").trim().toUpperCase();
    if (!targetMap[idKey]) continue;

    const daysLeft = daysBetweenISO_(today, m.expiryDate);
    const res = dispatchReminderToMember_(sheets, settings, m, daysLeft, today);
    if (res.emailSent) emailSent++;
    if (res.whatsappSent) whatsappSent++;
    if (!res.sent) skippedCount++;

    results.push({
      memberId: m.uniqueId,
      name: m.name,
      emailSent: res.emailSent,
      whatsappSent: res.whatsappSent,
      note: res.details,
    });
  }

  invalidateCache_();
  return {
    ok: true,
    totalSelected: results.length,
    emailSent: emailSent,
    whatsappSent: whatsappSent,
    skippedCount: skippedCount,
    hasWhatsAppApi: Boolean(
      (settings.WhatsAppWebhookUrl || settings.WhatsAppPhoneNumberId) && settings.WhatsAppApiToken
    ),
    results: results,
  };
}

function dispatchReminderToMember_(sheets, settings, member, daysLeft, today) {
  const gymName = settings.GymName || "Unique Gym";
  const ownerName = settings.OwnerName || "Gagan";
  const fee = getPlanFee_(member.plan, settings);
  const expDisplay = formatDisplayDate_(member.expiryDate);

  let urgencyText = "";
  if (daysLeft === null) {
    urgencyText = "is due for renewal";
  } else if (daysLeft < 0) {
    urgencyText = "expired on " + expDisplay + " (" + Math.abs(daysLeft) + " days ago)";
  } else if (daysLeft === 0) {
    urgencyText = "expires TODAY (" + expDisplay + ")";
  } else if (daysLeft === 1) {
    urgencyText = "expires TOMORROW (" + expDisplay + ")";
  } else {
    urgencyText = "expires in " + daysLeft + " days (" + expDisplay + ")";
  }

  const channels = [];
  const notes = [];
  let emailSent = false;
  let whatsappSent = false;

  // 1. Send Gmail reminder via MailApp
  if (member.email && member.email.indexOf("@") !== -1) {
    try {
      const subject = "Membership Renewal Reminder — " + gymName + " (" + member.uniqueId + ")";
      const plainBody =
        "Hi " +
        member.name +
        ",\n\n" +
        "This is a friendly reminder that your " +
        member.plan +
        " membership at " +
        gymName +
        " (ID: " +
        member.uniqueId +
        ") " +
        urgencyText +
        ".\n" +
        "Renewal Fee: ₹" +
        fee +
        "\n\n" +
        "Please contact " +
        ownerName +
        " at " +
        gymName +
        " reception to renew your membership and continue your workouts without interruption.\n" +
        (settings.OwnerPhone ? "Reception Contact: " + settings.OwnerPhone + "\n" : "") +
        "\nGym Timings:\n" +
        "Morning: " +
        settings.MorningDays +
        " | " +
        settings.MorningTiming +
        " (" +
        settings.MorningClosedDay +
        " Morning Closed)\n" +
        "Evening: " +
        settings.EveningDays +
        " | " +
        settings.EveningTiming +
        " (" +
        settings.EveningClosedDay +
        " Evening Closed)\n\n" +
        "Best regards,\n" +
        ownerName +
        " — " +
        gymName;

      const htmlBody =
        '<div style="font-family:Segoe UI,Arial,sans-serif;max-width:520px;margin:0 auto;background:#090D16;color:#f8fafc;padding:28px;border-radius:16px;border:1px solid #1e293b;">' +
        '<div style="color:#10b981;font-size:12px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;">' +
        escapeHtmlGs_(gymName) +
        " · Membership Reminder</div>" +
        '<h2 style="margin:12px 0 8px;font-size:20px;color:#ffffff;">Hi ' +
        escapeHtmlGs_(member.name) +
        ",</h2>" +
        '<p style="color:#cbd5e1;font-size:14px;line-height:1.6;">Your <strong>' +
        escapeHtmlGs_(member.plan) +
        "</strong> membership (ID: <strong>" +
        escapeHtmlGs_(member.uniqueId) +
        "</strong>) " +
        escapeHtmlGs_(urgencyText) +
        ".</p>" +
        '<div style="background:#0f172a;border:1px solid #334155;border-radius:12px;padding:14px 16px;margin:16px 0;">' +
        '<div style="font-size:13px;color:#94a3b8;">Expiry Date: <strong style="color:#f8fafc;">' +
        escapeHtmlGs_(expDisplay) +
        "</strong></div>" +
        '<div style="font-size:13px;color:#94a3b8;margin-top:6px;">Renewal Fee: <strong style="color:#34d399;">₹' +
        fee +
        "</strong></div>" +
        "</div>" +
        '<p style="color:#cbd5e1;font-size:13px;line-height:1.5;">Please visit <strong>' +
        escapeHtmlGs_(ownerName) +
        "</strong> at " +
        escapeHtmlGs_(gymName) +
        " reception to renew your plan." +
        (settings.OwnerPhone ? " Contact: <strong>" + escapeHtmlGs_(settings.OwnerPhone) + "</strong>." : "") +
        "</p>" +
        "</div>";

      MailApp.sendEmail({
        to: member.email,
        subject: subject,
        body: plainBody,
        htmlBody: htmlBody,
      });
      emailSent = true;
      channels.push("Email");
    } catch (err) {
      notes.push("Email err: " + err.message);
    }
  } else {
    notes.push("No email");
  }

  // 2. Send WhatsApp via Cloud API or Webhook if configured
  if (
    member.phone &&
    (settings.WhatsAppWebhookUrl || settings.WhatsAppPhoneNumberId) &&
    settings.WhatsAppApiToken
  ) {
    try {
      const waMsg =
        "Hi " +
        member.name +
        " (" +
        member.uniqueId +
        "), your " +
        member.plan +
        " membership at " +
        gymName +
        " " +
        urgencyText +
        ". Renewal fee: ₹" +
        fee +
        ". Please renew at reception with " +
        ownerName +
        ".";
      sendWhatsAppApiMessage_(settings, member.phone, waMsg);
      whatsappSent = true;
      channels.push("WhatsApp");
    } catch (err) {
      notes.push("WA err: " + err.message);
    }
  }

  // Save in-app reminder notification too
  appendNotificationRow_(sheets.notifications, {
    memberId: member.uniqueId,
    type: "reminder",
    title: daysLeft !== null && daysLeft < 0 ? "Membership Expired" : "Renewal Reminder",
    message:
      "Your " +
      member.plan +
      " membership " +
      urgencyText +
      ". Please contact " +
      ownerName +
      " at " +
      gymName +
      " reception to renew.",
  });

  // Log in Reminder_Logs
  const reminderId = "REM-" + new Date().getTime() + "-" + Math.floor(10 + Math.random() * 89);
  const status = channels.length > 0 ? "Sent" : "InAppOnly";
  const logRow = [
    reminderId,
    member.uniqueId,
    member.name,
    member.phone,
    member.email,
    member.expiryDate,
    channels.length > 0 ? channels.join("+") : "InApp",
    today,
    status,
    notes.join("; "),
  ];
  const nextRow = sheets.reminder_logs.getLastRow() + 1;
  sheets.reminder_logs.getRange(nextRow, 1, 1, logRow.length).setNumberFormat("@").setValues([logRow]);

  return {
    sent: emailSent || whatsappSent,
    emailSent: emailSent,
    whatsappSent: whatsappSent,
    details: channels.length > 0 ? "Sent via " + channels.join(" & ") : notes.join("; ") || "In-app notice logged",
  };
}

/* ======================== EXTERNAL API / EMAIL HELPERS ======================== */

function sendOtpViaWebhook_(settings, member, otpCode) {
  const url = String(settings.OtpWebhookUrl || "").trim();
  const apiKey = String(settings.OtpApiKey || "").trim();
  if (!url || !apiKey) return;

  // Support Fast2SMS directly if URL mentions fast2sms, else generic JSON POST webhook
  if (url.toLowerCase().indexOf("fast2sms") !== -1) {
    const resp = UrlFetchApp.fetch(url, {
      method: "post",
      contentType: "application/json",
      headers: { authorization: apiKey },
      payload: JSON.stringify({
        variables_values: otpCode,
        route: "otp",
        numbers: normalizePhone10_(member.phone),
      }),
      muteHttpExceptions: true,
    });
    if (resp.getResponseCode() >= 400) {
      throw new Error("Fast2SMS HTTP " + resp.getResponseCode());
    }
    return;
  }

  const resp = UrlFetchApp.fetch(url, {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + apiKey },
    payload: JSON.stringify({
      phone: "91" + normalizePhone10_(member.phone),
      otp: otpCode,
      memberName: member.name,
      memberId: member.uniqueId,
      gymName: settings.GymName || "Unique Gym",
    }),
    muteHttpExceptions: true,
  });
  if (resp.getResponseCode() >= 400) {
    throw new Error("OTP Webhook HTTP " + resp.getResponseCode());
  }
}

function sendWhatsAppApiMessage_(settings, phone, messageText) {
  const token = String(settings.WhatsAppApiToken || "").trim();
  const webhookUrl = String(settings.WhatsAppWebhookUrl || "").trim();
  const phoneNumberId = String(settings.WhatsAppPhoneNumberId || "").trim();
  const recipient = "91" + normalizePhone10_(phone);

  if (phoneNumberId && token) {
    // Official Meta WhatsApp Cloud API
    const metaUrl = "https://graph.facebook.com/v19.0/" + encodeURIComponent(phoneNumberId) + "/messages";
    const resp = UrlFetchApp.fetch(metaUrl, {
      method: "post",
      contentType: "application/json",
      headers: { Authorization: "Bearer " + token },
      payload: JSON.stringify({
        messaging_product: "whatsapp",
        to: recipient,
        type: "text",
        text: { body: messageText },
      }),
      muteHttpExceptions: true,
    });
    if (resp.getResponseCode() >= 400) {
      throw new Error("Meta WhatsApp HTTP " + resp.getResponseCode());
    }
    return;
  }

  if (webhookUrl && token) {
    const resp = UrlFetchApp.fetch(webhookUrl, {
      method: "post",
      contentType: "application/json",
      headers: { Authorization: "Bearer " + token },
      payload: JSON.stringify({
        phone: recipient,
        message: messageText,
        gymName: settings.GymName || "Unique Gym",
      }),
      muteHttpExceptions: true,
    });
    if (resp.getResponseCode() >= 400) {
      throw new Error("WhatsApp Webhook HTTP " + resp.getResponseCode());
    }
  }
}

function sendRenewalEmail_(settings, member, plan, newExpiry, amount, method, paymentId) {
  const gymName = settings.GymName || "Unique Gym";
  const ownerName = settings.OwnerName || "Gagan";
  const expText = formatDisplayDate_(newExpiry);
  const subject = "Membership Renewed — " + gymName + " (" + member.uniqueId + ")";
  const body =
    "Hi " +
    member.name +
    ",\n\n" +
    "Your membership at " +
    gymName +
    " has been renewed!\n" +
    "Unique Member ID: " +
    member.uniqueId +
    "\nPlan: " +
    plan +
    "\nAmount Paid: ₹" +
    amount +
    " (" +
    method +
    ")\nNew Validity: " +
    expText +
    "\nReceipt ID: " +
    paymentId +
    "\n\nThank you for training with us!\n- " +
    ownerName +
    " (" +
    gymName +
    ")";

  MailApp.sendEmail({
    to: member.email,
    subject: subject,
    body: body,
  });
}

function sendActivationEmail_(settings, member, plan, expiryDate, fee, paymentId) {
  const gymName = settings.GymName || "Unique Gym";
  const ownerName = settings.OwnerName || "Gagan";
  const subject = "Welcome to " + gymName + "! Membership Activated (" + member.uniqueId + ")";
  const body =
    "Hi " +
    member.name +
    ",\n\n" +
    "Welcome to " +
    gymName +
    "! Your membership is now ACTIVE.\n" +
    "Unique Member ID: " +
    member.uniqueId +
    "\nPlan: " +
    plan +
    "\nValid Until: " +
    formatDisplayDate_(expiryDate) +
    (fee ? "\nFee Logged: ₹" + fee + (paymentId ? " (Receipt: " + paymentId + ")" : "") : "") +
    "\n\nMorning Timings: " +
    settings.MorningDays +
    " | " +
    settings.MorningTiming +
    " (" +
    settings.MorningClosedDay +
    " Morning Closed)" +
    "\nEvening Timings: " +
    settings.EveningDays +
    " | " +
    settings.EveningTiming +
    " (" +
    settings.EveningClosedDay +
    " Evening Closed)\n\n" +
    "- " +
    ownerName +
    " (" +
    gymName +
    ")";

  MailApp.sendEmail({
    to: member.email,
    subject: subject,
    body: body,
  });
}

/* ======================== SHEET & LOOKUP HELPERS ======================== */

function ensureSheets_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const out = {};

  Object.keys(SHEETS).forEach(function (k) {
    const name = SHEETS[k];
    const expectedHeaders = HEADERS[name];
    let sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
    }

    if (sheet.getLastRow() === 0) {
      sheet.appendRow(expectedHeaders);
      sheet.getRange(1, 1, 1, expectedHeaders.length).setFontWeight("bold");
      sheet.setFrozenRows(1);
    } else {
      // Auto-migrate missing columns cleanly without touching existing member data
      const lastCol = Math.max(sheet.getLastColumn(), 1);
      const existingHeaders = sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
        return String(h || "").trim();
      });
      const missing = [];
      for (let i = 0; i < expectedHeaders.length; i++) {
        if (existingHeaders.indexOf(expectedHeaders[i]) === -1) {
          missing.push(expectedHeaders[i]);
        }
      }
      if (missing.length > 0) {
        const startCol = existingHeaders.length + 1;
        sheet.getRange(1, startCol, 1, missing.length).setValues([missing]).setFontWeight("bold");
      }
    }

    out[k.toLowerCase()] = sheet;
  });

  // Ensure all default settings keys exist (preserving existing custom values)
  const settingsSheet = out.settings;
  const existingMap = {};
  if (settingsSheet.getLastRow() > 1) {
    const vals = settingsSheet.getDataRange().getValues();
    for (let i = 1; i < vals.length; i++) {
      const key = String(vals[i][0] || "").trim();
      if (key) existingMap[key] = true;
    }
  }
  const missingSettings = [];
  Object.keys(DEFAULT_SETTINGS).forEach(function (key) {
    if (!existingMap[key]) {
      missingSettings.push([key, DEFAULT_SETTINGS[key]]);
    }
  });
  if (missingSettings.length > 0) {
    const startRow = Math.max(settingsSheet.getLastRow() + 1, 2);
    settingsSheet.getRange(startRow, 1, missingSettings.length, 2).setValues(missingSettings);
  }

  return out;
}

function readTable_(sheet, expectedHeaders) {
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) return [];

  const headerRow = values[0].map(function (h) {
    return String(h || "").trim();
  });
  const colIndexMap = {};
  for (let c = 0; c < headerRow.length; c++) {
    if (headerRow[c]) colIndexMap[headerRow[c]] = c;
  }

  const items = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (!row[0] && !row[1]) continue;
    const obj = {};
    for (let h = 0; h < expectedHeaders.length; h++) {
      const key = expectedHeaders[h];
      const colIdx = colIndexMap[key] !== undefined ? colIndexMap[key] : h;
      const cell = colIdx < row.length ? row[colIdx] : "";
      obj[key] = cell instanceof Date ? formatCellDate_(cell) : cell;
    }
    items.push(obj);
  }
  return items;
}

function findMemberRowById_(membersSheet, targetId) {
  const needle = String(targetId || "").trim().toUpperCase();
  if (!needle) return null;
  const rows = readTableWithRowNums_(membersSheet, HEADERS.Members);
  for (let i = 0; i < rows.length; i++) {
    const m = rows[i].obj;
    if (
      String(m.memberId || "").trim().toUpperCase() === needle ||
      String(m.UniqueID || "").trim().toUpperCase() === needle
    ) {
      return rows[i];
    }
  }
  return null;
}

function findMemberRowByIdentifier_(membersSheet, identifier) {
  const raw = String(identifier || "").trim();
  const upper = raw.toUpperCase();
  const lower = raw.toLowerCase();
  const phone10 = normalizePhone10_(raw);

  const rows = readTableWithRowNums_(membersSheet, HEADERS.Members);
  for (let i = 0; i < rows.length; i++) {
    const m = rows[i].obj;
    const id1 = String(m.memberId || "").trim().toUpperCase();
    const id2 = String(m.UniqueID || "").trim().toUpperCase();
    const mEmail = String(m.email || "").trim().toLowerCase();
    const mPhone = normalizePhone10_(m.phone);

    if (id1 === upper || (id2 && id2 === upper)) return rows[i];
    if (mEmail && mEmail === lower) return rows[i];
    if (phone10.length === 10 && mPhone === phone10) return rows[i];
  }
  return null;
}

function findMemberRowByToken_(membersSheet, token) {
  const needle = String(token || "").trim();
  if (!needle) return null;
  const rows = readTableWithRowNums_(membersSheet, HEADERS.Members);
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i].obj.SessionToken || "").trim() === needle) {
      return rows[i];
    }
  }
  return null;
}

function findPendingRowById_(pendingSheet, targetId) {
  const needle = String(targetId || "").trim().toUpperCase();
  if (!needle) return null;
  const rows = readTableWithRowNums_(pendingSheet, HEADERS.Pending);
  for (let i = 0; i < rows.length; i++) {
    const p = rows[i].obj;
    if (
      String(p.uniqueId || "").trim().toUpperCase() === needle ||
      String(p.pendingId || "").trim().toUpperCase() === needle
    ) {
      return rows[i];
    }
  }
  return null;
}

function findPendingRowByIdentifier_(pendingSheet, identifier) {
  const raw = String(identifier || "").trim();
  const upper = raw.toUpperCase();
  const lower = raw.toLowerCase();
  const phone10 = normalizePhone10_(raw);

  const rows = readTableWithRowNums_(pendingSheet, HEADERS.Pending);
  for (let i = 0; i < rows.length; i++) {
    const p = rows[i].obj;
    const id1 = String(p.uniqueId || "").trim().toUpperCase();
    const id2 = String(p.pendingId || "").trim().toUpperCase();
    const pEmail = String(p.email || "").trim().toLowerCase();
    const pPhone = normalizePhone10_(p.phone);

    if (id1 === upper || (id2 && id2 === upper)) return rows[i];
    if (pEmail && pEmail === lower) return rows[i];
    if (phone10.length === 10 && pPhone === phone10) return rows[i];
  }
  return null;
}

function findPendingRowByToken_(pendingSheet, token) {
  const needle = String(token || "").trim();
  if (!needle) return null;
  const rows = readTableWithRowNums_(pendingSheet, HEADERS.Pending);
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i].obj.SessionToken || "").trim() === needle) {
      return rows[i];
    }
  }
  return null;
}

function findAccountByIdentifier_(sheets, identifier) {
  const memberMatch = findMemberRowByIdentifier_(sheets.members, identifier);
  if (memberMatch) {
    return {
      source: "members",
      rowNum: memberMatch.rowNum,
      obj: memberMatch.obj,
      isPending: String(memberMatch.obj.status || "").trim().toLowerCase() === "pending",
    };
  }
  const pendingMatch = findPendingRowByIdentifier_(sheets.pending, identifier);
  if (pendingMatch) {
    return {
      source: "pending",
      rowNum: pendingMatch.rowNum,
      obj: pendingMatch.obj,
      isPending: true,
    };
  }
  return null;
}

function findAccountByToken_(sheets, token) {
  const memberMatch = findMemberRowByToken_(sheets.members, token);
  if (memberMatch) {
    return {
      source: "members",
      rowNum: memberMatch.rowNum,
      obj: memberMatch.obj,
      isPending: String(memberMatch.obj.status || "").trim().toLowerCase() === "pending",
    };
  }
  const pendingMatch = findPendingRowByToken_(sheets.pending, token);
  if (pendingMatch) {
    return {
      source: "pending",
      rowNum: pendingMatch.rowNum,
      obj: pendingMatch.obj,
      isPending: true,
    };
  }
  return null;
}

function collectAllPendingRequests_(sheets, preReadRawMembers) {
  const pendingFromSheet = readTable_(sheets.pending, HEADERS.Pending).map(sanitizePending_);
  const seen = {};
  const result = [];

  for (let i = 0; i < pendingFromSheet.length; i++) {
    const item = pendingFromSheet[i];
    const key = String(item.uniqueId || item.pendingId || "").toUpperCase();
    if (key) seen[key] = true;
    result.push(item);
  }

  // Backward compatibility: include any legacy Pending rows still sitting in Members sheet
  const membersList = preReadRawMembers || readTable_(sheets.members, HEADERS.Members).map(sanitizeMember_);
  for (let i = 0; i < membersList.length; i++) {
    const m = membersList[i];
    if (String(m.status || "").trim().toLowerCase() !== "pending") continue;
    const key = String(m.uniqueId || m.memberId || "").toUpperCase();
    if (key && seen[key]) continue;
    if (key) seen[key] = true;
    result.push(sanitizePending_(m));
  }

  result.sort(function (a, b) {
    return String(b.submittedAt || "").localeCompare(String(a.submittedAt || ""));
  });
  return result;
}

function assertNoDuplicatePhoneOrId_(sheets, phoneDigits, uniqueId, excludeMemberId) {
  const excludeUpper = String(excludeMemberId || "").trim().toUpperCase();
  const uidUpper = String(uniqueId || "").trim().toUpperCase();

  // 1. Check dedicated Pending sheet first
  const pendingRows = readTable_(sheets.pending, HEADERS.Pending);
  for (let i = 0; i < pendingRows.length; i++) {
    const p = pendingRows[i];
    const pId = String(p.uniqueId || "").trim().toUpperCase();
    const pPhone = normalizePhone10_(p.phone);
    if (excludeUpper && pId === excludeUpper) continue;
    if (phoneDigits && pPhone === phoneDigits) {
      throw new Error(
        "This phone number already has a registration pending approval. Please wait for Gagan to approve your account or login to check your status."
      );
    }
    if (uidUpper && pId === uidUpper) {
      throw new Error(
        "This Unique Member ID (" + uidUpper + ") is already pending approval. Please choose another ID."
      );
    }
  }

  // 2. Check Members sheet (both active/expired and any legacy Pending rows)
  const memberRows = readTable_(sheets.members, HEADERS.Members);
  for (let i = 0; i < memberRows.length; i++) {
    const m = memberRows[i];
    const id1 = String(m.memberId || "").trim().toUpperCase();
    const id2 = String(m.UniqueID || "").trim().toUpperCase();
    const mPhone = normalizePhone10_(m.phone);
    const isLegacyPending = String(m.status || "").trim().toLowerCase() === "pending";
    if (excludeUpper && (id1 === excludeUpper || id2 === excludeUpper)) continue;

    if (phoneDigits && mPhone === phoneDigits) {
      throw new Error(
        isLegacyPending
          ? "This phone number already has a registration pending approval. Please wait for Gagan to approve your account or login to check your status."
          : "This phone number is already registered. Please login or contact Unique Gym reception."
      );
    }
    if (uidUpper && (id1 === uidUpper || id2 === uidUpper)) {
      throw new Error(
        isLegacyPending
          ? "This Unique Member ID (" + uidUpper + ") is already pending approval. Please choose another ID."
          : "This Unique Member ID (" + uidUpper + ") is already taken. Please choose another ID."
      );
    }
  }
}

function appendRowByHeaders_(sheet, expectedHeaders, obj) {
  const lastCol = Math.max(sheet.getLastColumn(), expectedHeaders.length);
  const headerRow = sheet
    .getRange(1, 1, 1, lastCol)
    .getValues()[0]
    .map(function (h) {
      return String(h || "").trim();
    });

  const row = [];
  for (let c = 0; c < headerRow.length; c++) {
    const key = headerRow[c];
    row.push(key && obj[key] !== undefined ? obj[key] : "");
  }
  const nextRow = sheet.getLastRow() + 1;
  sheet.getRange(nextRow, 1, 1, row.length).setNumberFormat("@").setValues([row]);
  return nextRow;
}

function setCellByHeader_(sheet, rowNum, headerName, value) {
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const headerRow = sheet
    .getRange(1, 1, 1, lastCol)
    .getValues()[0]
    .map(function (h) {
      return String(h || "").trim();
    });
  const colIdx = headerRow.indexOf(headerName);
  if (colIdx === -1) return;
  sheet.getRange(rowNum, colIdx + 1).setNumberFormat("@").setValue(value);
}

function readTableWithRowNums_(sheet, expectedHeaders) {
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) return [];
  const headerRow = values[0].map(function (h) {
    return String(h || "").trim();
  });
  const colIndexMap = {};
  for (let c = 0; c < headerRow.length; c++) {
    if (headerRow[c]) colIndexMap[headerRow[c]] = c;
  }

  const out = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (!row[0] && !row[1]) continue;
    const obj = {};
    for (let h = 0; h < expectedHeaders.length; h++) {
      const key = expectedHeaders[h];
      const colIdx = colIndexMap[key] !== undefined ? colIndexMap[key] : h;
      const cell = colIdx < row.length ? row[colIdx] : "";
      obj[key] = cell instanceof Date ? formatCellDate_(cell) : cell;
    }
    out.push({ rowNum: i + 1, obj: obj });
  }
  return out;
}

function appendNotificationRow_(notifSheet, n) {
  const notifId = "NOTIF-" + new Date().getTime() + "-" + Math.floor(10 + Math.random() * 89);
  const row = [
    notifId,
    String(n.memberId || "").trim(),
    String(n.type || "info").trim(),
    String(n.title || "Notification").trim(),
    String(n.message || "").trim(),
    new Date().toISOString(),
    "false",
  ];
  const nextRow = notifSheet.getLastRow() + 1;
  notifSheet.getRange(nextRow, 1, 1, row.length).setNumberFormat("@").setValues([row]);
  return notifId;
}

function cleanupOtpSheet_(otpSheet, removeMemberId) {
  const lastRow = otpSheet.getLastRow();
  if (lastRow <= 1) return;
  const now = Date.now();
  const values = otpSheet.getRange(2, 1, lastRow - 1, HEADERS.OTP_Logs.length).getValues();
  const kept = [];
  const target = removeMemberId ? String(removeMemberId).trim().toUpperCase() : "";

  for (let i = 0; i < values.length; i++) {
    const rowMemberId = String(values[i][2] || "").trim().toUpperCase();
    const exp = Number(values[i][7]) || 0;
    const used = String(values[i][9] || "false").toLowerCase() === "true";
    if (used || now > exp) continue;
    if (target && rowMemberId === target) continue;
    kept.push(values[i]);
  }

  otpSheet.clearContents();
  otpSheet.getRange(1, 1, 1, HEADERS.OTP_Logs.length).setValues([HEADERS.OTP_Logs]).setFontWeight("bold");
  if (kept.length > 0) {
    otpSheet.getRange(2, 1, kept.length, HEADERS.OTP_Logs.length).setNumberFormat("@").setValues(kept);
  }
}

function cleanupNotificationsForMember_(notifSheet, memberId) {
  const lastRow = notifSheet.getLastRow();
  if (lastRow <= 1) return;
  const target = String(memberId || "").trim().toUpperCase();
  const values = notifSheet.getRange(2, 1, lastRow - 1, HEADERS.Notifications.length).getValues();
  const kept = values.filter(function (row) {
    return String(row[1] || "").trim().toUpperCase() !== target;
  });
  notifSheet.clearContents();
  notifSheet.getRange(1, 1, 1, HEADERS.Notifications.length).setValues([HEADERS.Notifications]).setFontWeight("bold");
  if (kept.length > 0) {
    notifSheet.getRange(2, 1, kept.length, HEADERS.Notifications.length).setNumberFormat("@").setValues(kept);
  }
}

/* ======================== SETTINGS & CACHING ======================== */

function readSettingsFromSheet_(sheet) {
  const result = Object.assign({}, DEFAULT_SETTINGS);
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    const key = String(values[i][0] || "").trim();
    if (key && key in result) {
      const raw = values[i][1];
      result[key] = typeof DEFAULT_SETTINGS[key] === "number" ? Number(raw) : String(raw || "");
    }
  }
  return result;
}

function readSettingsCached_(sheet) {
  const cache = CacheService.getScriptCache();
  const cached = cache.get(CACHE_KEYS.SETTINGS);
  if (cached) {
    try {
      return JSON.parse(cached);
    } catch (_e) {
      // ignore
    }
  }
  const fresh = readSettingsFromSheet_(sheet);
  try {
    cache.put(CACHE_KEYS.SETTINGS, JSON.stringify(fresh), 300);
  } catch (_e) {
    // ignore
  }
  return fresh;
}

function sanitizeSettingsForPublic_(s) {
  return {
    OneMonthFee: Number(s.OneMonthFee) || DEFAULT_SETTINGS.OneMonthFee,
    ThreeMonthFee: Number(s.ThreeMonthFee) || DEFAULT_SETTINGS.ThreeMonthFee,
    SixMonthFee: Number(s.SixMonthFee) || DEFAULT_SETTINGS.SixMonthFee,
    OneYearFee: Number(s.OneYearFee) || DEFAULT_SETTINGS.OneYearFee,
    MorningTiming: s.MorningTiming || DEFAULT_SETTINGS.MorningTiming,
    MorningDays: s.MorningDays || DEFAULT_SETTINGS.MorningDays,
    MorningClosedDay: s.MorningClosedDay || DEFAULT_SETTINGS.MorningClosedDay,
    EveningTiming: s.EveningTiming || DEFAULT_SETTINGS.EveningTiming,
    EveningDays: s.EveningDays || DEFAULT_SETTINGS.EveningDays,
    EveningClosedDay: s.EveningClosedDay || DEFAULT_SETTINGS.EveningClosedDay,
    GymName: s.GymName || DEFAULT_SETTINGS.GymName,
    OwnerName: s.OwnerName || DEFAULT_SETTINGS.OwnerName,
    OwnerPhone: s.OwnerPhone || "",
    hasSmsOtpConfigured: Boolean(s.OtpWebhookUrl && s.OtpApiKey),
    hasWhatsAppApiConfigured: Boolean((s.WhatsAppWebhookUrl || s.WhatsAppPhoneNumberId) && s.WhatsAppApiToken),
  };
}

function sanitizeSettingsForClient_(s) {
  const pub = sanitizeSettingsForPublic_(s);
  pub.OtpWebhookUrl = s.OtpWebhookUrl || "";
  pub.WhatsAppWebhookUrl = s.WhatsAppWebhookUrl || "";
  pub.WhatsAppPhoneNumberId = s.WhatsAppPhoneNumberId || "";
  pub.hasOtpApiKey = Boolean(s.OtpApiKey);
  pub.hasWhatsAppApiToken = Boolean(s.WhatsAppApiToken);
  return pub;
}

function invalidateCache_() {
  try {
    CacheService.getScriptCache().removeAll([CACHE_KEYS.SETTINGS, CACHE_KEYS.PUBLIC, CACHE_KEYS.OWNER_DASH]);
  } catch (_e) {
    // ignore
  }
}

/* ======================== CRYPTO & UTILITY HELPERS ======================== */

function sanitizeMember_(raw) {
  const uniqueId = String(raw.UniqueID || raw.memberId || "").trim();
  return {
    memberId: uniqueId,
    uniqueId: uniqueId,
    name: String(raw.name || "").trim(),
    phone: String(raw.phone || "").trim(),
    email: String(raw.email || "").trim(),
    plan: normalizePlan_(raw.plan),
    joinDate: formatCellDate_(raw.joinDate),
    expiryDate: formatCellDate_(raw.expiryDate),
    status: String(raw.status || "Active").trim(),
    hasPassword: Boolean(String(raw.PasswordHash || "").trim()),
  };
}

function sanitizePending_(raw) {
  const uniqueId = String(raw.uniqueId || raw.UniqueID || raw.memberId || "").trim();
  const submittedAt = raw.submittedAt
    ? formatCellDate_(raw.submittedAt)
    : formatCellDate_(raw.joinDate);
  return {
    pendingId: String(raw.pendingId || "").trim(),
    memberId: uniqueId,
    uniqueId: uniqueId,
    name: String(raw.name || "").trim(),
    phone: String(raw.phone || "").trim(),
    email: String(raw.email || "").trim(),
    plan: normalizePlan_(raw.plan),
    submittedAt: submittedAt || getTodayISO_(),
    joinDate: "",
    expiryDate: "",
    status: "Pending",
    effectiveStatus: "Pending",
    daysLeft: null,
    hasPassword: Boolean(String(raw.PasswordHash || "").trim()),
  };
}

function verifyOwnerPin_(providedPin) {
  const storedPin = PropertiesService.getScriptProperties().getProperty("OWNER_PIN") || FALLBACK_OWNER_PIN;
  if (!storedPin || storedPin === "CHANGE_ME_OWNER_PIN") {
    throw new Error("OWNER_PIN is not configured in Apps Script Properties.");
  }
  if (String(providedPin || "").trim() !== String(storedPin).trim()) {
    throw new Error("Invalid Owner PIN");
  }
}

function hashPassword_(password) {
  const salt = Utilities.getUuid().replace(/-/g, "").slice(0, 16);
  const digest = sha256Hex_(salt + ":" + password);
  return salt + "$" + digest;
}

function verifyPassword_(password, storedHash) {
  const parts = String(storedHash || "").split("$");
  if (parts.length !== 2) return false;
  const computed = sha256Hex_(parts[0] + ":" + password);
  return computed === parts[1];
}

function sha256Hex_(input) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(input), Utilities.Charset.UTF_8);
  return bytes
    .map(function (b) {
      const hex = (b < 0 ? b + 256 : b).toString(16);
      return hex.length === 1 ? "0" + hex : hex;
    })
    .join("");
}

function generateSecureToken_() {
  return sha256Hex_(Utilities.getUuid() + ":" + new Date().getTime() + ":" + Math.random());
}

function normalizePhone10_(phone) {
  const d = String(phone || "").replace(/\D/g, "");
  if (d.length >= 10) return d.slice(-10);
  return d;
}

function normalizeUniqueId_(raw) {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "-");
}

function isValidUniqueId_(id) {
  return /^[A-Z0-9][A-Z0-9_-]{2,23}$/.test(String(id || ""));
}

function normalizePlan_(plan) {
  const raw = String(plan || "").trim().toLowerCase();
  if (raw.indexOf("year") !== -1 || raw.indexOf("12") !== -1 || raw === "annual") return "1 Year";
  if (raw.indexOf("6") !== -1 || raw === "half-yearly" || raw === "semi-annual") return "6 Months";
  if (raw.indexOf("3") !== -1 || raw === "quarterly") return "3 Months";
  if (raw.indexOf("custom") !== -1) return "Custom";
  return "1 Month";
}

function getPlanDays_(plan, customDays) {
  const norm = normalizePlan_(plan);
  if (norm === "Custom") {
    const d = Number(customDays);
    return Number.isFinite(d) && d > 0 ? Math.round(d) : 30;
  }
  return PLAN_DAYS_MAP[norm] || 30;
}

function getPlanFee_(plan, settings) {
  const norm = normalizePlan_(plan);
  if (norm === "3 Months") return Number(settings.ThreeMonthFee) || DEFAULT_SETTINGS.ThreeMonthFee;
  if (norm === "6 Months") return Number(settings.SixMonthFee) || DEFAULT_SETTINGS.SixMonthFee;
  if (norm === "1 Year") return Number(settings.OneYearFee) || DEFAULT_SETTINGS.OneYearFee;
  return Number(settings.OneMonthFee) || DEFAULT_SETTINGS.OneMonthFee;
}

function getTodayISO_() {
  return Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd");
}

function formatCellDate_(val) {
  if (!val) return "";
  if (val instanceof Date) {
    return Utilities.formatDate(val, TIMEZONE, "yyyy-MM-dd");
  }
  const s = String(val).trim();
  const iso = s.match(/^(\d{4}-\d{2}-\d{2})/);
  return iso ? iso[1] : s;
}

function addDaysISO_(dateIso, days) {
  const parts = String(dateIso || getTodayISO_()).split("-").map(Number);
  if (parts.length !== 3) return getTodayISO_();
  const dt = new Date(parts[0], parts[1] - 1, parts[2]);
  dt.setDate(dt.getDate() + Number(days || 0));
  return Utilities.formatDate(dt, TIMEZONE, "yyyy-MM-dd");
}

function daysBetweenISO_(fromIso, toIso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(fromIso || "")) || !/^\d{4}-\d{2}-\d{2}$/.test(String(toIso || ""))) {
    return null;
  }
  const f = fromIso.split("-").map(Number);
  const t = toIso.split("-").map(Number);
  return Math.round((Date.UTC(t[0], t[1] - 1, t[2]) - Date.UTC(f[0], f[1] - 1, f[2])) / 86400000);
}

function formatDisplayDate_(dateIso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateIso || ""))) return String(dateIso || "—");
  const p = dateIso.split("-").map(Number);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return String(p[2]).padStart(2, "0") + " " + months[p[1] - 1] + " " + p[0];
}

function computeEffectiveStatus_(member, todayIso) {
  const raw = String(member.status || "Active").trim().toLowerCase();
  if (raw === "pending") return "Pending";
  if (raw === "inactive") return "Inactive";
  if (raw === "expired") return "Expired";
  const left = daysBetweenISO_(todayIso, member.expiryDate);
  if (left !== null && left < 0) return "Expired";
  return "Active";
}

function generateNextId_(sheet, prefix, startNum) {
  const lastRow = sheet.getLastRow();
  let max = startNum;
  if (lastRow > 1) {
    const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    ids.forEach(function (r) {
      const match = String(r[0] || "").match(/^UG-(\d+)$/i);
      if (match) {
        const n = parseInt(match[1], 10);
        if (!isNaN(n) && n > max) max = n;
      }
    });
  }
  return prefix + (max + 1);
}

function generateNextIdAcrossSheets_(sheets, prefix, startNum) {
  let max = startNum;
  const members = readTable_(sheets.members, HEADERS.Members);
  members.forEach(function (m) {
    [m.memberId, m.UniqueID].forEach(function (val) {
      const match = String(val || "").trim().match(/^UG-(\d+)$/i);
      if (match) {
        const n = parseInt(match[1], 10);
        if (!isNaN(n) && n > max) max = n;
      }
    });
  });
  const pendings = readTable_(sheets.pending, HEADERS.Pending);
  pendings.forEach(function (p) {
    const match = String(p.uniqueId || "").trim().match(/^UG-(\d+)$/i);
    if (match) {
      const n = parseInt(match[1], 10);
      if (!isNaN(n) && n > max) max = n;
    }
  });
  return prefix + (max + 1);
}

function maskEmail_(email) {
  const parts = String(email || "").split("@");
  if (parts.length !== 2) return email;
  const user = parts[0];
  const visible = user.length <= 2 ? user[0] : user.slice(0, 2);
  return visible + "***@" + parts[1];
}

function maskPhone_(phone) {
  const d = normalizePhone10_(phone);
  if (d.length < 10) return phone;
  return "******" + d.slice(-4);
}

function escapeHtmlGs_(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
