// Renderer (sayt kodi) uchun xavfsiz ko'prik. Node/Electron to'g'ridan-to'g'ri ochilmaydi.
const { contextBridge, ipcRenderer } = require('electron')

const info = ipcRenderer.sendSync('app:info')

contextBridge.exposeInMainWorld('dimed', {
  isDesktop: true,
  version: info.version,
  dataDir: info.dataDir,
  store: {
    read: (name) => ipcRenderer.sendSync('store:read', name),
    write: (name, text) => ipcRenderer.sendSync('store:write', name, text),
  },
  auth: {
    status: () => ipcRenderer.invoke('auth:status'),
    setup: (pw) => ipcRenderer.invoke('auth:setup', pw),
    verify: (pw) => ipcRenderer.invoke('auth:verify', pw),
    change: (oldPw, newPw) => ipcRenderer.invoke('auth:change', oldPw, newPw),
  },
  isapi: {
    getConfig: () => ipcRenderer.invoke('isapi:getConfig'),
    setConfig: (cfg) => ipcRenderer.invoke('isapi:setConfig', cfg),
    test: (cfg) => ipcRenderer.invoke('isapi:test', cfg),
    fetchMonth: (month) => ipcRenderer.invoke('isapi:fetchMonth', month),
    onProgress: (cb) => {
      const handler = (_e, p) => cb(p)
      ipcRenderer.on('isapi:progress', handler)
      return () => ipcRenderer.removeListener('isapi:progress', handler)
    },
  },
  mcp: {
    getStatus: () => ipcRenderer.invoke('mcp:getStatus'),
    setConfig: (cfg) => ipcRenderer.invoke('mcp:setConfig', cfg),
  },
  lan: {
    onRequest: (cb) => {
      const handler = (_e, req) => cb(req)
      ipcRenderer.on('lan:request', handler)
      return () => ipcRenderer.removeListener('lan:request', handler)
    },
    respond: (id, reply) => ipcRenderer.send('lan:response', id, reply),
    getStatus: () => ipcRenderer.invoke('lan:getStatus'),
    setConfig: (cfg) => ipcRenderer.invoke('lan:setConfig', cfg),
    listUsers: () => ipcRenderer.invoke('lan:listUsers'),
    addUser: (u) => ipcRenderer.invoke('lan:addUser', u),
    addEmployeesBulk: (list) => ipcRenderer.invoke('lan:addEmployeesBulk', list),
    setPassword: (id, pw) => ipcRenderer.invoke('lan:setPassword', id, pw),
    removeUser: (id) => ipcRenderer.invoke('lan:removeUser', id),
    generatePassword: () => ipcRenderer.invoke('lan:generatePassword'),
  },
  auto: {
    getConfig: () => ipcRenderer.invoke('auto:getConfig'),
    setConfig: (cfg) => ipcRenderer.invoke('auto:setConfig', cfg),
    setLast: (patch) => ipcRenderer.invoke('auto:setLast', patch),
  },
  onec: {
    getConfig: () => ipcRenderer.invoke('onec:getConfig'),
    setConfig: (cfg) => ipcRenderer.invoke('onec:setConfig', cfg),
    setLast: (patch) => ipcRenderer.invoke('onec:setLast', patch),
    fetch: (month, input) => ipcRenderer.invoke('onec:fetch', month, input),
    pushStatus: () => ipcRenderer.invoke('onec:pushStatus'),
    newPushToken: () => ipcRenderer.invoke('onec:newPushToken'),
    inboxRemove: (docIds) => ipcRenderer.invoke('onec:inboxRemove', docIds),
  },
  telegram: {
    send: (messages) => ipcRenderer.invoke('telegram:send', messages),
    chats: (input) => ipcRenderer.invoke('telegram:chats', input),
    test: (input) => ipcRenderer.invoke('telegram:test', input),
  },
  update: {
    status: () => ipcRenderer.invoke('update:status'),
    check: () => ipcRenderer.invoke('update:check'),
    download: () => ipcRenderer.invoke('update:download'),
    install: () => ipcRenderer.invoke('update:install'),
    onStatus: (cb) => {
      const h = (_e, st) => cb(st)
      ipcRenderer.on('update:status', h)
      return () => ipcRenderer.removeListener('update:status', h)
    },
    onProgress: (cb) => {
      const h = (_e, p) => cb(p)
      ipcRenderer.on('update:progress', h)
      return () => ipcRenderer.removeListener('update:progress', h)
    },
  },
  backup: {
    save: () => ipcRenderer.invoke('backup:save'),
    restore: () => ipcRenderer.invoke('backup:restore'),
    getExtra: () => ipcRenderer.invoke('backup:getExtra'),
    chooseExtra: () => ipcRenderer.invoke('backup:chooseExtra'),
    clearExtra: () => ipcRenderer.invoke('backup:clearExtra'),
    runExtra: () => ipcRenderer.invoke('backup:runExtra'),
  },
})
