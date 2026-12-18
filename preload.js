const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getState: () => ipcRenderer.invoke('state:get'),
  patch: (patch, from) => ipcRenderer.send('state:patch', { patch, from }),
  onChanged: cb => ipcRenderer.on('state:changed', (_, d) => cb(d)),
  onReset: cb => ipcRenderer.on('state:reset', () => cb()),
  onCmd: cb => ipcRenderer.on('cmd', (_, c) => cb(c)),
  openMenu: (panel, id) => ipcRenderer.send('menu:open', { panel, id }),
  resize: (w, h) => ipcRenderer.send('win:resize', { w, h }),
  setSize: (kind, id, key) => ipcRenderer.send('win:size', { kind, id, key }),
  pickPhoto: () => ipcRenderer.invoke('photo:pick'),
  exportBackup: () => ipcRenderer.invoke('backup:export'),
  importBackup: () => ipcRenderer.invoke('backup:import'),
  openFolder: () => ipcRenderer.send('folder:open'),
  addFree: () => ipcRenderer.send('free:add'),
  removeFree: id => ipcRenderer.send('free:remove', id),
  openSettings: () => ipcRenderer.send('settings:open'),
  quit: () => ipcRenderer.send('app:quit'),
  info: () => ipcRenderer.invoke('app:info')
});
