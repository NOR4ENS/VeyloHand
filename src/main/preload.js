const { contextBridge, ipcRenderer } = require('electron');

const isSmokeTest =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('smoke') === '1';

contextBridge.exposeInMainWorld('vrApi', {
  isSmokeTest,
  setThemeIcon: theme => ipcRenderer.send('app:theme-icon', theme),
  openLicenses: () => ipcRenderer.invoke('app:open-licenses'),
  loadSettings: () => ipcRenderer.invoke('settings:load'),
  saveSettings: (data) => ipcRenderer.invoke('settings:save', data),
  setLocoConfig: (cfg) => ipcRenderer.invoke('loco:set-config', cfg),
  setTrackingActive: (payload) => ipcRenderer.send('tracking:set-active', payload),
  trackingHeartbeat: () => ipcRenderer.send('tracking:heartbeat'),
  onLocoState: (cb) => {
    const listener = (_event, data) => cb(data);
    ipcRenderer.on('loco:state', listener);
    return () => ipcRenderer.removeListener('loco:state', listener);
  },
  sendHandFrame: (payload) => ipcRenderer.send('vmt:send-hand', payload),
  sendJoystick: (payload) => ipcRenderer.send('vmt:send-joystick', payload),
  resetHand: (devIdx) => ipcRenderer.send('vmt:reset-hand', devIdx),
  disableHand: (payload) => ipcRenderer.send('vmt:disable-hand', payload),
  parkHands: () => ipcRenderer.invoke('vmt:park-all'),
  getVmtStatus: () => ipcRenderer.invoke('vmt:get-status'),
  setDeskHeading: action => ipcRenderer.invoke('vmt:desk-heading', action),
  setEndpoint: (ip, port) => ipcRenderer.invoke('vmt:set-endpoint', ip, port),
  inspectVmt: () => ipcRenderer.invoke('vmt:inspect'),
  enableVmtSettings: () => ipcRenderer.invoke('vmt:enable-settings'),
  installVmtDriver: () => ipcRenderer.invoke('vmt:install-driver'),
  onVmtInstallProgress: (cb) => {
    const listener = (_event, data) => cb(data);
    ipcRenderer.on('vmt:install-progress', listener);
    return () => ipcRenderer.removeListener('vmt:install-progress', listener);
  },
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  getAppInfo: () => ipcRenderer.invoke('app:get-info'),
  reportSmokeResult: (result) => ipcRenderer.send('smoke:result', result),
});
