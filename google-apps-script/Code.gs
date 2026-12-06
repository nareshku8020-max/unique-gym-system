/**
 * Unique Gym Management System (Owner: Gagan)
 * Google Apps Script Web App Backend
 *
 * Auto-created Spreadsheet Tabs:
 *   1. Members    : memberId | name | phone | email | plan | joinDate | expiryDate | status
 *   2. Payments   : paymentId | memberId | memberName | amount | paymentDate | method | notes
 *   3. Attendance : logId | memberId | memberName | date | checkInTime
 *   4. Settings   : Key | Value
 *
 * Supported Endpoints:
 *   1. GET  ?action=getAll
 *   2. POST { action: "addMember", name, phone, email, plan, joinDate, expiryDate }
 *   3. POST { action: "registerNewMember", name, phone, email, plan, joinDate, expiryDate }
 *   4. POST { action: "updateMemberStatus", memberId, status, expiryDate }
 *   5. POST { action: "ownerEditMember", ownerPin, memberId, plan, joinDate, expiryDate, status }
 *   6. POST { action: "addPayment", memberId, memberName, amount, paymentDate, method, notes }
 *   7. POST { action: "markAttendance", memberId, memberName, date, checkInTime }
 *   8. POST { action: "ownerEditAttendance", ownerPin, logId, date, checkInTime }
 *   9. POST { action: "updateSettings", ownerPin, settings: { OneMonthFee, ThreeMonthFee, MorningTiming, EveningTiming } }
 *
 * SECURITY SETUP:
 *   In Apps Script Editor -> Project Settings -> Script Properties, add:
 *     Property: OWNER_PIN
 *     Value:    <your secret owner PIN>
 */

const FALLBACK_OWNER_PIN = "CHANGE_ME_OWNER_PIN";

const SHEETS = {
  MEMBERS: "Members",
  PAYMENTS: "Payments",
  ATTENDANCE: "Attendance",
  SETTINGS: "Settings",
};

const HEADERS = {
  Members: ["memberId", "name", "phone", "email", "plan", "joinDate", "expiryDate", "status"],
  Payments: ["paymentId", "memberId", "memberName", "amount", "paymentDate", "method", "notes"],
  Attendance: ["logId", "memberId", "memberName", "date", "checkInTime"],
  Settings: ["Key", "Value"],
};

const DEFAULT_SETTINGS = {
  OneMonthFee: 1200,
  ThreeMonthFee: 3000,
  MorningTiming: "5:30 AM - 10:30 AM",
  EveningTiming: "4:30 PM - 10:00 PM",
};

function setupSheets() {
  ensureSheets_();
}

function doGet(e) {
  try {
    const action = String((e && e.parameter && e.parameter.action) || "getAll").trim();
    if (action === "getAll") {
      return jsonOut_(getAllData_());
    }
    return jsonOut_({ ok: false, error: "Unsupported GET action: " + action });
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
      case "addMember":
        return jsonOut_(withLock_(function () { return createMember_(payload, "Active"); }));
      case "registerNewMember":
        return jsonOut_(withLock_(function () { return createMember_(payload, "Pending"); }));
      case "updateMemberStatus":
        return jsonOut_(withLock_(function () { return updateMemberStatus_(payload); }));
      case "ownerEditMember":
        return jsonOut_(withLock_(function () { return ownerEditMember_(payload); }));
      case "addPayment":
        return jsonOut_(withLock_(function () { return addPayment_(payload); }));
      case "markAttendance":
        return jsonOut_(withLock_(function () { return markAttendance_(payload); }));
      case "ownerEditAttendance":
        return jsonOut_(withLock_(function () { return ownerEditAttendance_(payload); }));
      case "updateSettings":
        return jsonOut_(withLock_(function () { return updateSettings_(payload); }));
      default:
        throw new Error("Unsupported POST action: " + action);
    }
  } catch (err) {
    return jsonOut_({ ok: false, error: err.message || String(err) });
  }
}

function getAllData_() {
  const sheets = ensureSheets_();
  return {
    ok: true,
    members: readTable_(sheets.members, HEADERS.Members),
    payments: readTable_(sheets.payments, HEADERS.Payments),
    attendance: readTable_(sheets.attendance, HEADERS.Attendance),
    settings: readSettings_(sheets.settings),
  };
}

