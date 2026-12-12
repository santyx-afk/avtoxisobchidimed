# Dimed Salary — Windows ilova (to'liq offlayn)

Internet ham, Supabase ham kerak emas. Ma'lumotlar shu kompyuterda saqlanadi, turniketdan (Hikvision, ISAPI)
ma'lumot dastur ichidagi tugma bilan olinadi. Python agent kerak emas.

## O'rnatish (klinika kompyuteri)
1. GitHub → Actions → **Windows ilova** → oxirgi muvaffaqiyatli ishga tushirish → **Dimed-Salary-Windows** (artifact) → `.exe` ni yuklab oling
   (yoki GitHub → **Releases** → oxirgi reliz → `Dimed-Salary-Setup-*.exe`).
2. `Dimed-Salary-Setup-*.exe` ni ishga tushiring → o'rnatish.
3. Birinchi ochilganda **parol o'rnating** (keyin faqat shu parol bilan kirasiz; tiklab bo'lmaydi).
4. **Sozlamalar → Turniket**: IP, login, parol → «Ulanishni tekshirish».
5. **Ishchilar** sahifasida ishchilarni kiriting (yoki birinchi olishdan keyin «Avtomatik qo'shish»).
6. **Oylik hisoblash → Turniketdan olish** → oyni tanlab «Olish».

## Ma'lumot qayerda
`%APPDATA%\dimed-salary\data\` — `db.json` (baza), `punches-YYYY-MM.json` (oyning xom punchlari), `auth.json` (parol hashi),
`isapi.json` (terminal sozlamalari; parol Windows shifrlashi bilan), `auto.json` (avtomatik olish, Telegram — token shifrlangan),
`lan.json` / `lan-users.json` (lokal tarmoq, parol xeshlari), `mcp.json` (AI ulanishi tokeni), `onec.json` (1C ulanishi — parol va push tokeni shifrlangan),
`onec-inbox.json` (1C dan kelgan, xodimi qo'lda tanlanishi kerak avanslar).
Har kuni `backups\` ga avtomatik nusxa olinadi (oxirgi 14 kun); ixtiyoriy — ikkinchi disk/fleshkaga ham.
Sozlamalar → «Zaxira nusxani saqlash / tiklash».

## Avtomatik olish va Telegram
Sozlamalar → «Avtomatik olish va Telegram»: har kuni (standart 23:00) joriy oy terminaldan olinadi, Dashboard'da
«Bugun Уход bosmaganlar» chiqadi, Telegram'da rahbarga ro'yxat (ixtiyoriy — xodimning o'ziga) yuboriladi.
Bot: @BotFather → /newbot → token; rahbar botga /start yozadi → «Chat ID topish». Dastur ochiq (yoki yig'ilgan) turishi kerak.

## 1C (MedHisob)
- **1C o'zi yuboradi (push, tavsiya):** Sozlamalar → «1C (MedHisob) — avanslar» → usul «1C o'zi yuboradi». Ilova `8789`-portda
  (faqat lokal tarmoq, Bearer token) `POST /onec/advance` ni qabul qiladi. 1C da «Kassadan xarajat» (Xodimga maosh) o'tkazilganda
  `1c/DimedSync.bsl` uni `HTTPConnector` bilan yuboradi: yangi — avans qo'shiladi, qayta o'tkazilgan — yangilanadi, bekor qilingan — o'chadi.
  Xodim topilmasa yoki oy yopilgan bo'lsa — Avanslar → «1C dan olish» oynasida qo'lda tanlanadi.
- **Avanslarni olish:** Sozlamalar → «1C (MedHisob) — avanslar» (HTTP-servis yoki OData manzili, login/parol, moslash: IVMS ID yoki F.I.Sh.).
  Avanslar → «1C dan olish»: ro'yxat, xodimni moslash (qo'lda tanlangani eslab qolinadi), «Qo'shish» → oy qayta hisoblanadi.
  Bir 1C hujjati ikki marta olinmaydi (`onec_doc_id`). Ixtiyoriy — har kuni avtomatik (faqat aniq moslanganlari).
- **Eksport:** Oylik tarixi → «1C (JSON)» / «1C (Excel)» — net oylik, avans, ushlanmalar (yopilgan oy uchun).
- 1C tomonida nima qilish kerak — [1C-TODO.md](../1C-TODO.md).

## Grafik, sababli kunlar, bonus, erta ketish
- **Smena grafigi** (menyu): tungi hamshira/farroshlar (`two_shifts`, `duty_24h`) uchun oy bo'yicha navbatchilik kunlari.
  Grafik kiritilsa kutilgan smena soni `duty_days` emas, grafikdan olinadi; grafikda bor, lekin kelmagan kun qizil.
- **Sababli kun** (Ta'til / Kasallik / Ruxsat): Oylik hisoblash → xodim → kun → tez tugmalar. «Kelmagan» hisoblanmaydi;
  pullik/pulsizligi Sozlamalarda. Qayta olishda saqlanadi (`day_overrides`).
- **Bonus / ushlanma**: xodim oynasi → «Bonus va ushlanmalar» (summa + sabab) → net oylikka qo'shiladi/ayriladi.
- **Erta ketish**: jadval tugashidan oldin ketgan daqiqalar (kunlik jadval, hisobot, reyting). Jarimasi Sozlamalarda (standart 0).

## Yangilanish
Sozlamalar → «Yangilanish»: dastur GitHub Releases'dan yangi versiyani o'zi tekshiradi (ishga tushganda va har 6 soatda),
sarlavhada «Yangi versiya» belgisi chiqadi. «Yuklab olish» (hajm va sha512 tekshiriladi) → «Yangilash»: avval
`backups\yangilanish-<versiya>-<vaqt>\` ga baza nusxasi (sozlangan bo'lsa — fleshkaga ham), keyin jim o'rnatish va qayta ochilish.

**Yangi versiya chiqarish (dasturchi):** `package.json` (va `package-lock.json`) dagi `version` ni oshiring (masalan `1.1.2`)
va `main` ga merge qiling. GitHub Actions («Windows ilova») `v<versiya>` relizi yo'qligini ko'rib, exe'ni yig'adi va
Release'ni o'zi yaratadi (exe + `latest.yml` + `.blockmap`). O'rnatilgan dasturlar uni 6 soat ichida (yoki qayta ochilganda) topadi.
Teg qo'lda push qilinsa ham ishlaydi (`v*`).

## Terminal
Xato tugma bosilishini kamaytirish uchun terminal sozlamasi — [docs/terminal.md](../docs/terminal.md).

## Lokal tarmoq (brauzer orqali)
Sozlamalar → «Lokal tarmoq…» → Yoqish (port 8787). Tarmoqdagi kompyuter/telefonda `http://<shu kompyuter IP>:8787`.
Kirish faqat parol bilan: **boshqaruvchi** (to'liq ilova) yoki **xodim** (faqat o'z davomati va tuzatish so'rovi).
Parollar faqat shu dasturda beriladi/o'zgartiriladi (brauzerdan emas). Faqat lokal IP'lar; 5 xato parol — 5 daqiqa blok.
**Hammaga parol berish:** shu kartada bitta tugma — paroli yo'q faol xodimlarga noyob parol yaratiladi va
«ism — parol — manzil» kartochkalari chop etiladi (qirqib tarqatiladi). Parollar xeshlangan, varaqa faqat bir marta ko'rsatiladi.
Windows Firewall so'rasa — «Private networks» ga ruxsat bering.

## AI (MCP) ulanishi
Claude Desktop (yoki boshqa MCP ilova) xodimlar, oy hisobi, muammoli kunlar va avanslarni o'qiydi; kunni tuzatish,
avans qo'shish, xodim shartlarini o'zgartirish, oyni qayta hisoblash — tasdiq bilan (`confirm: true`) va faqat dastur orqali (audit logda «AI (MCP)»).
1. Sozlamalar → «AI (MCP) ulanishi» → Yoqish → Saqlash (faqat 127.0.0.1, token `mcp.json` da).
2. Shu kartadagi config'ni nusxalab, Claude Desktop → Settings → Developer → Edit Config ga qo'ying. Namuna:
```json
{
  "mcpServers": {
    "dimed-salary": {
      "command": "C:\\Users\\<foydalanuvchi>\\AppData\\Local\\Programs\\Dimed Salary\\Dimed Salary.exe",
      "args": ["C:\\Users\\<foydalanuvchi>\\AppData\\Local\\Programs\\Dimed Salary\\resources\\app.asar.unpacked\\desktop\\mcp\\server.cjs"],
      "env": {
        "ELECTRON_RUN_AS_NODE": "1",
        "DIMED_DATA_DIR": "C:\\Users\\<foydalanuvchi>\\AppData\\Roaming\\dimed-salary\\data"
      }
    }
  }
}
```
Node o'rnatilgan bo'lsa `"command": "node"` ham bo'ladi. Claude Desktop'ni qayta oching.
Tool'lar: `list_employees`, `get_month_report`, `get_employee_salary`, `list_day_issues`, `list_advances` (o'qish);
`fix_day`, `add_advance`, `update_employee`, `recalculate_month` (yozish — avval o'zgarish ko'rsatiladi, rozilikdan keyin `confirm: true`).
Dastur yopiq bo'lsa — faqat o'qish (`db.json`), yozish rad etiladi. `db.json` ga hech qachon to'g'ridan-to'g'ri yozilmaydi;
dasturning o'z yozuvlari fayl qulfi (`db.json.lock`) bilan.

## Ishlab chiqish
```
npm install
npm run desktop     # build + Electron ochiladi
npm run dist:win    # Windows o'rnatuvchi (release/*.exe) — Windows da yoki CI da
```
Kod tuzilishi: `desktop/main.cjs` (oyna, IPC), `preload.cjs` (ko'prik), `isapi.cjs` (terminal), `fileStore.cjs` (disk, qulf),
`authStore.cjs` (parol), `notify.cjs` (Telegram), `lanServer.cjs` / `lanUsers.cjs` (lokal tarmoq), `mcpEndpoint.cjs` + `mcp/` (AI), `onec.cjs` (1C), `onecPush.cjs` (1C dan qabul qilish). Sayt kodi `window.dimed` orqali ulanadi (`src/lib/desktop.js`).
