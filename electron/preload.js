// Cầu nối an toàn giữa giao diện và ứng dụng Windows
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('affDesktop', {
  grabOpen: (url) => ipcRenderer.invoke('grab-open', url),
  grabRead: (scroll) => ipcRenderer.invoke('grab-read', scroll),
  grabClose: () => ipcRenderer.invoke('grab-close'),
  openAccount: (key, title, url) => ipcRenderer.invoke('open-account', { key, title, url }),
  clearAccount: (key) => ipcRenderer.invoke('clear-account', { key }),
  openDemo: () => ipcRenderer.invoke('open-demo'),
  relaunch: () => ipcRenderer.invoke('relaunch'),
  openDataFolder: () => ipcRenderer.invoke('open-data-folder'),
  info: () => ipcRenderer.invoke('app-info'),
});
