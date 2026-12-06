# Unique Gym Management System (Owner: Gagan)

A complete Gym Management System for **Unique Gym**, consisting of:

1. **Windows Desktop Application (Electron)** — for the gym owner/staff (dark/slate theme, offline-capable Tailwind UI, WhatsApp integration via `shell.openExternal`, reception QR poster generator, and Owner PIN-protected controls).
2. **Installable Member Mobile App (PWA)** in `member-app/` — ready for free hosting on GitHub Pages with Android & iOS installation support, live fee/timing sync, new member sign-up, and phone-number membership lookup.
3. **Google Sheets + Apps Script Backend** in `google-apps-script/Code.gs` — shared real-time database for both apps with only **1 Month (+30 days)** and **3 Months (+90 days)** plans.

---

## Project Structure

```text
unique-gym-system/
├── main.js                      # Electron main process (1280x800, IPC, QR, printing, WhatsApp)
├── preload.js                   # Safe contextBridge IPC bridge
├── package.json                 # Electron + electron-builder (Windows NSIS .exe) config
├── .gitignore
├── .nojekyll
├── renderer/                    # Owner Desktop App UI
│   ├── index.html
│   ├── css/tailwind.css
│   └── js/
│       ├── config.js
│       ├── utils.js
│       ├── api.js
│       ├── state.js
│       ├── views.js
│       ├── modals.js
│       └── app.js
├── member-app/                  # Installable Member Mobile PWA (GitHub Pages ready)
│   ├── .nojekyll
│   ├── index.html
│   ├── app.js
│   ├── manifest.json
│   ├── sw.js
│   ├── css/tailwind.css
│   └── icons/
│       ├── icon-192.png
│       └── icon-512.png
└── google-apps-script/
    └── Code.gs                  # Google Apps Script Web App backend
```

---

## 1. Google Sheets & Apps Script Setup

1. Create a new Google Sheet (e.g., **Unique Gym Database**).
2. Go to **Extensions → Apps Script**.
3. Replace the default code with the contents of `google-apps-script/Code.gs`.
4. Set your Owner PIN securely (never hardcoded in the app):
   - In Apps Script Editor, go to **Project Settings → Script Properties → Add script property**.
   - Property: `OWNER_PIN`
   - Value: your secret PIN (e.g. `4321`)
5. Run the `setupSheets` function once to auto-create the `Members`, `Payments`, `Attendance`, and `Settings` tabs.
6. Click **Deploy → New deployment → Web app**:
   - **Execute as**: `Me`
   - **Who has access**: `Anyone`
7. Copy either the **Deployment ID** (`AKfycb...`) or the full `/exec` Web App URL.

---

## 2. Running the Desktop App Locally

Install dependencies:

```bash
npm install
```

Build the Tailwind CSS stylesheets (if you edit any HTML/CSS classes):

```bash
npm run build:css
```

Launch the Electron desktop application:

```bash
npm start
```

On first launch, the **Database Setup / Settings** modal opens automatically:
- Paste your **Deployment ID** (`AKfycb...`) or full `/exec` URL.
- Click **Test Connection** to confirm a green **Connected to Google Sheets** status.
- Click **Save & Connect**.

---

## 3. Building the Windows `.exe` Installer

To package a standalone Windows NSIS installer into `dist/`:

```bash
npm run build
```

The installer (`dist/Unique-Gym-Setup-1.0.0.exe`) will be generated in `dist/` with Desktop and Start Menu shortcuts.

---

## 4. Hosting the Member Mobile App (PWA) on GitHub Pages

1. Push this repository to GitHub (both `.nojekyll` files are already included so GitHub Pages serves everything cleanly with relative `./` paths).
2. On GitHub, go to **Settings → Pages**.
3. Under **Build and deployment**, choose **Deploy from a branch**, select `main` and `/ (root)`, then click **Save**.
4. Your Member Mobile App will be live at:

   ```text
   https://<YOUR_USERNAME>.github.io/<YOUR_REPO>/member-app/
   ```

5. Open the **Member App QR** tab in the Unique Gym Desktop App, paste that URL, and click **Generate**:
   - The app automatically appends `?api=<encoded-API-URL>` to the QR code.
   - Click **Download QR PNG** or **Print Poster** to display at Unique Gym reception.
   - When members scan the QR code, their phone opens the Member App already connected to Google Sheets and prompts them to install **Unique Gym** to their home screen (Android one-tap prompt & iOS Safari Add to Home Screen guide).

---

## Supported Plans & Endpoints

- **Membership Plans (Strict):** `1 Month` (+30 days, `OneMonthFee`) and `3 Months` (+90 days, `ThreeMonthFee`) only.
- **Google Apps Script Endpoints:**
  - `GET ?action=getAll`
  - `POST addMember`, `registerNewMember`, `updateMemberStatus`, `ownerEditMember`, `addPayment`, `markAttendance`, `ownerEditAttendance`, `updateSettings`