function createMember_(data, initialStatus) {
  const { members } = ensureSheets_();
  const name = String(data.name || "").trim();
  if (!name) throw new Error("Member name is required.");

  const plan = normalizePlan_(data.plan);
  const memberId = generateNextId_(members, "UG-", 1000);
  const row = [
    memberId,
    name,
    String(data.phone || "").trim(),
    String(data.email || "").trim(),
    plan,
    String(data.joinDate || "").trim(),
    String(data.expiryDate || "").trim(),
    initialStatus,
  ];

  const nextRow = members.getLastRow() + 1;
  members.getRange(nextRow, 1, 1, row.length).setNumberFormat("@").setValues([row]);
  return { ok: true, memberId: memberId, status: initialStatus };
}

function updateMemberStatus_(data) {
  const { members } = ensureSheets_();
  const targetId = String(data.memberId || "").trim().toUpperCase();
  if (!targetId) throw new Error("memberId is required.");

  const lastRow = members.getLastRow();
  if (lastRow <= 1) throw new Error("Member not found: " + targetId);

  const values = members.getRange(2, 1, lastRow - 1, HEADERS.Members.length).getValues();
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][0] || "").trim().toUpperCase() === targetId) {
      const rowNum = i + 2;
      const nextStatus = String(data.status || values[i][7] || "Active").trim();
      const nextExpiry = data.expiryDate ? String(data.expiryDate).trim() : String(values[i][6] || "").trim();
      members.getRange(rowNum, 7, 1, 2).setNumberFormat("@").setValues([[nextExpiry, nextStatus]]);
      return { ok: true, memberId: values[i][0], status: nextStatus, expiryDate: nextExpiry };
    }
  }
  throw new Error("Member not found: " + targetId);
}

function ownerEditMember_(data) {
  verifyOwnerPin_(data.ownerPin);

  const { members } = ensureSheets_();
  const targetId = String(data.memberId || "").trim().toUpperCase();
  if (!targetId) throw new Error("memberId is required.");

  const lastRow = members.getLastRow();
  if (lastRow <= 1) throw new Error("Member not found: " + targetId);

  const values = members.getRange(2, 1, lastRow - 1, HEADERS.Members.length).getValues();
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][0] || "").trim().toUpperCase() === targetId) {
      const rowNum = i + 2;
      const nextPlan = data.plan ? normalizePlan_(data.plan) : String(values[i][4] || "1 Month");
      const nextJoin = data.joinDate ? String(data.joinDate).trim() : String(values[i][5] || "");
      const nextExpiry = data.expiryDate ? String(data.expiryDate).trim() : String(values[i][6] || "");
      const nextStatus = data.status ? String(data.status).trim() : String(values[i][7] || "Active");

      members.getRange(rowNum, 5, 1, 4).setNumberFormat("@").setValues([[nextPlan, nextJoin, nextExpiry, nextStatus]]);
      return {
        ok: true,
        memberId: values[i][0],
        plan: nextPlan,
        joinDate: nextJoin,
        expiryDate: nextExpiry,
        status: nextStatus,
      };
    }
  }
  throw new Error("Member not found: " + targetId);
}

function addPayment_(data) {
  const { payments } = ensureSheets_();
  const paymentId = "PAY-" + new Date().getTime();
  const row = [
    paymentId,
    String(data.memberId || "").trim(),
    String(data.memberName || "").trim(),
    Number(data.amount) || 0,
    String(data.paymentDate || "").trim(),
    String(data.method || "Cash").trim(),
    String(data.notes || "").trim(),
  ];

  const nextRow = payments.getLastRow() + 1;
  payments.getRange(nextRow, 1, 1, row.length).setValues([row]);
  payments.getRange(nextRow, 5).setNumberFormat("@");
  return { ok: true, paymentId: paymentId };
}

