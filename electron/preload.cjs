const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('kpDesktop', {
  isDesktop: true,
  platform: process.platform
});
