const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('suzumeDesktop', {
  setAlwaysOnTop: (enabled) => ipcRenderer.send('suzume:toggle-always-on-top', Boolean(enabled)),
  platform: process.platform,
});
