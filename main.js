const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const QRCode = require('qrcode');

let mainWindow = null;

function readLocalAppVersion() {
  try {
    const verPath = path.join(__dirname, 'version.json');
    if (fs.existsSync(verPath)) {
      const parsed = JSON.parse(fs.readFileSync(verPath, 'utf8'));
      if (parsed && parsed.version) return String(parsed.version);
    }
  } catch {
    // fallback to package.json
  }
  return app.getVersion() || '2.0.0';
}

function createMainWindow() {
  const iconPath = path.join(__dirname, 'assets', 'icon.png');
  const windowOptions = {
    width: 1320,
    height: 840,
    minWidth: 1024,
    minHeight: 680,
    title: 'Unique Gym Management System',
    backgroundColor: '#090D16',
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
    },
  };

  if (fs.existsSync(iconPath)) {
    windowOptions.icon = iconPath;
  }

  mainWindow = new BrowserWindow(windowOptions);
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function isSafeExternalUrl(url) {
  try {
    const parsed = new URL(String(url || ''));
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

ipcMain.handle('get-app-version', async () => {
  return { ok: true, version: readLocalAppVersion() };
});

ipcMain.handle('open-external', async (_event, url) => {
  if (!isSafeExternalUrl(url)) {
    return { ok: false, error: 'Invalid external URL.' };
  }
  await shell.openExternal(url);
  return { ok: true };
});

ipcMain.handle('open-whatsapp', async (_event, url) => {
  try {
    const parsed = new URL(String(url || ''));
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'wa.me') {
      return { ok: false, error: 'Blocked non-WhatsApp URL.' };
    }
    await shell.openExternal(parsed.toString());
    return { ok: true };
  } catch {
    return { ok: false, error: 'Invalid WhatsApp URL.' };
  }
});

ipcMain.handle('generate-qr', async (_event, text, options = {}) => {
  try {
    const value = String(text || '').trim();
    if (!value) {
      return { ok: false, error: 'QR content cannot be empty.' };
    }
    const dataUrl = await QRCode.toDataURL(value, {
      width: Number(options.width) || 512,
      margin: options.margin !== undefined ? Number(options.margin) : 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#090D16',
        light: '#ffffff',
      },
    });
    return { ok: true, dataUrl };
  } catch (err) {
    return { ok: false, error: err.message || 'Failed to generate QR code.' };
  }
});

ipcMain.handle('print-poster', async (_event, posterHtml) => {
  return new Promise((resolve) => {
    const printWin = new BrowserWindow({
      width: 800,
      height: 1050,
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });

    printWin.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(String(posterHtml || '')));

    printWin.webContents.once('did-finish-load', () => {
      printWin.webContents.print({ silent: false, printBackground: true }, (success, failureReason) => {
        if (!printWin.isDestroyed()) {
          printWin.close();
        }
        resolve(success ? { ok: true } : { ok: false, error: failureReason || 'Print cancelled.' });
      });
    });

    printWin.webContents.once('did-fail-load', (_e, _code, desc) => {
      if (!printWin.isDestroyed()) {
        printWin.close();
      }
      resolve({ ok: false, error: desc || 'Failed to prepare print view.' });
    });
  });
});

app.whenReady().then(() => {
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