function markAttendance_(data) {
  const { attendance } = ensureSheets_();
  const memberId = String(data.memberId || "").trim();
  const dateStr = String(data.date || "").trim();

  // Prevent duplicate check-ins on the same date
  const lastRow = attendance.getLastRow();
  if (lastRow > 1) {
    const existing = attendance.getRange(2, 1, lastRow - 1, HEADERS.Attendance.length).getValues();
    for (let i = 0; i < existing.length; i++) {
      const rowMember = String(existing[i][1] || "").trim().toUpperCase();
      const rowDate = existing[i][3] instanceof Date
        ? Utilities.formatDate(existing[i][3], Session.getScriptTimeZone() || "Asia/Kolkata", "yyyy-MM-dd")
        : String(existing[i][3] || "").trim();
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
  return { ok: true, logId: logId };
}

function ownerEditAttendance_(data) {
  verifyOwnerPin_(data.ownerPin);

  const { attendance } = ensureSheets_();
  const targetLogId = String(data.logId || "").trim().toUpperCase();
  if (!targetLogId) throw new Error("logId is required.");

  const lastRow = attendance.getLastRow();
  if (lastRow <= 1) throw new Error("Attendance log not found: " + targetLogId);

  const values = attendance.getRange(2, 1, lastRow - 1, HEADERS.Attendance.length).getValues();
  for (let i = 0; i < values.length; i++) {
    if (String(values[i][0] || "").trim().toUpperCase() === targetLogId) {
      const rowNum = i + 2;
      const nextDate = data.date ? String(data.date).trim() : String(values[i][3] || "");
      const nextTime = data.checkInTime ? String(data.checkInTime).trim() : String(values[i][4] || "");
      attendance.getRange(rowNum, 4, 1, 2).setNumberFormat("@").setValues([[nextDate, nextTime]]);
      return { ok: true, logId: values[i][0], date: nextDate, checkInTime: nextTime };
    }
  }
  throw new Error("Attendance log not found: " + targetLogId);
}

function updateSettings_(data) {
  verifyOwnerPin_(data.ownerPin);

  const { settings } = ensureSheets_();
  const incoming = data.settings || {};
  const keys = Object.keys(DEFAULT_SETTINGS);
  const rows = keys.map(function (key) {
    const val = incoming[key] !== undefined ? incoming[key] : DEFAULT_SETTINGS[key];
    return [key, val];
  });

  settings.clearContents();
  settings.getRange(1, 1, 1, 2).setValues([HEADERS.Settings]);
  settings.getRange(2, 1, rows.length, 2).setValues(rows);
  return { ok: true, settings: readSettings_(settings) };
}

/* --------------------- Helpers --------------------- */

function verifyOwnerPin_(providedPin) {
  const storedPin = PropertiesService.getScriptProperties().getProperty("OWNER_PIN") || FALLBACK_OWNER_PIN;
  if (!storedPin || storedPin === "CHANGE_ME_OWNER_PIN") {
    throw new Error("OWNER_PIN is not configured in Apps Script Properties.");
  }
  if (String(providedPin || "").trim() !== String(storedPin).trim()) {
    throw new Error("Invalid Owner PIN");
  }
}

function normalizePlan_(plan) {
  const raw = String(plan || "").trim().toLowerCase();
  if (raw.indexOf("3") !== -1 || raw === "quarterly") {
    return "3 Months";
  }
  return "1 Month";
}

function ensureSheets_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const out = {};

  Object.keys(SHEETS).forEach(function (k) {
    const name = SHEETS[k];
    let sheet = ss.getSheetByName(name);
    if (!sheet) sheet = ss.insertSheet(name);
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(HEADERS[name]);
      sheet.getRange(1, 1, 1, HEADERS[name].length).setFontWeight("bold");
      sheet.setFrozenRows(1);
    }
    out[k.toLowerCase()] = sheet;
  });

  if (out.settings.getLastRow() <= 1) {
    const rows = Object.keys(DEFAULT_SETTINGS).map(function (key) {
      return [key, DEFAULT_SETTINGS[key]];
    });
    out.settings.getRange(2, 1, rows.length, 2).setValues(rows);
  }

  return out;
}

function readTable_(sheet, headers) {
  const values = sheet.getDataRange().getValues();
  if (values.length <= 1) return [];
  const items = [];
  for (let i = 1; i < values.length; i++) {
    const row = values[i];
    if (!row[0] && !row[1]) continue;
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      const cell = row[c];
      obj[headers[c]] = cell instanceof Date
        ? Utilities.formatDate(cell, Session.getScriptTimeZone() || "Asia/Kolkata", "yyyy-MM-dd")
        : cell;
    }
    items.push(obj);
  }
  return items;
}

function readSettings_(sheet) {
  const result = Object.assign({}, DEFAULT_SETTINGS);
  const values = sheet.getDataRange().getValues();
  for (let i = 1; i < values.length; i++) {
    const key = String(values[i][0] || "").trim();
    if (key && key in result) {
      const raw = values[i][1];
      result[key] = typeof DEFAULT_SETTINGS[key] === "number" ? Number(raw) : String(raw);
    }
  }
  return result;
}

function generateNextId_(sheet, prefix, startNum) {
  const lastRow = sheet.getLastRow();
  let max = startNum;
  if (lastRow > 1) {
    const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    ids.forEach(function (r) {
      const match = String(r[0] || "").match(/(\d+)$/);
      if (match) {
        const n = parseInt(match[1], 10);
        if (!isNaN(n) && n > max) max = n;
      }
    });
  }
  return prefix + (max + 1);
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
