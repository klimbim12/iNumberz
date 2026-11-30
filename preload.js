const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (p) => ipcRenderer.invoke('settings:set', p),
  listLessons: () => ipcRenderer.invoke('lesson:list'),
  getLesson: (id) => ipcRenderer.invoke('lesson:get', id),
  saveLesson: (l) => ipcRenderer.invoke('lesson:save', l),
  deleteLesson: (id) => ipcRenderer.invoke('lesson:delete', id),
  openFolder: (id) => ipcRenderer.invoke('lesson:openFolder', id),
  addMaterial: (id, name, bytes) => ipcRenderer.invoke('material:add', id, name, bytes),
  readMaterial: (id, rel) => ipcRenderer.invoke('material:read', id, rel),
  removeMaterial: (id, rel) => ipcRenderer.invoke('material:remove', id, rel),
  writeImage: (id, name, bytes) => ipcRenderer.invoke('image:write', id, name, bytes),
  aiCheck: () => ipcRenderer.invoke('ai:check'),
  aiLogin: () => ipcRenderer.invoke('ai:login'),
  aiInstall: () => ipcRenderer.invoke('ai:install'),
  aiPickPath: () => ipcRenderer.invoke('ai:pickPath'),
  aiResetPath: () => ipcRenderer.invoke('ai:resetPath'),
  aiSend: (req) => ipcRenderer.invoke('ai:send', req),
  aiCancel: (id) => ipcRenderer.invoke('ai:cancel', id),
  onAiEvent: (fn) => ipcRenderer.on('ai:event', (_e, m) => fn(m)),
  buildNumbers: (spec, name) => ipcRenderer.invoke('numbers:build', spec, name),
  reveal: (p) => ipcRenderer.invoke('file:reveal', p)
});
