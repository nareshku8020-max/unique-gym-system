const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('uniqueGymAPI', {
  getAppVersion: () => ipcRenderer.invoke('get-app-version'),
  openExternal: (url) => ipcRenderer.invoke('open-external', url),
  openWhatsApp: (url) => ipcRenderer.invoke('open-whatsapp', url),
  generateQR: (text, options) => ipcRenderer.invoke('generate-qr', text, options),
  printPoster: (posterHtml) => ipcRenderer.invoke('print-poster', posterHtml),
  platform: process.platform,
});
