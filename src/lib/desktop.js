// Windows ilova (Electron) ko'prigi: preload.cjs bergan `window.dimed` ustidagi yupqa qatlam.
// Brauzerda (sayt) `window.dimed` yo'q — bu funksiyalar chaqirilmaydi.

const api = () => (typeof window !== 'undefined' ? window.dimed : null)

/** mockDb uchun saqlash adapteri: ma'lumot diskdagi faylga yoziladi (sinxron — yarim yozilib qolmaydi) */
export const desktopStorage = {
  read: () => api().store.read('db'),
  write: (text) => {
    const res = api().store.write('db', text)
    if (res && res.ok === false) throw new Error(res.error || 'Diskka yozib bo\'lmadi')
  },
  // qo'shimcha fayllar (oy xom punchlari: punches-YYYY-MM) — db.json dan alohida
  readFile: (name) => api().store.read(name),
  writeFile: (name, text) => api().store.write(name, text),
}

export const desktopAuth = {
  status: () => api().auth.status(), // { hasPassword }
  setup: (password) => api().auth.setup(password), // { ok, error? }
  verify: (password) => api().auth.verify(password),
  change: (oldPassword, newPassword) => api().auth.change(oldPassword, newPassword),
}

// Avtomatik olish jadvali va Telegram (token main jarayonda shifrlangan, bu yerga qaytmaydi)
export const desktopAuto = {
  getConfig: () => api().auto.getConfig(), // { fetchEnabled, fetchTime, tgEnabled, managerChatIds, notifyEmployees, hasToken, last, lastAutoDate }
  setConfig: (cfg) => api().auto.setConfig(cfg), // { ok, error? }
  setLast: (patch) => api().auto.setLast(patch),
}
export const desktopTelegram = {
  send: (messages) => api().telegram.send(messages), // [{chatId, text}] -> { ok, results:[{chatId, ok, error?}] }
  chats: (input) => api().telegram.chats(input), // { ok, chats:[{id, name, type}] }
  test: (input) => api().telegram.test(input),
}

export const desktopIsapi = {
  getConfig: () => api().isapi.getConfig(),
  setConfig: (cfg) => api().isapi.setConfig(cfg),
  test: (cfg) => api().isapi.test(cfg),
  fetchMonth: (month) => api().isapi.fetchMonth(month), // { ok, html, fileName, total, stateful, error? }
  onProgress: (cb) => api().isapi.onProgress(cb), // unsubscribe qaytaradi
}

export const desktopBackup = {
  save: () => api().backup.save(), // { ok, path?, canceled? }
  restore: () => api().backup.restore(),
  getExtra: () => api().backup.getExtra(), // { extraDir, last: { at, ok, path?, error? } }
  chooseExtra: () => api().backup.chooseExtra(),
  clearExtra: () => api().backup.clearExtra(),
  runExtra: () => api().backup.runExtra(),
}

export const desktopInfo = () => ({ version: api()?.version || '', dataDir: api()?.dataDir || '' })
