# Dimed Salary — HR oylik hisoblash tizimi

Dimed klinikasi uchun to'liq HR oylik hisoblash tizimi. Hikvision **IVMS-4200**
davomat hisobotini yuklab, har bir ishchi uchun oylikni avtomatik hisoblaydi —
kech qolish, overtime, dam olish kuni, avans va **belgilangan vs hisoblangan
oylik farqini batafsil sabablari bilan** ko'rsatadi.

![Dashboard](docs/screenshots/dashboard.png)

---

## ✨ Imkoniyatlar

- 🔐 **Xavfsiz kirish** — Supabase Auth (email + parol) va rollar (RLS); DEMO rejimda oddiy login
- 📊 **Dashboard** — oylik statistika, ogohlantirishlar, agent statusi, mini reyting
- 👥 **Ishchilar CRUD** — fix oylik yoki soatbay, individual ish vaqti va tushlik
- 📥 **IVMS parser** — Hikvision "Punch Report" (HTML-xls) ni o'qiydi, bitta
  qatordagi bir nechta yozuvni ham to'g'ri ajratadi (11-ustunlik chunking)
- 🧮 **Oylik hisoblash** — kech qolish (grace + jarima), overtime, dam olish
  koeffitsienti, avans; **farq sabablari** batafsil yoziladi
- 💸 **Avanslar** — individual avans, oylikdan avtomatik ushlab qolinadi
- 📅 **Oylik tarixi** — oyma-oy solishtirish (trend grafik), Excel export
- 🏆 **Reyting** — eng ko'p/kam ishlagan, kech qolgan, ideal ishchilar, oylik
- ⚙️ **Sozlamalar** — jarima, koeffitsientlar, dam olish kunlari, agent
- 🤖 **IVMS Agent** — klinika kompyuteriga o'rnatiladigan Python skript, oyning
  belgilangan kunida reportni avtomatik Supabase Storage ga yuklaydi
- 🌗 **Dark / light mode**, 📱 **mobil-friendly**, 🇺🇿 **o'zbekcha interfeys**

---

## 🖼 Skrinshotlar

| Oylik hisoblash | Farq sabablari |
|---|---|
| ![Calculate](docs/screenshots/calculate.png) | ![Detail](docs/screenshots/salary-detail.png) |

| Ishchilar | Reyting |
|---|---|
| ![Employees](docs/screenshots/employees.png) | ![Ratings](docs/screenshots/ratings.png) |

| Sozlamalar | Mobil ko'rinish |
|---|---|
| ![Settings](docs/screenshots/settings.png) | ![Mobile](docs/screenshots/mobile.png) |

---

## 🛠 Texnologiyalar

| Qatlam | Texnologiya |
|---|---|
| Frontend | React 18 + Vite |
| Styling | Tailwind CSS (dark/light) |
| DB / Backend | Supabase (free tier) |
| Grafik | Recharts |
| Excel | SheetJS (xlsx) |
| Auth | Supabase Auth + RLS rollari (`staff`, `agent`); DEMO: nickname + parol |
| Deploy | Netlify |
| Agent | Python 3 |

---

## 🚀 Tez boshlash (DEMO rejim)

Supabase sozlanmagan bo'lsa, ilova avtomatik **DEMO rejimda** ishlaydi —
ma'lumotlar brauzerda (localStorage) saqlanadi va 14 ta namunaviy ishchi bilan
to'liq sinab ko'rsa bo'ladi.

```bash
git clone https://github.com/santyx-afk/avtoxisobchidimed.git
cd avtoxisobchidimed
npm install
npm run dev
```

Brauzerda `http://localhost:5173` — DEMO kirish: **admin / admin**

`sample/ivms_2026-08.xls` faylini "Oylik hisoblash" sahifasiga tashlab,
parser va hisoblashni sinab ko'ring.

---

## 🗄 Supabase sozlash (ishlab chiqarish)

1. [supabase.com](https://supabase.com) da bepul loyiha yarating.
2. **SQL Editor** da `supabase/schema.sql` faylini ishga tushiring (jadvallar,
   RLS, storage bucket avtomatik yaratiladi). Fayl qayta ishga tushirilsa ham xavfsiz.
3. **Authentication → Users → Add user** — har bir xodim uchun email + parol
   ("Auto Confirm User" belgilangan).
4. **SQL Editor** da ularga `staff` rolini bering:

```sql
update auth.users
   set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"role":"staff"}'::jsonb
 where email in ('admin@dimed.uz', 'buxgalter@dimed.uz', 'direktor@dimed.uz');
```

5. **Authentication → Sign In / Providers** da "Allow new users to sign up" ni
   o'chiring (qo'shimcha himoya).
6. **Settings → API** dan `Project URL` va `anon public` kalitni oling.
7. `.env` faylini yarating (`.env.example` dan nusxa oling):

