# Dimed Salary — Handoff

## Audit 09.12.2026 bo'yicha ishlar (muddat: 10.12.2026)

Har bosqich — alohida branch va PR (`main`ga, tartib bilan merge qiling: B1 → B2 → ...).
Yangi sessiya shu jadvaldan davom etadi.

| Bosqich | Bandlar | Branch | Holat |
|---|---|---|---|
| B1 — hisob xatolari | 2–7, 9, 14, 22 (11) | `claude/b1-hisob-tuzatishlari` | ✅ tayyor |
| B2 — tuzatishlar saqlanishi, qo'lda tuzatish UI | 1, 10, 18, 21 | `claude/b2-tuzatishlar` | ✅ tayyor |
| B3 — tarix va snapshot | 8, 34 | `claude/b3-snapshot-tarix` | ✅ tayyor |
| B4 — xodimlar, reyting, validatsiya | 12, 13, 17 | `claude/b4-xodimlar-reyting` | ✅ tayyor |
| B5 — logo, bayram, zaxira, oyni yopish | 19, 24, 25, 26 | `claude/b5-logo-bayram-zaxira` | ✅ tayyor |
| B6 — avtomatik olish va Telegram | 23, 28 | `claude/b6-avto-olish-telegram` | ✅ tayyor |
| B7 — LAN, parollar, xodim sahifasi | 16, 37 (36) | `claude/b7-lan-parollar` | ✅ tayyor |
| B8 — MCP server | 15 | `claude/b8-mcp-server` | ✅ tayyor |
| B9 — 1C avans va eksport | 20, 29, `1C-TODO.md` | `claude/b9-1c-avans-eksport` | ✅ tayyor |
| B10 — qo'shimchalar | 27, 30, 31, 32, 33, 35 | `claude/b10-qoshimchalar` | ✅ tayyor |

**Exe yig'ish:** Linux konteynerda wine ishlamaydi (NSIS uninstaller wine talab qiladi). Exe GitHub Actions →
«Windows ilova» workflow'i (`workflow_dispatch`, windows-latest) bilan yig'iladi; artefakt: `Dimed-Salary-Windows`.

