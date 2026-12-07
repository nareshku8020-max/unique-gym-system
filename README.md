# Unique Gym Management System v2.0 (Owner: Gagan)

A complete, ultra-premium Gym Management Suite for **Unique Gym**, backed by Google Sheets + Google Apps Script and hosted free on GitHub Pages (`https://nareshku8020-max.github.io/unique-gym-system/`):

1. **Windows Desktop Application (Electron)** — Reception & Owner console with live KPIs, instant stale-while-revalidate caching, debounced search, Owner-only renewals & permanent member deletion, 1-Click Bulk Fee Reminders (+ Fast WhatsApp Sequential Queue), reception & owner QR poster generator, and GitHub Pages update notifications.
2. **Installable Member Mobile App (PWA)** in `member-app/` — Mandatory member login (Unique Member ID / Phone / Email + salted SHA-256 Password), 6-digit OTP verification (free Gmail OTP + optional SMS/WhatsApp webhook), strict duplicate phone/ID protection, personal Member Dashboard with validity progress bar, complete payment history, renewal notification inbox, live IST Open/Closed weekly schedule, and one-tap in-app PWA updates.
3. **New Installable Gym Owner Mobile App (PWA)** in `owner-app/` — Gagan's mobile command center protected by Owner PIN, with live KPIs, member search/filtering, approve/reject registrations, Owner-only Renew Membership (1M / 3M / 6M / 1Y / Custom), permanent Delete Member (with PIN confirmation), 1-Click Bulk Fee Reminders + Fast WhatsApp Queue, live timings/fees/API editor, and one-tap PWA updates.
4. **Google Sheets + Apps Script Backend** in `google-apps-script/Code.gs` — Auto-migrates existing sheets without data loss, caches hot reads via `CacheService`, exposes combined 1-request dashboard endpoints, and runs automatic 9:00 AM IST expiry reminders.

---

## Project Structure

```text
unique-gym-system/
├── version.json                 # Central APP_VERSION (2.0.0) for PWA & Desktop update checks
├── main.js                      # Electron main process (IPC, QR, printing, WhatsApp, app version)
├── preload.js                   # Safe contextBridge IPC bridge
├── package.json                 # Electron + Tailwind build scripts + Windows NSIS installer config
├── tailwind.config.js           # Obsidian dark theme Tailwind config (Desktop + Member + Owner)
├── src/
│   ├── input.css                # Desktop Tailwind source
│   ├── member-input.css         # Member PWA Tailwind source
│   └── owner-input.css          # Owner PWA Tailwind source
├── renderer/                    # Owner Desktop App UI (index.html, css/, js/)
├── member-app/                  # Installable Member Mobile PWA (/member-app/)
├── owner-app/                   # Installable Owner Mobile PWA (/owner-app/)
└── google-apps-script/
    └── Code.gs                  # Google Apps Script Web App backend (v2.0.0)
```

---

## Weekly Gym Schedule (Default — Editable in Settings)

- **Morning Session**: `Tuesday – Sunday` | `5:30 AM – 10:30 AM` | **Monday Morning Closed**
- **Evening Session**: `Monday – Saturday` | `4:30 PM – 10:00 PM` | **Sunday Evening Closed**
- Live **Open Now / Closed Now** indicator updates automatically based on current IST (`Asia/Kolkata`) day & time across all three apps.

---

## 1. One-Time Google Apps Script Setup & Upgrade Steps

1. Open your **Unique Gym Database** Google Sheet → **Extensions → Apps Script**.
2. Replace the entire contents of `Code.gs` with `google-apps-script/Code.gs` and press **Ctrl + S** to save.
3. Verify your Owner PIN in **Project Settings → Script Properties**:
   - Property: `OWNER_PIN`
   - Value: your secret PIN (e.g. `4321`)
4. **Auto-Migrate Sheets (Safe for Existing Data)**:
   - Select `setupSheets` from the function dropdown and click **Run**.
   - Approve permissions (including Gmail `MailApp` for free Email OTPs & expiry reminders, and `UrlFetchApp` for optional SMS/WhatsApp webhooks).
   - Existing `Members`, `Payments`, `Attendance`, and `Settings` data is preserved; missing columns (`UniqueID`, `PasswordHash`, `SessionToken`, `plan`) and new tabs (`OTP_Logs`, `Notifications`, `Reminder_Logs`) are added automatically.
5. **Enable Daily 9:00 AM IST Automatic Expiry Reminders**:
   - Select `setupDailyTrigger` from the function dropdown and click **Run** once.
   - Every morning at **9:00 AM IST**, `runDailyExpiryReminders()` checks members expiring in **3 days, 1 day, or today**, sends automatic Gmail reminders (plus WhatsApp Cloud API / Webhook if configured in Settings), and logs sent reminders in `Reminder_Logs` to prevent duplicates.
6. **Deploy Updated Web App**:
   - Click **Deploy → Manage deployments → Edit (pencil icon) → Version: New version → Deploy** (this keeps your existing `/exec` URL unchanged so already-linked apps continue working!).
   - Or click **Deploy → New deployment → Web app** (**Execute as**: `Me`, **Who has access**: `Anyone`).

---

## 2. Hosting Both Mobile PWAs on GitHub Pages

Push to `main` on GitHub (`nareshku8020-max/unique-gym-system`) with GitHub Pages enabled on branch `main` / `/ (root)`:

- **Member Mobile PWA**: `https://nareshku8020-max.github.io/unique-gym-system/member-app/`
- **Owner Mobile PWA**: `https://nareshku8020-max.github.io/unique-gym-system/owner-app/`
- **Version Manifest**: `https://nareshku8020-max.github.io/unique-gym-system/version.json`

In the Desktop App's **App QR Codes** tab, switch between **Member App QR** and **Owner Mobile App QR** to generate auto-linked `?api=...` QR codes for reception or Gagan's phone.

---

## 3. Running & Building the Desktop App

```bash
npm install
npm run build:css   # Rebuilds Tailwind CSS for renderer/, member-app/, and owner-app/
npm start           # Launches Electron desktop app
npm run build       # Builds Windows NSIS installer (dist/Unique-Gym-Setup-2.0.0.exe)
```

---

## 4. Pushing Future In-App Updates

When you release a new version:
1. Bump `"version"` in `version.json`, `package.json`, `member-app/sw.js`, `member-app/app.js`, `owner-app/sw.js`, `owner-app/app.js`, and `renderer/js/config.js`.
2. Run `npm run build:css` and push to GitHub Pages.
3. Installed Member & Owner PWAs automatically show **"New Update Available (vX.X.X) — Update Now"**, clearing old caches and reloading cleanly without reinstalling. The Desktop app shows **"Update Available"** in the top header.