```env
VITE_SUPABASE_URL=https://xxxx.supabase.co
VITE_SUPABASE_ANON_KEY=eyJhbGci...
VITE_IVMS_BUCKET=ivms-reports
```

---

## 🔒 Xavfsizlik

- Supabase ulangan bo'lsa, kirish **faqat Supabase Auth** (email + parol) orqali.
  Parollar frontend bundle'ga tushmaydi, sessiya brauzerda saqlanadi.
- Ma'lumotlarni **RLS** himoya qiladi: jadvallar va IVMS fayllarini faqat
  `staff` rolidagi foydalanuvchi ko'radi. Rol `app_metadata` da turadi — uni
  faqat administrator SQL orqali beradi, foydalanuvchi o'zi o'zgartira olmaydi.
  Shuning uchun `anon` kalit (u baribir ochiq) bilan ham, ro'yxatdan o'tib olgan
  begona hisob bilan ham ma'lumotni ko'rib bo'lmaydi.
- IVMS agent `agent` rolidagi alohida foydalanuvchi bilan ishlaydi — faqat
  fayl yuklay oladi ([`agent/README.md`](agent/README.md)).
- DEMO rejimda (Supabase sozlanmagan) oddiy nickname + parol login ishlaydi —
  ma'lumotlar faqat shu brauzerda saqlanadi.

### Eski versiyadan yangilash

Oldingi versiyada nickname + parol login (`VITE_USERS`) va hammaga ochiq
`allow_all` siyosati bor edi. Yangilash tartibi:

1. Yuqoridagi 3–5-qadamlar: xodimlarga Supabase Auth hisobi va `staff` roli.
2. `supabase/schema.sql` ni qayta ishga tushiring — `allow_all` o'chadi, yangi
   siyosatlar qo'yiladi.
3. Netlify dan `VITE_USERS` va `VITE_SUPABASE_AUTH` o'zgaruvchilarini o'chirib,
   qayta deploy qiling.
4. Agent `config.json` ini yangilang (`agent` foydalanuvchisi, service kalitsiz).

> ⚠️ 1-qadamni deploydan **oldin** bajaring, aks holda hech kim tizimga kira olmaydi.

---

## 🌐 Netlify ga deploy

1. Netlify da repozitoriyni ulang.
2. Build sozlamalari `netlify.toml` da tayyor:
   - Build command: `npm run build`
   - Publish directory: `dist`
3. **Site settings → Environment variables** da yuqoridagi `VITE_*`
   o'zgaruvchilarni qo'shing.
4. Deploy — bepul Netlify domeni beriladi.

---

## 📄 IVMS fayl formati

Hikvision IVMS-4200 → **Punch Report** → HTML-xls sifatida eksport qilinadi.
Struktura:

```
Row 0: "Dimed"
Row 1: "Отчет о записях первого/последнего доступа"
Row 2: "2026-08-01 00:00:00 - 2026-08-31 23:59:59"
Row 3: №, Идентификатор человека, Имя, Департамент, Должность, Пол, Дата,
       День недели, Расписание, Первый вход, Последний выход
Row 4+: ma'lumotlar
```