### B1 — nima qilindi
- `two_shifts` juftligi 26 soatgacha (`FREE_MAX_SESSION`).
- Ochiq smenada (Уход hali yo'q) Приход'dan ≥4 soat keyingi Приход — chiqish (xato tugma), cap ichida.
- Takror punchlar: bir xil holat, 60 soniya ichida — bitta (`buildShiftsFromPunches` va `desktop/isapi.cjs` `dedupeRecords`).
- `settings.min_shift_minutes` (standart 60, Sozlamalarda): undan qisqa kun hisoblanmaydi, izoh `short` (at–last, daqiqa) qoladi; qo'lda tuzatilgan kunga tegilmaydi.
- Yozuvsiz xodimda ham `two_shifts`/`duty_24h` qo'llanadi (`recordKind([])` = `sessions`).
- Overtime/dam olish kuni stavkasi: jadval soatlaridan har doim tushlik ayriladi; ishlangan vaqtdan (juftliklarda) ayrilmaydi; overtime chegarasi o'zgarmagan.
- `two_shifts`/`duty_24h` (fix va kunbay): smenalar `duty_days`dan oshsa — to'lov `duty_days` bilan cheklanadi, izohda «N ta ortiqcha smena to'lanmadi».
- `recalculateMonth`: nofaol xodim, shu oyda ishlagan kuni bo'lmasa, hisobdan chiqadi (ishlagan bo'lsa haqi saqlanadi — oy yopilmasdan ketgan xodim puli yo'qolmasin).
- Xom punchlar oy bo'yicha saqlanadi: desktop — `data/punches-YYYY-MM.json`, demo — localStorage, Supabase — `settings` jadvali (`punches:YYYY-MM` kaliti, sxema o'zgarmaydi). «Qayta hisoblash» (va avans o'zgarishi) ular bo'lsa juftlikni qaytadan quradi; qo'lda tuzatilgan kunlar saqlanadi (`calcEmployeeSalary({ dayOverrides })`).

### B1 — qolgan
- Noyabrni terminaldan **qayta olish** kerak (xom punchlar faqat yangi olishda saqlanadi). B2 merge qilingach, qo'lda tuzatishlar qayta olishda saqlanadi.

### B2 — nima qilindi
- **Tuzatishlar alohida saqlanadi** (`day_overrides`, oy bo'yicha: desktop/demo — `db.json` ichida `day_overrides`, Supabase — `settings` `overrides:YYYY-MM`). Har qayta olish (`processIvmsFile`) va qayta hisobda avtomatik qayta qo'llanadi. Eski oylardagi tuzatishlar (faqat attendance dagi «Qo'lda tuzatilgan») birinchi ishlatishda ko'chiriladi (`loadDayOverrides` / `mergeOverrides`).
- Tuzatishda kunning asl holati (`orig`) saqlanadi → «Tuzatishni bekor qilish» kunni asl holiga qaytaradi.
- `saveDayFixes(month, fixes, { actor })`: bir nechta kun birdan, audit log (`audit_log`: kim, qachon, xodim, kun, oldin → keyin, izoh). Ko'rish: Sozlamalar → «O'zgarishlar jurnali».
- Tuzatish oynasi (`SalaryDetail`): faqat soat (sana qatordan, chiqish < kirish → ertasi kun), muammoli punch vaqti avtomatik (masalan «Ketaman bosilmagan 12:57» → kirish 12:57), tez tugmalar (jadval boshi / tugashi / to'liq kun / kelmagan), izoh, belgilab ommaviy tuzatish, «Faqat muammoli kunlar» filtri, saqlangach keyingi muammoli kun ochiladi, muammoli qatorlar sariq.
- «Oylik hisoblash» jadvalida «Muammoli kun» ustuni (har xodim bo'yicha soni). Qisqa smena ham ogohlantirishlar ro'yxatida.
- Terminaldan qayta olish tasdig'i matni: tuzatishlar saqlanadi.

### B2 — qolgan / keyingi qadam
- Audit log hozircha faqat kun tuzatishlarini yozadi; boshqa o'zgarishlar (avans, xodim) B7 (rollar) bilan qo'shiladi.

### B3 — nima qilindi
- `src/lib/termsHistory.js`: xodim shartlari (oylik, stavka, jadval, ish kunlari, smena) o'zgarsa `employees.terms_history`ga yoziladi: `[{ from: 'YYYY-MM', terms, changed_at }]`. Ishchi formasida «qaysi oydan amal qiladi» maydoni bor (standart joriy oy). Guruh stavkalari va ommaviy oylik joriy oydan yoziladi.
- Hisob (`computeReport` va «Qayta hisoblash») o'sha oyda amalda bo'lgan shartlar bilan qilinadi (`termsForMonth`). Oylik hali kiritilmagan xodimga birinchi oylik o'tgan oylarga ham amal qiladi (2.1 holati).
- Avans o'zgarganda (snapshot bilan) eski snapshot'da yo'q maydon xavfsiz standartdan olinadi (`SNAPSHOT_DEFAULTS`: `two_shifts`/`duty_24h` = false), hozirgi kartochkadan emas (2.2 holati).
- `recalculateMonth` endi `{ ok, warnings }` qaytaradi: snapshot'da oylik 0/bo'sh xodimlar haqida ogohlantirish («Oylik hisoblash» xabarida, Avanslar — alert).
- Supabase: `employees.terms_history jsonb` (schema.sql — qayta ishga tushiring).

### B3 — qolgan / keyingi qadam
- Sentyabr: oyliklar kiritilgan bo'lsa, «Qayta hisoblash» bosilsin (ogohlantirish chiqadi). Tarix yo'q eski o'zgarishlar (masalan Sattorova `two_shifts`) uchun ishchi formasida shartni qayta saqlab, to'g'ri oyni tanlash mumkin.

### B4 — nima qilindi
- `src/lib/ranking.js`: «Ideal» = davomat ≥ 80% (kelgan/kutilgan), `two_shifts`/`duty_24h` chiqarilgan, eng kam kech; hisoblangan kuni/soati yo'qlar — alohida «Ma'lumot yo'q» kartasi, «eng kam» ro'yxatlariga kirmaydi. Dashboard ham shu qoidada.
- `src/lib/employeeChecks.js`: forma va ro'yxatda ogohlantirish («Tekshiring» belgisi): oylik < 100 000, `duty_days` > 20, haftada < 6 ish kuni, faol xodimda oylik yo'q. Saqlashni to'xtatmaydi.
- Ishchilar: standart filtr «Faol», «Nofaol (N)» filtri. Faol xodimni o'chirish — tarixi bo'lsa nofaol qiladi; nofaol xodimni o'chirish — tasdiq bilan butunlay o'chiradi (`purgeEmployee`): hisoblarda `employee_snapshot.employee_name`, avanslarda `employee_name` qoladi; qayta hisobda o'chirilgan xodim hisobi o'zgarmay saqlanadi. Supabase rejimida tarixli xodim faqat nofaol (FK restrict).
- Snapshot'da endi `employee_name` ham saqlanadi.

### B4 — qolgan / keyingi qadam
- Keyingi: B5 (19 logo, 24 bayramlar, 25 zaxira, 26 oyni yopish tekshiruvi).

### B5 — nima qilindi
- **Logo (19):** `Dimedklinika/dimed.uz` dagi logo → `src/assets/dimed-logo.svg` (login, payslip — inline SVG), `src/assets/dimed-icon.svg` (sidebar, `public/favicon.svg`), `desktop/assets/icon.png` 512×512 (exe ikonkasi `build.win.icon`, oyna ikonkasi).
- **Bayramlar (24):** `src/lib/holidays.js` — doimiy sanalar (1.01, 8.03, 21.03, 9.05, 1.09, 1.10, 8.12) + e'lon qilingan hayitlar (2025, 2026). Sozlamalar → «O'zbekiston bayramlarini qo'shish» (yil tanlanadi, takrorsiz). Hayit sanasi noma'lum yil uchun ogohlantirish. **Saqlash tugmasini bosish kerak.**
- **Qo'shimcha zaxira (25):** Sozlamalar → Zaxira → «Papkani tanlash» (ikkinchi disk/fleshka). Dastur ochilganda va har soatda tekshirib, kuniga bir marta `<papka>/DimedSalary-zaxira/YYYY-MM-DD/` ga `db.json` + `punches-*.json` nusxalanadi, oxirgi 14 kun saqlanadi; holat (oxirgi vaqt/xato) ko'rinadi. Kod: `fileStore.backupTo`, `main.cjs` `runExtraBackup`, IPC `backup:*Extra`.
- **Oyni yopish (26):** «Oyni yopish» (Oylik hisoblash va Oylik tarixi) avval tekshiruv oynasini ochadi: tuzatilmagan muammoli kunlar (xodim bo'yicha), oyligi kiritilmaganlar, 0 kunlilar → «Baribir yopish» / «Bekor qilish» (`src/lib/monthClose.js`, `MonthCloseDialog.jsx`).

### B5 — qolgan / keyingi qadam
- 2027 hayit sanalari e'lon qilingach `UZ_EID`ga qo'shing (yoki qo'lda Sozlamalarda).
- Keyingi: B6 (23 — har kuni 23:00 terminaldan avtomatik olish + Dashboard «bugun Уход bosmaganlar», 28 — Telegram).

### B6 — nima qilindi
- **Avtomatik olish (23):** Sozlamalar → «Avtomatik olish va Telegram»: yoqish + vaqt (standart 23:00). Renderer har daqiqada tekshiradi (`AutoFetchRunner` → `autoFetchTick`): vaqt kelgan, bugun hali olinmagan va terminal sozlangan bo'lsa — joriy oy terminaldan olinadi va hisoblanadi (`processIvmsFile`, qo'lda tuzatishlar saqlanadi). Oy almashganda o'tgan oy ham bir marta qayta olinadi; yopilgan oy o'tkaziladi. Oyna yig'ilganda ham ishlashi uchun `backgroundThrottling: false`. **Dastur ochiq (yoki yig'ilgan) turishi kerak** — yopiq bo'lsa olinmaydi.
- **Dashboard:** «Bugun Уход bosmaganlar» kartasi (bugun ma'lumot bo'lmasa — oxirgi ma'lumotli kun), smenali xodimlar chiqarilgan; Windows ilovada «Terminaldan yangilash» tugmasi (Telegram yubormaydi, jadval kunini band qilmaydi). Olishdan keyin Dashboard statistikasi ham yangilanadi.
- **Telegram (28):** bot tokeni main jarayonda OS shifrlashi bilan saqlanadi (`desktop/notify.cjs`, `auto.json`), rendererga qaytmaydi. Rahbar chat ID(lar)iga ro'yxat (hamma bosgan bo'lsa — tasdiq; olishda xato bo'lsa — ogohlantirish). Ixtiyoriy: xodimning o'ziga (Ishchilar kartochkasida «Telegram chat ID»). Payslip/pul yuborilmaydi. «Chat ID topish» (getUpdates), «Test xabar», «Hozir bajarish» tugmalari; oxirgi natija kartada ko'rinadi.
- Supabase: `employees.telegram_chat_id text` (schema.sql).
- Sozlash: @BotFather → /newbot → token; rahbar botga /start yozadi → «Chat ID topish» → «Rahbarga qo'shish» → Saqlash → «Test xabar».

### B6 — qolgan / keyingi qadam
- Keyingi: B7 (16 — LAN HTTP server, 37 — parol bilan kirish: boshqaruvchi/xodim, tuzatish so'rovlari).

### B7 — nima qilindi
- **LAN server (16):** Sozlamalar → «Lokal tarmoq…» → Yoqish + port (standart 8787). `desktop/lanServer.cjs` (node:http, Electron main):
  - `dist-desktop` sahifasini beradi va unga `window.__DIMED_LAN__` belgisini qo'shadi;
  - faqat xususiy IP'lar (10/8, 172.16/12, 192.168/16, 127/8, 169.254/16, ::1, fc00::/7, fe80::/10) — qolganlariga 403;
  - sessiya: HttpOnly + SameSite=Strict cookie, 12 soat;
  - POST so'rovlarda CSRF uchun `x-dimed: 1` sarlavhasi va JSON talab qilinadi.
- **Bitta yozuvchi:** brauzer (`IS_LAN`) to'liq ilovani oladi, lekin `db.*` chaqiruvlari `POST /api/db` orqali ketadi: main → IPC `lan:request` → exe oynasidagi `LanBridge` → o'sha `db.js`. Shuning uchun `db.json` ni faqat exe yozadi, fayl buzilmaydi. **Exe ochiq turishi kerak** (kirish ekranida bo'lsa ham bo'ladi).
- **Parollar (37):**
  - faqat parol bilan kirish, login maydoni yo'q;
  - 2 rol: boshqaruvchi (to'liq ilova) va xodim (faqat «Mening davomatim»);
  - `desktop/lanUsers.cjs`: scrypt (tuz bilan) xeshi; parolni tez topish va takrorlanmasligini tekshirish uchun HMAC-SHA256(maxfiy kalit, parol) ham saqlanadi. Kalit OS shifrlashi bilan `lan-users.json` da turadi;
  - minimal uzunlik 6, «Yaratish» tugmasi parolni avtomatik tuzadi;
  - **parol yaratish/o'zgartirish/o'chirish faqat exe Sozlamalarida (IPC), HTTP da bunday yo'l yo'q;**
  - 5 marta xato parol — shu IP 5 daqiqa bloklanadi;
  - parol o'zgarsa yoki o'chirilsa, foydalanuvchi sessiyalari yopiladi. Nofaol xodim kira olmaydi.
- **Xodim sahifasi:**
  - oy natijasi (net, kunlar, kechikish, avans), kunlar va muammoli kunlar (filtr bilan);
  - har kun uchun «So'rov» (kirish/chiqish soati + izoh, «kelmagan» ham mumkin);
  - `employee_id` faqat serverdagi sessiyadan olinadi, boshqa xodimning ma'lumoti ko'rinmaydi;
  - yopilgan oyga va kelajakdagi kunga so'rov yuborib bo'lmaydi.
- **So'rovlar sahifasi** (exe va LAN boshqaruvchisi, nav'da kutilayotganlar soni bilan): «Tasdiqlash» → `saveDayFixes` (`day_overrides` + qayta hisob + audit); «Rad etish» sabab bilan (xodimga ko'rinadi). Ma'lumot `fix_requests` da (desktop: `db.json`; Supabase: `settings` kaliti).
- **Audit (36→37):** LAN boshqaruvchisining yozish amallari `«Ism (LAN)»` nomi va vaqti bilan audit logga tushadi; tuzatishlar va rad etishlar ham yoziladi.

### B7 — qolgan / keyingi qadam
- Joriy oyni oy o'rtasida hisoblaganda kelajakdagi kunlar «kelmagan» sifatida chiqadi (eski xatti-harakat; xodim sahifasida ham ko'rinadi). Keyinchalik bugungacha cheklash kerak bo'lishi mumkin.
- «Faqat ko'rish» roli (16) 37-band bo'yicha hozircha qo'shilmadi: ikki rol bor, boshqaruvchi va xodim.
- Keyingi: B8 (15 — MCP server).

### B8 — nima qilindi
- `desktop/mcp/server.cjs` — stdio MCP server (JSON-RPC, SDK'siz; exe'ning o'zi bilan `ELECTRON_RUN_AS_NODE=1` orqali ishlaydi, `asarUnpack: desktop/mcp/**`).
- Tool'lar (`desktop/mcp/tools.cjs`): `list_employees`, `get_month_report`, `get_employee_salary`, `list_day_issues`, `list_advances` (o'qish); `fix_day`, `add_advance`, `recalculate_month` (yozish). Yozish — ikki qadam: `confirm` siz faqat o'zgarish ko'rsatiladi, `confirm: true` bilan bajariladi. Xodim — ID, IVMS ID yoki F.I.Sh. (qismi) bo'yicha; bir nechta mos kelsa — nomzodlar ro'yxati.
- **Bitta yozuvchi:** dastur ochiq bo'lsa MCP `127.0.0.1:8788` (`desktop/mcpEndpoint.cjs`, Bearer token `mcp.json`) → IPC → renderer'dagi ma'lumot qatlami (`src/lib/mcpBridge.js`: o'qish — ruxsat ro'yxati; yozish — `saveDayFixes`, `createAdvance` + qayta hisob, `recalculateMonth`; yopiq oy rad etiladi; audit «AI (MCP)»). Dastur yopiq bo'lsa — faqat o'qish (`db.json`, qulf bo'shashini kutadi).
- `fileStore.withFileLock` — `db.json.lock` (yozish paytida), eskirgan qulf 10 soniyadan keyin olinadi.
- Sozlamalar → «AI (MCP) ulanishi»: yoqish, port, tokenni yangilash, Claude Desktop config (nusxa olish). README: `desktop/README.md#ai-mcp-ulanishi`.
- Testlar: `desktop/mcp/mcp.test.js`, `src/lib/b8.test.js`.

### B8 — qolgan / keyingi qadam
- MCP standart o'chiq — egasi Sozlamalarda yoqadi.
- Keyingi: B9 (20 — 1C avanslarini olish, 29 — 1C eksport, `1C-TODO.md`).

### B9 — nima qilindi
- `desktop/onec.cjs` (main): sozlama `onec.json` (parol safeStorage), so'rov — HTTP-servis (`?month=YYYY-MM`, JSON `items`) yoki OData (`Document_…`, oy filtri, `Posted`, `$expand`), Basic auth, 30 s timeout, javobni bir xil ko'rinishga keltirish (noto'g'ri qatorlar sababi bilan). IPC `onec:getConfig/setConfig/setLast/fetch`.
- `src/lib/onec.js`: xodimni moslash (qo'lda moslash → IVMS ID → F.I.Sh.: kirill/lotin, apostrof, x/h, q/k, otasining ismi farqi e'tiborsiz; bitta so'z — faqat nomzod), reja (yangi / avval olingan / oy yopilgan / topilmadi / tanlash kerak), import (`onec_doc_id` bilan, takror tekshiruv, audit `advance_add`, oy qayta hisobi), avtomatik (kuniga bir marta, oy boshida o'tgan oy ham; faqat aniq moslanganlar).
- UI: Avanslar → «1C dan olish» oynasi (`OnecImportDialog`), Sozlamalar → «1C (MedHisob) — avanslar» (ulanishni tekshirish, avtomatik olish, moslashlarni tozalash).
- 29: `src/lib/onecExport.js` — Oylik tarixi → «1C (JSON)» / «1C (Excel)» (`accrued`, `penalties`, `advance` + hujjatlari, `deductions`, `net`; yopilmagan oy — tasdiq bilan, `closed:false`).
- `1C-TODO.md` — 1C tomoni: HTTP-servis (modul namunasi), OData varianti, maydonlar, JSON namunasi, test so'rovi, eksport formati.
- Supabase: `advances.onec_doc_id` (+ unique index) — schema.sql.
- Testlar: `desktop/onec.test.js`, `src/lib/b9.test.js`.

### B9 — qolgan / keyingi qadam
- 1C tomoni (`1C-TODO.md`) — 1C dasturchisi qiladi; MedHisob'dagi haqiqiy hujjat/maydon nomlari aniqlanib, HTTP-servis moduliga qo'yiladi.
- 1C da hujjat keyin o'zgartirilsa/bekor qilinsa, ilovaga avtomatik yetmaydi (avansni qo'lda o'chirib, qayta olish).
- Keyingi: B10 (27, 30, 31, 32, 33, 35).

### B10 — nima qilindi
- **35 — erta ketish:** kunlik qatorda `early_leave_minutes` (jadval tugashi − chiqish − imtiyoz; faqat ish kunida, smenali xodimlarda yo'q). Hisobotda `early_leave_count/minutes`, Excel'da ustunlar, Reyting → «Eng ko'p erta ketgan», «Ideal» kechikish + erta ketish bo'yicha. Jarima `settings.early_leave_penalty_per_min` (standart 0) — `penalties` ga qo'shiladi.
- **33 — bonus/ushlanma:** oy bo'yicha `month_data` (`adjustments:YYYY-MM`) — `src/lib/monthDataActions.js` (`addAdjustment/removeAdjustment`, sabab majburiy, audit, qayta hisob). Net: `+ bonus − deduction`. UI: xodim oynasi → «Bonus va ushlanmalar». 1C eksportida `bonus`, `other_deductions`.
- **32 — sababli kun:** `day_overrides` ga `excuse: vacation|sick|leave` (qayta olishda saqlanadi). «Kelmagan» hisoblanmaydi; pullik/pulsiz — `settings.excused_paid` (standart: ta'til va kasallik pullik, ruxsat pulsiz). Hisobotda `excused_days/excused_paid_days`, izohda alohida qator. UI: kun tahririda «Ta'til / Kasallik / Ruxsat».
- **31 — smena grafigi:** «Smena grafigi» sahifasi (`src/pages/Schedule.jsx`): smenali faol xodimlar × kunlar, «Kun ora (1/2)», «Kelganlari», «Tozalash». `month_data` (`schedule:YYYY-MM`). Grafik bo'lsa kutilgan smena = grafikdagi kunlar soni (`duty_days` o'rniga); grafikda bor, lekin kelmagan kunlar qizil va izohda (`missed_scheduled`).
- **30 — avtomatik yangilanish:** `desktop/updater.cjs` (tashqi kutubxonasiz — paketda `node_modules` yo'q): GitHub Releases API → versiya solishtirish → yuklab olish (hajm + `latest.yml` sha512) → `store.snapshot('yangilanish-<versiya>')` + fleshka zaxirasi → NSIS `/S --updated --force-run`. Ishga tushgandan 20 s keyin va har 6 soatda tekshiradi; sarlavhada «Yangi versiya» belgisi, Sozlamalar → «Yangilanish». `package.json`: `version 1.1.0`, `build.publish` (github) — `latest.yml` yaratilishi uchun (`--publish never` qoladi). `desktop.yml`: tegda Release'ga exe + `latest.yml` + `.blockmap`.
- **27 — `docs/terminal.md`:** Hikvision «Attendance Mode → Manual and Auto», 12:00 chegarasi, tungi xodimlar uchun eslatma.
- Supabase `schema.sql`: `salary_calculations` (`early_leave_*`, `bonus_total`, `deduction_total`, `excused_*`, `missed_scheduled`), `attendance_records` (`early_leave_minutes`, `excuse`), RPC'lar yangilandi. Yangi oy ma'lumoti `settings` jadvalida (`schedule:/adjustments:` kalitlari) — jadval qo'shilmagan.
- Testlar: `src/lib/b10.test.js`, `desktop/updater.test.js`. Jami 306 test.

### B10 — qolgan / keyingi qadam
- **Birinchi Release:** hamma PR'lar (#17 → #26) merge qilingach, `main` da `git tag v1.1.0 && git push origin v1.1.0` → Actions exe'ni Release'ga qo'yadi. Hozir o'rnatilgan 1.0.0 da yangilagich yo'q — 1.1.0 ni bir marta qo'lda o'rnating; keyingi versiyalar (1.1.1, …) tugma bilan yangilanadi. Har relizda `package.json` versiyasini oshiring.
- Supabase (veb) rejimida: `schema.sql` dagi `alter table` va RPC'larni SQL Editor'da qayta ishga tushiring.
- Terminal sozlamasi (27) — qurilmada qo'lda; bir haftadan keyin muammoli kunlar sonini solishtiring.

### B11 — hammaga parol berish (egasi so'rovi, 10.12)
- Sozlamalar → «Lokal tarmoq» → «Hammaga parol berish (N)»: paroli yo'q faol xodimlarga noyob parol (`lanUsers.addEmployeesBulk`, IPC `lan:addEmployeesBulk`), keyin bir martalik oyna: ro'yxat, «Nusxa olish», «Chop etish» (`src/lib/passwordSheet.js` — A4 kartochkalar, logo, manzil, yo'riqnoma; yashirin iframe orqali, Electron'da ham ishlaydi).
- Testlar: `desktop/lanUsers.test.js`, `src/lib/passwordSheet.test.js`.

## Umumiy yakun (B1–B10)
- Barcha 37 band bajarildi (36 — 37 ga birlashtirilgan: boshqaruvchi va xodim rollari).
- **Egasi qiladigan ishlar:**
  1. PR'larni tartib bilan merge qilish: B1 (#17) → … → B10.
  2. Exe'ni o'rnatish (Actions artefakti yoki `v1.1.0` Release).
  3. Noyabrni terminaldan **qayta olish** (xom punchlar saqlanadi, 2–6-bandlar to'liq ishlaydi), keyin «Qayta hisoblash».
  4. Xodim kartochkalarini tuzatish (audit 4-bo'lim: oylik 1 so'm, `duty_days` 30/26, dam olish kunlari), bayramlarni qo'shish (Sozlamalar → «O'zbekiston bayramlari»).
  5. 1C tomoni — `1C-TODO.md`; terminal — `docs/terminal.md`.

---

**Holat (2026-09-24):**
- `main` = `0909da5` (PR #6 merge qilingan).
- CI yashil.
- Sayt onlayn va Supabase rejimida ishlayapti, egasi tomonidan tekshirilgan.

| | |
|---|---|
| Repo | https://github.com/santyx-afk/avtoxisobchidimed |
| Sayt (Netlify) | https://avtohisobchidimed.netlify.app |
| Oxirgi katta o'zgarish | PR #6 — kod sharhi bo'yicha 5 bosqichli tuzatish |

---

## 1. Loyiha nima

Dimed klinikasi uchun oylik hisoblash tizimi:
- Hikvision **IVMS-4200** davomat hisobotidan har bir xodim oyligini hisoblaydi: kech qolish, overtime, dam olish kunlari, avans.
- Belgilangan va hisoblangan oylik orasidagi **farq sabablarini** yozib beradi.

**Stek:**
- React 18 + Vite, Tailwind;
- Supabase (Postgres, Auth, Storage);
- Netlify;
- Python agent (klinika kompyuterida).

---

## 2. Fayllar xaritasi

| Fayl | Vazifasi |
|---|---|
| `src/lib/salaryCalc.js` | Hisob dvigateli: `buildShifts` (Punch Report), `buildShiftsFromPunches` (Приход/Уход juftliklari), `calcEmployeeSalary` |
| `src/lib/ivmsParser.js` | IVMS HTML-xls parser: format aniqlash (`punch_report` / `raw_records`), 11 ustunlik chunk, qayta sinxronlash, oyni aniqlash |
| `src/lib/readReportFile.js` | Fayl o'qish: UTF-8/UTF-16/1251 HTML yoki haqiqiy `.xls/.xlsx` (SheetJS) |
| `src/lib/runCalculation.js` | Xodimlarni moslash (IVMS ID → ism), `computeReport`, `saveReport`, `recalculateMonth` |
| `src/lib/db.js` | Ma'lumot qatlami: `realDb.js` (Supabase) yoki `mockDb.js` (DEMO, localStorage) |
| `src/lib/realDb.js` | Supabase so'rovlari: sahifalash (`selectAll`), tranzaksiyali RPC'lar |
| `src/lib/auth.jsx`, `authRole.js` | Supabase Auth + `staff` rol tekshiruvi; DEMO'da nickname login |
| `src/lib/agentStorage.js` | Agent yuklagan fayllarni Storage'dan olib avtomatik hisoblash |
| `src/lib/monthLock.js` | Oyni qulflash (`settings.locked_months`) |
| `supabase/schema.sql` | To'liq sxema: jadvallar, RLS, funksiyalar, storage. **Idempotent** |
| `agent/ivms_agent.py` | Python agent: `folder` yoki `isapi` rejim, Storage'ga yuklash |
| `.github/workflows/ci.yml` | CI: lint, test, build, agent sintaksisi |

---

## 3. Muhit

**Netlify environment variables:**
- `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` — Supabase → Project Settings → API bo'limidan.
- `VITE_IVMS_BUCKET` — ixtiyoriy, standart qiymati `ivms-reports`.
- `VITE_USERS` production'da **kerak emas**, u faqat DEMO rejim uchun.

**Rejimlar:**
- Supabase o'zgaruvchilari bo'sh bo'lsa, sayt **DEMO** rejimda ishlaydi: login `admin`/`admin`, ma'lumotlar brauzerda saqlanadi.
- Ular o'rnatilgan bo'lsa, login **Supabase Auth** orqali (email + parol).

**Supabase:**
- `supabase/schema.sql` SQL Editor'da ishga tushiriladi. Uni qayta ishga tushirish xavfsiz.
- Sxema o'zgargan har commit'dan keyin uni qayta ishga tushiring.

> ⚠️ Akkauntdagi `santyxdb` loyihasi **boshqa ilovaning** (Telegram bot) bazasi. Bu loyiha uchun ishlatilmaydi, u yerda `schema.sql`ni ishga tushirmang, chunki `settings` jadvali to'qnashadi.

---

## 4. Foydalanuvchilar va rollar

Rol `app_metadata.role` maydonida saqlanadi. Uni faqat administrator SQL orqali beradi, foydalanuvchi o'zi o'zgartira olmaydi.

1. Supabase → Authentication → Users → **Add user**. Email + parol kiriting, "Auto Confirm User"ni belgilang.
2. SQL Editor'da rol bering:

```sql
-- xodim (to'liq ruxsat)
update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"staff"}'::jsonb
 where email = 'xodim@dimed.uz';

-- IVMS agent (faqat ivms-reports bucketiga yuklash)
update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"agent"}'::jsonb
 where email = 'agent@dimed.uz';
```

3. Rol berilgach, foydalanuvchi qayta login qilishi kerak.

Authentication → Sign In / Providers bo'limida **"Allow new users to sign up" o'chirilgan** bo'lishi kerak.

---

## 5. Xavfsizlik modeli

- **Jadvallar:** RLS siyosati `staff_all` — faqat `app_role() = 'staff'` foydalanuvchiga ruxsat beradi. `anon` uchun barcha jadvallar `revoke` qilingan.
- **Storage (`ivms-reports`):**
  - `staff` — to'liq ruxsat;
  - `agent` — faqat insert/select/update, o'chirish yo'q.
- **Frontend:** sessiya saqlanadi (`persistSession`). `staff` roli bo'lmagan hisob kirganda tizimdan chiqariladi.
- **Agent:** `service_role` kalitni ishlatmaydi, `agent` rolidagi foydalanuvchi bilan kiradi.
- **Netlify:** `X-Frame-Options`, `nosniff`, `Referrer-Policy` sarlavhalari o'rnatilgan.

---

## 6. Hisoblash qoidalari (biznes mantiq)

**Hisoblash turlari:**
- **Fix:** kunlik stavka = oylik ÷ kutilgan ish kunlari. Kelmagan har bir kun uchun kunlik stavka ushlanadi.
- **Kunbay:** kunlik summa × kelgan kunlar.
- **Soatbay:** ishlangan soat × stavka.

**Qoidalar:**
- **Kechikish:** kirish − ish boshlanishi − grace. Jarima = daqiqa × narx.
- **Overtime:** faqat jadvaldagi soatlar to'liq ishlangandan keyin: `min(chiqish − ish tugashi, ishlangan − jadval)`.
- **Dam olish / bayram:** koeffitsient bilan to'lanadi. Bayram kutilgan ish kuniga kirmaydi.
- **Bitta punch:** to'liq kun hisoblanadi, izohda "tekshiring" deyiladi. Kechikish faqat punch ish boshiga yaqin bo'lsa yoziladi.
- **Tungi smena** (tugash vaqti < boshlanish vaqti): punchlar smena boshlangan sanaga juftlanadi. Ajratish nuqtasi — smena tugashi va boshlanishi o'rtasi.
- **Oy:** fayldagi eng ko'p uchragan oy olinadi. Boshqa oy yozuvlari hisoblanmaydi va ogohlantirish chiqadi.
- **Xodimlarni moslash:** avval IVMS ID, keyin ism (faqat bir ma'noli bo'lsa).
  - Bir xil ismlilar avtomatik moslanmaydi, ogohlantirish chiqadi.
  - Moslangan xodimga IVMS ID o'zi yoziladi.
- **Snapshot:** hisobotga sozlamalar (`settings_snapshot`), natijaga xodim shartlari (`employee_snapshot`) yoziladi.
  - Avans o'zgarsa, oy o'sha saqlangan shartlar bilan qayta hisoblanadi.
  - «Qayta hisoblash» tugmasi hozirgi shartlarni qo'llaydi.
  - Sozlamalarni saqlash o'tgan oylarni qayta hisoblamaydi.
- **Qulf:** qulflangan oyga hisobot saqlash, qayta hisoblash, avans qo'shish yoki o'chirish mumkin emas. Qulf JS'da ham, RPC'da ham tekshiriladi.

---

### 6.1. Yangi format: «Отчет об исходных записях» (KELDI-KETTI)

Xom punchlar (bitta qator = bitta punch). Parser formatni sarlavhadagi «Время» + «Состояние посещения» bo'yicha o'zi aniqlaydi; eski «Punch Report» o'zgarmagan (birinchi kirish / oxirgi chiqish, tushlik ayriladi). ID oldidagi apostrof (`'44`) olib tashlanadi.

**Qoida (faqat Приход/Уход)** (`buildShiftsFromPunches`):
- Faqat «Приход» va «Уход» hisobga olinadi; «Нет» va tanaffus punchlari e'tiborsiz.
- Smena = **birinchi Приход → oxirgi Уход**. Kunda bir necha Приход/Уход bo'lsa ham bitta smena; orada tanaffus/tushlik **ayrilmaydi**. Smena sanasi — birinchi Приход sanasi (Уход ertasi kuni bo'lsa ham, masalan Приход 17:00, Уход 08:20).
- Oxirgi Уход'dan 8 soatdan keyin kelgan Приход — yangi smena. Smena boshidan `max(16 soat, jadval + 4 soat)` (sutkalik: 30, ikki xil smena: 26 soat) dan uzoq punch eski smenaga tegishli emas.
- Ochiq smenada Приход'dan ≥4 soat keyin kelgan Приход — chiqish (xato tugma). Bir xil holatdagi 60 soniya ichidagi punchlar — bitta.
- Уход bosilmagan smena hisoblanmaydi («Ketaman bosilmagan», kun «kelmagan»); Приход'siz Уход hisoblanmaydi (izoh). `min_shift_minutes` (standart 60) dan qisqa smena hisoblanmaydi.
- Tungi jadvalli xodimda «o'rta nuqta»dan oldingi (masalan 00:10) Приход oldingi kun smenasiga tegishli.
- **Tushlik (`lunch_minutes`) ishlangan vaqtdan ayrilmaydi**; overtime chegarasi tushliksiz jadvaldan, overtime/dam olish soat stavkasi esa tushlik ayrilgan jadvaldan.
- Kechikish = kunning birinchi Приход vaqti − work_start − grace. Overtime formulasi o'zgarmagan, haqiqiy daqiqalardan.
- Faqat «Нет» bo'lgan kun — kelmagan (dam olish kunida izoh yozilmaydi).

**Saqlash:** `attendance_records.sessions` (`[{in,out}]`, smena sanasi 00:00 dan daqiqalar) va `issues` (`[{type,at}]`). `sessions IS NULL` — eski Punch Report qatori. Snapshot / avans / «Qayta hisoblash» saqlangan juftliklardan ishlaydi (punchlar qayta kerak emas); xom format oyida kunlik qatorlar ham qayta yoziladi (`replace_report_calculations(..., p_attendance)`).

**UI:** yuklashda format, yozuvlar soni va ogohlantirishlar (yopilmagan juftliklar, faqat «Нет» kunlar, Приход'siz Уход, juftlanmagan tanaffus); xodim tafsilotida kunlik juftliklar (`08:02–13:10, 14:00–18:05`) va izoh belgilari.

**Qo'lda tuzatish:** «Oylik hisoblash» sahifasida xodim tafsilotida (xom format oyi, oy qulflanmagan bo'lsa) kun qatoridagi qalamcha bilan juftliklar kiritiladi/o'zgartiriladi/o'chiriladi, «Kun qo'shish» bilan yangi kun qo'shiladi. Tuzatishda kirish va chiqish **sana + soat** bilan kiritiladi (chiqish ertasi kuni bo'lishi mumkin); smena kirish sanasiga yoziladi. Saqlangach oy saqlangan smenalardan qayta hisoblanadi (`recalculateMonth(month, { dayOverrides })`); kunda «Qo'lda tuzatilgan» belgisi va izoh qoladi. Kirish va chiqish bo'sh — kun «kelmagan». Fayl qayta yuklansa, qo'lda tuzatishlar yo'qoladi (oy qayta yoziladi).

**Muammolarni ko'rish va tuzatish:** «Oylik hisoblash» sahifasidagi ogohlantirishlar (yopilmagan juftlik, faqat «Нет», Приход'siz Уход, tanaffus) bosiladi — ishchi/kun ro'yxati ochiladi, «Tuzatish» shu kun tuzatish oynasini darrov ochadi (mavjud vaqtlar oldindan to'ldiriladi). Faqat «Нет» kunda o'sha kundagi birinchi va oxirgi punch ko'rsatiladi; tungi jadvalli xodimda kechqurundan ertasi kuni 10:00 gacha bo'lgan punchlar bitta smena hisoblanadi.

**Sutkalik smena (24 soat):** ishchi formasida «Sutkalik smena» va «Oyiga sutkalar soni» (`employees.duty_24h`, `duty_days`). Bir sutka = bitta smena (Приход sanasiga, Уход ertasi kuni, juftlik ≤ 30 soat); dam olish/bayram, overtime va kelmagan kun jarimasi yo'q; fix: oylik ÷ kutilgan sutkalar × ishlagan sutkalar, kunbay: sutka × kunlik summa. Faqat xom formatda.

**Ikki xil smena (kunduzi/kechasi):** ishchi formasida tumbler (`employees.two_shifts`, oyiga smenalar soni — `duty_days`). Jadval hisobga olinmaydi, faqat Приход/Уход: Приход bugun 17:00, Уход ertasi 08:20 — bitta smena (Приход sanasiga, juftlik ≤ 26 soat). Smenalar `duty_days`dan oshsa ortiqchasi to'lanmaydi. Kechikish, overtime, dam olish kuni va kelmagan kun jarimasi yo'q. Fix: oylik ÷ kutilgan smenalar × ishlagan smenalar; kunbay: smena × summa.

**Guruh stavkalari:** Ishchilar → «Guruh stavkalari» (tungi/kunduzgi hamshira, farrosh; guruh qo'shish/o'chirish mumkin). Guruhga xodimlar tanlanadi, tur (oylik / smena uchun = kunbay) va summa kiritiladi; «Saqlash» tanlangan xodimlarning oyligini shunga o'zgartiradi. Guruhlar `settings.rate_groups` da saqlanadi; xodim bitta guruhda bo'ladi.

**Soatbay** UI dan olib tashlandi (forma, filtr); hisoblash dvigateli eski soatbay ishchilar uchun saqlangan.

⚠️ **Bu o'zgarish sxemani o'zgartiradi — `supabase/schema.sql` ni qayta ishga tushiring** (deploydan oldin): yangi ustunlar `sessions`, `issues`, `replace_report_calculations` yangi imzo (eski 3 argumentli o'chiriladi). Sxema yangilanmagan bo'lsa, xom format saqlanmaydi va «schema.sql ni qayta ishga tushiring» xatosi chiqadi (juftliklar jimgina yo'qolmaydi). Eski format bunga bog'liq emas.

## 7. Ma'lumotlar yaxlitligi

- **Tranzaksiyali saqlash:** hisobot `save_month_report(...)` bilan, qayta hisoblash `replace_report_calculations(...)` bilan saqlanadi. Ikkalasi plpgsql funksiya, `security invoker`.
- **Unique:** `monthly_reports(month)` — oyiga bitta hisobot; `salary_calculations(report_id, employee_id)`.
- **FK `restrict`:** tarixi bor xodim o'chirilmaydi, UI uni nofaol qiladi.
- **Sahifalash:** Supabase'dan 1000+ qatorli natijalar sahifalab (`selectAll`) o'qiladi.

---

## 8. IVMS Agent

- **`config.json`:** `supabase_url`, `supabase_anon_key`, `agent_email`, `agent_password`, `mode`, `watch_folder` yoki `isapi`. Namuna: `agent/config.example.json`.
- **`folder` rejimi:** fayl nomiga emas, fayl ichidagi sanalarga qarab kerakli oy fayli tanlanadi.
- **Ishga tushirish:** `install.bat` Windows vazifasini yaratadi (har kuni 10:00). Qo'lda: `python ivms_agent.py --now`.
- **Sayt tomoni:** Dashboard ochilganda Storage'dagi yangi fayllar qayta ishlanadi.
  - Keyinroq qo'lda yuklangan hisobot ustidan yozilmaydi.
  - Xatolar Sozlamalar → IVMS Agent bo'limida ko'rinadi.

---

## 9. Testlar va CI

```bash
npm install
npm test        # 163 ta unit test
npm run lint    # ESLint
npm run build
```

- GitHub Actions har push va PR'da lint, test, build va agent sintaksisini tekshiradi.
- `schema.sql` lokal Postgres 16'da Supabase stub'lari bilan sinalgan: rollar, RLS, tranzaksiya, qulf, FK. Bu stub'lar repoda yo'q.

---

## 10. O'zgarishlar tarixi (PR #6)

| Commit | Bosqich |
|---|---|
| `8f506f1` | Xavfsizlik: Supabase Auth, RLS rollari, agent service key'siz |
| `b5a08c6` | Hisob: bitta punch, overtime, tungi smena, IVMS ID, oy filtri, sahifalash |
| `db4b4e2` | Yaxlitlik: tranzaksiyali RPC, unique, FK restrict, snapshot, agent sync |
| `c2a9655` | Parser: qayta sinxronlash, kodirovkalar, xlsx, kasrli summa |
| `2757f50` | UI tuzatishlar, ESLint, GitHub Actions CI |

Keyingi PR (`feat/keldi-ketti`): yangi xom format va Приход/Уход juftlash (6.1-bo'lim), sxema o'zgardi.

---

## 11. Ochiq masalalar (keyingi ishlar)

1. **SheetJS yangilash.** npm'dagi `xlsx@0.18.5`da ma'lum zaifliklar bor, fayl o'qishda ishlatiladi:
   `npm install https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz`
2. **react-router** — `npm audit` moderate zaiflik ko'rsatadi, qulay vaqtda yangilash kerak.
3. **Biznes qarorini tasdiqlash kerak:**
   - bitta punchli kun to'liq kun hisoblanadimi (hozir: ha, "tekshiring" belgisi bilan);
   - kunbay xodimga bayram kuni to'lanadimi (hozir: yo'q, chunki bayram kutilgan ish kuniga kirmaydi).
4. **Rollar:** hamma `staff` bir xil huquqli. Admin va buxgalter farqlanmaydi.
5. **Audit log yo'q:** kim, qachon, nimani o'zgartirgani yozilmaydi.
6. **Tungi smena mantig'i** o'rta nuqta qoidasiga asoslangan. Haqiqiy tungi smena ma'lumotida tekshirib ko'rish kerak.
7. **Agent** o'z holatini bazaga yozmaydi. Sozlamalardagi holat sayt tomonidagi sinxronizatsiya natijasi.
8. **Vaqt mintaqasi:** ISAPI rejimida `+05:00` qattiq yozilgan.
9. **Agent `isapi` rejimi** endi «Отчет об исходных записях» formatida HTML yasaydi (`attendanceStatus` → Приход/Уход/...; oy chegarasiga yarim sutka qo'shiladi). Haqiqiy qurilmada hali sinalmagan: avval `python ivms_agent.py --test-isapi`. `folder` rejimi har ikki formatni o'tkazadi.
10. **Namuna (2026-09) eslatmasi:** Приход/Уход tugmalari 26.09 dan ishlatila boshlagan, undan oldingi kunlar faqat «Нет» — yangi qoida bo'yicha «kelmagan». Bu oy uchun to'liq hisob mantiqsiz chiqadi; yangi format keyingi oydan to'g'ri ishlaydi.
11. **Qurilma tugma nomlari:** «Tanaffusga» = «Приход при перерыве», «Qaytdim» = «Уход при перерыве» — teskari ko'rinadi. Tanaffus qat'iy «Уход при перерыве → Приход при перерыве» tartibida qidiriladi; agar xodimlar nomga qarab bossa, tanaffus ayrilmaydi (izohda ko'rinadi) — qurilmada nomlarni to'g'rilash kerak.
12. **Oy chegarasi:** oxirgi kuni boshlangan tungi smenaning Уход'i keyingi oy faylida bo'ladi — o'tgan oyda «Ketaman bosilmagan» chiqadi.

---

## 12. Muammo chiqsa

| Belgi | Yechim |
|---|---|
| Login sahifasida "Nickname" chiqyapti | Netlify'da Supabase o'zgaruvchilari yo'q: qo'shing va qayta deploy qiling |
| "Email yoki parol xato" | Parol yoki "Auto Confirm"ni tekshiring |
| "Bu hisobga ruxsat berilmagan" | `staff` roli berilmagan (4-bo'lim), keyin qayta login qiling |
| "Bazada yangi funksiya topilmadi" | `supabase/schema.sql`ni qayta ishga tushiring |
| Agent: `Yuklash xato (401/403)` | Agent foydalanuvchisiga `agent` roli berilmagan |


## Windows ilova (to'liq offlayn) — `desktop/`
- Electron qobig'i: ma'lumot `%APPDATA%/Dimed Salary/data/db.json` (mockDb saqlash adapteri orqali, `src/lib/desktop.js`), Supabase ishlatilmaydi (`IS_DESKTOP` da `isSupabaseConfigured=false`).
- Kirish: faqat parol (scrypt hash, `desktop/authStore.cjs`); 5 xato → 30 s blok. Parolni tiklash yo'q.
- Turniket: `desktop/isapi.cjs` (Digest, AcsEvent, sahifalash) → `Oylik hisoblash → Turniketdan olish` → `processIvmsFile(source:'isapi')` (Приход/Уход yo'q oy rad etiladi, agent kabi). Sozlamalar sahifasida IP/login/parol/zona/sahifa hajmi + «Ulanishni tekshirish».
- Zaxira: kunlik avtomatik (14 kun) + qo'lda saqlash/tiklash. Sinxron yo'q (foydalanuvchi talabi).
- Build: `npm run dist:win` (CI: `.github/workflows/desktop.yml`, windows-latest). Xvfb ostida Electron smoke-test o'tgan; real Windows/terminalda tekshirilmagan.
- Ma'lum cheklovlar: Inter shrifti Google'dan yuklanadi (offlaynda tizim shrifti); `.exe` imzolanmagan (SmartScreen ogohlantirishi); qo'lda tuzatishlar oyni terminaldan qayta olsa yo'qoladi (tasdiq so'raladi).


## B12 — 1.1.1 tuzatishlari (10.12.2026)
- **MCP:** `list_employees` endi `{ jami, employees: [...] }` qaytaradi (MCP `structuredContent` obyekt bo'lishi shart). Boshqa toollar allaqachon obyekt qaytaradi; `outputSchema` yo'q edi. `server.cjs` himoya: massiv yoki oddiy qiymat kelsa `{ result }` ga o'raladi. Test: `desktop/mcp/mcp.test.js`.
- **Joriy oy:** `calcEmployeeSalary(..., today)` (standart — `localToday()`). Bugundan keyingi ish kunlari va bugun (kirish yo'q bo'lsa) «kelmagan» emas, ushlanmaydi; `expected_work_days` — bugungacha; izoh «Oy hali tugamagan: N ish kuni oldinda (dd.mm–dd.mm)». Kunlik stavka to'liq oy bo'yicha qoladi. O'tgan oylar o'zgarmagan. Test: `src/lib/currentMonth.test.js`.
- **Avto-reliz:** `desktop.yml` — `main` ga push bo'lganda `package.json` versiyasi uchun `v<versiya>` relizi yo'q bo'lsa, exe yig'ilib Release avtomatik yaratiladi (`GITHUB_TOKEN`). Versiya: 1.1.1.

## B13 — 1.1.2: yangilanish tekshiruvi 403 (10.12.2026)
- Muammo: 1.1.0 da «GitHub javobi: 403». Sabab — GitHub API autentifikatsiyasiz 60 so'rov/soat (IP bo'yicha); umumiy IP'da limit tugaydi.
- Yechim (`desktop/updater.cjs`): avval `https://github.com/<repo>/releases/latest/download/latest.yml` (API emas, limit yo'q) — versiya, exe nomi, hajm, sha512 shu fayldan; exe `releases/download/v<versiya>/<nom>` dan. Bu yo'l ishlamasa — API (zaxira); limit xatosi tushunarli matn bilan.
- Haqiqiy GitHub'da tekshirildi: 1.1.0 → 1.1.1 topildi, 82 MB yuklandi, sha512 mos.
- 1.1.0 dagi eski tekshiruv API'ga bog'liq — 1.1.2 ni bir marta qo'lda o'rnatish kerak bo'lishi mumkin.

## Smena hisobi — 11.12.2026 (v1.2.0, branch `fix/smena-hisobi`)
- Smena turi punch vaqtidan aniqlanadi (`classifyShift`): kunlik ish ≥ `sutka_min_minutes` (standart 20 soat) — sutka; aks holda smena o'rtasi 06:00–18:00 — kunduzgi, boshqasi — tungi. Kunlik qatorda `shift_type`.
- Sutka = 2 smena. Ikki xil smenada hisob birligi — smena (17 kun, 10 sutka = 27); sutkalik xodimda — sutka (12 soatlik smena = 0.5 sutka).
- Ortiqcha smena (normadan oshgani) `extra_shift_rate` bilan to'lanadi (xodimda, bo'lmasa Sozlamalarda; 1 smena uchun). 0 yoki bo'sh — to'lanmaydi (izohda «to'lanmadi»).
- Kunbay smenali xodimga smena turi narxlari: `shift_rate_day`, `shift_rate_night`, `shift_rate_sutka` (bo'sh — kunlik summa; sutka bo'sh — kunduzgi + tungi).
- Уход bosilmagan smena: keyingi Приход'dan keyin Уход kelsa (cap ichida) — bu yangi smena, eskisi hisoblanmaydi. Xato tugma (keyin Уход yo'q) qoidasi saqlangan.
- Supabase: `schema.sql`ni qayta ishga tushiring (yangi ustunlar va RPC).

## Audit 11.12.2026, 5–11-xatolar (v1.2.1, branch `fix/audit-5-11`)
- 5: Punch Report'da bitta punch (kirish yoki chiqish yo'q) kun hisoblanmaydi, izohda «hisoblanmadi».
- 6: Fayl/terminaldan olishda shu oyda yozuvi bor nofaol xodim ham hisoblanadi (ishlagan kuni bo'lmasa chiqariladi) — «Qayta hisoblash» bilan bir xil.
- 7: «Avtomatik qo'shish» bonus/ushlanma va smena grafigini ham oladi.
- 8: Desktop/demo: yozish xatosi ko'rsatiladi; db.json buzilgan yoki o'qilmasa ustidan yozilmaydi.
- 9: Terminal/agent: faqat «Нет» bo'lsa, yoki avval saqlangan Приход/Уход kunlari yangi ma'lumotda yo'q bo'lsa — oy ustidan yozilmaydi.
- 10: Punch Report yuklansa oyning eski xom punchlari tozalanadi.
- 11: Payslip: bonus, ushlanma, ortiqcha smena satrlari; erta ketish jarimasi nomda ko'rsatiladi.

## Kunbay smena stavkalari va MCP update_employee — 12.12.2026 (v1.3.0, branch `feat/daily-shift-rates-mcp-employee`)
Klinikadagi 1.1.2 ustiga qo'lda qo'yilgan 11.12.2026 patchi repo tuzilmasiga ko'chirildi.
- Kunbay (smenali bo'lsin-bo'lmasin): har ishlangan kun, dam olish kuni ham, smena turi stavkasida (`shiftRatesOf`); overtime va dam olish kuni puli 0. Norma/ortiqcha smena qoidasi kunbayga qo'llanmaydi. Izoh: «Smenalar: kunduzgi 8 × 120,000 … = …».
- Stavkalar: kunduzgi — `daily_rate` (`shift_rate_day` bo'lsa — o'sha), tungi — `shift_rate_night` (bo'sh — kunduzgi), sutka — `shift_rate_sutka` (bo'sh — kunduzgi + tungi). `duty_24h` kunbayda ham `daily_rate` endi sutka emas, kunduzgi smena narxi.
- Eski patch maydonlari `night_rate` / `duty_rate` — faqat o'qiladi (`shiftRateOf`: yangi maydon bo'sh bo'lsa), migratsiya yo'q, o'chirilmaydi. Yangi maydonda aniq `0` — «tozalangan» (`clearedShiftRate`), eski qiymat qaytib chiqmaydi.
- Fix smenali: ortiqcha smena narxi (xodimda va Sozlamalarda) 0/bo'sh bo'lsa — oylik / kutilgan smenalar narxida to'lanadi.
- Oylik tarixi: smena stavkalari o'zgarishi tarix yaratmaydi — o'tgan oylar «Qayta hisoblash»ida ham yangi stavka. Xodim kunbaydan fixga o'tsa, o'tgan kunbay oylar oxirgi stavkalar bilan qoladi.
- MCP: `update_employee` (`mcp.updateEmployee`), `list_employees` da kunduzgi/tungi/sutka/kutilgan_smena. `recalculate_month` endi «Qayta hisoblash» tugmasi kabi hozirgi shartlar bilan (oldin hisob paytidagi nusxa bilan edi — o'zgarish ko'rinmasdi).
- Tuzatildi (1.2.0 dagi xato): ketishda adashib Приход, 1 soat ichida Уход bosilsa kun yo'qolardi (yangi smena deb olinardi).
- Testlar lokal Node 25+ da yiqilsa — Node'ning o'z localStorage'i sabab: `NODE_OPTIONS=--no-experimental-webstorage` (CI Node 20 da kerak emas).