Parser (`src/lib/ivmsParser.js`) barcha katakchalarni tekislaydi va **11 ustunlik
chunklarga** bo'ladi — bu bitta `<tr>` ichida bir nechta yozuv kelgan holatni ham
to'g'ri hal qiladi. Ishchilar avval **IVMS ID** (`Идентификатор человека`), bo'lmasa
**ism** bo'yicha moslanadi. Bir xil ismlilar avtomatik moslanmaydi — ularga
"Ishchilar" sahifasida IVMS ID kiriting (fayl yuklanganda bir ma'noli moslanganlarga
ID o'zi yoziladi). Oy — fayldagi eng ko'p uchragan oy; boshqa oy yozuvlari hisoblanmaydi.

Fayl IVMS'ning HTML-xls ko'rinishida (UTF-8, UTF-16 yoki Windows-1251) yoki Excel'da
ochib qayta saqlangan haqiqiy `.xls`/`.xlsx` bo'lishi mumkin. Orada begona yoki buzilgan
qator bo'lsa, keyingi yozuvlar yo'qolmaydi (parser qayta sinxronlanadi) va ogohlantirish chiqadi.

---

## 🧮 Hisoblash mantig'i

`src/lib/salaryCalc.js` har bir ishchi uchun:

1. **Ish soatlari** = chiqish − kirish − tushlik
2. **Kech qolish** = kirish − ish boshlanishi − grace; jarima = daqiqa × narx
3. **Overtime** = ish tugashidan keyingi soatlar × koeffitsient (default 1.5×) — faqat
   jadvaldagi soatlar to'liq ishlangandan keyin (kech kelib kech ketish overtime emas)
4. **Dam olish kuni** ishlagan soatlar × koeffitsient (default 2×)
5. **Avans** oylikdan ushlab qolinadi
6. **Bitta punch** (kirish yoki chiqish yo'q) — to'liq kun hisoblanadi va izohda
   "tekshiring" deb chiqadi; punch chiqishga o'xshasa kechikish yozilmaydi
7. **Tungi smena** (masalan 22:00–06:00) — IVMS kalendar kuni bo'yicha bergan punchlar
   smena boshlangan sanaga juftlanadi (06:00 — kechagi smena, 22:00 — bugungi)

**Fix oylik:** `kunlik = oylik / ish_kunlari`; kelgan kunlarga ko'paytiriladi.
**Soatbay:** ishlagan soatlar × stavka.

**O'tgan oylar o'zgarmaydi:** hisobot saqlanganda sozlamalar va har bir ishchi
shartlarining nusxasi (snapshot) ham saqlanadi. Keyinroq oylik yoki sozlama
o'zgarsa (yoki o'sha oyga avans qo'shilsa), oy o'z shartlari bilan qayta
hisoblanadi. Oyni yangi shartlar bilan hisoblash — «Qayta hisoblash» tugmasi.
Hisobot bitta tranzaksiyada saqlanadi, oyiga bitta; qulflangan oyga (hisobot,
avans) o'zgartirish kiritilmaydi; tarixi bor ishchi o'chirilmaydi — nofaol qilinadi.

Natijada har bir ishchi uchun **farq sababi** yoziladi, masalan:

```
Belgilangan: 6,000,000 | Hisoblangan: 4,881,221 | Farq: −1,118,779
  • 1 kun kelmagan (11.08) — -230,769 so'm
  • 3.62 soat overtime — +156,490 so'm
  • Jami 89 daqiqa kech qolish (7 kun) — jarima -44,500 so'm
  • Avans olgan 15.08 — -1,000,000 so'm
```

---

## 🧠 AI (MCP) ulanishi — Windows ilova

Claude Desktop kabi AI ilova Dimed Salary ma'lumotlarini MCP orqali o'qiydi va tasdiq bilan o'zgartiradi
(`desktop/mcp/server.cjs`). Sozlash va Claude Desktop config namunasi: [desktop/README.md](desktop/README.md#ai-mcp-ulanishi).

## 🤖 IVMS Agent (avtomatik yuklash)

Klinika kompyuteriga o'rnatiladigan Python skript. Har oyning belgilangan
kunida oldingi oy reportini Supabase Storage ga yuklaydi; sayt ochilganda
faylni avtomatik ko'rib hisoblaydi.

To'liq qo'llanma: [`agent/README.md`](agent/README.md)

```bash
cd agent
# config.example.json -> config.json ni to'ldiring
# Windows: install.bat ni ikki marta bosing
python ivms_agent.py --now    # darhol sinash
```

---

## 📁 Loyiha tuzilishi

```
├── src/
│   ├── lib/
│   │   ├── ivmsParser.js      # IVMS HTML-xls parser (+ testlar)
│   │   ├── salaryCalc.js      # oylik hisoblash dvigateli (+ testlar)
│   │   ├── runCalculation.js  # parse -> moslashtirish -> saqlash
│   │   ├── db.js              # ma'lumot qatlami (Supabase | DEMO)
│   │   ├── excel.js           # Excel export
│   │   ├── readReportFile.js  # IVMS fayl o'qish (HTML-xls, UTF-16/1251, xlsx)
│   │   ├── authRole.js        # Supabase Auth rol tekshiruvi (staff)
│   │   └── agentStorage.js    # agent fayllarini avtomatik sync
│   ├── components/            # UI (DataTable, Modal, SalaryDetail, ...)
│   └── pages/                 # Dashboard, Employees, Calculate, ...
├── supabase/schema.sql        # DB sxemasi + RLS + storage
├── agent/                     # Python IVMS agent + installer
├── sample/ivms_2026-08.xls    # namunaviy IVMS fayl
└── netlify.toml               # Netlify config
```

---

## 🧪 Testlar va CI

Unit testlar (Vitest): hisoblash (kechikish, overtime, tungi smena, bayram, snapshot),
IVMS parser va fayl o'qish (UTF-8/16, 1251, xlsx), ishchilarni moslash, saqlash/qayta
hisoblash, rollar va Supabase sahifalash.

```bash
npm test       # testlar
npm run lint   # ESLint
```

GitHub Actions (`.github/workflows/ci.yml`) har push va PR da lint, test, build va
agent sintaksisini tekshiradi.

---

## 📦 Skriptlar

| Buyruq | Vazifa |
|---|---|
| `npm run dev` | Dev server |
| `npm run build` | Production build |
| `npm run preview` | Build ni ko'rish |
| `npm test` | Testlar |
| `npm run lint` | ESLint |
