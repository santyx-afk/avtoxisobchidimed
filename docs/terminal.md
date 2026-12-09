# Terminal sozlamasi: "Attendance status — Auto"

Bu yo'riqnoma Hikvision yuz/barmoq terminali uchun (DS-K1T… seriyasi). Maqsad: xodim chiqishda
noto'g'ri tugma bosishini kamaytirish.

## Muammo

Hozir xodim har safar o'zi tanlaydi: **Приход** (keldi), **Уход** (ketdi) yoki hech narsa (**Нет**).
Audit natijasi (Noyabr):

| Xato | Soni |
|---|---|
| Уход bosilmagan (`unclosed_in`) | 124 |
| Приход bosilmagan (`orphan_out`) | 62 |
| Faqat «Нет» | 24 |

Dastur qoidasi o'zgarmaydi: bunday kunlar hisoblanmaydi va qo'lda tuzatiladi.
Eng arzon yechim — xatoni terminalning o'zida oldini olish.

## Yechim: holat vaqtga qarab avtomatik qo'yiladi

Terminalda **Attendance Mode** (Режим учета рабочего времени) sozlamasi bor:

| Rejim | Nima qiladi |
|---|---|
| Disable | Holat yo'q (hammasi «Нет») — **ishlatmang** |
| Manual | Xodim o'zi tanlaydi (hozirgi holat) |
| Auto | Holat jadval bo'yicha o'zi qo'yiladi, xodim tanlamaydi |
| **Manual and Auto** | Holat jadval bo'yicha o'zi qo'yiladi, lekin xodim kerak bo'lsa o'zgartira oladi — **tavsiya** |

Holatlar terminal bo'yicha **umumiy** (xodimga alohida emas). Shuning uchun:

- kunduzgi xodimlar uchun to'g'ri vaqt chegarasi qo'yiladi;
- tungi/sutkalik xodimlar holatni qo'lda almashtirishi mumkin bo'lib qolishi kerak. Shu sabab **Manual and Auto** tanlanadi.

## Sozlash (terminal menyusi orqali)

1. Terminal ekranida: **Menu → ACS** (yoki **Attendance Status / Состояние учета**). Administrator bilan kiring.
2. **Attendance Mode** → **Manual and Auto**.
3. **Attendance Status Required** (Обязательный выбор статуса) → **Off**. Shunda xodim tanlamasa ham avtomatik holat yoziladi.
4. Holatlar jadvali (har bir hafta kuni uchun bir xil):

   | Holat | Boshlanish vaqti | Ma'nosi |
   |---|---|---|
   | Check In (Приход) | 00:00 | ertalab kelish |
   | Check Out (Уход) | 12:00 | kunduzi ketish |

   Ya'ni 00:00–11:59 oralig'ida **Приход**, 12:00–23:59 oralig'ida **Уход** qo'yiladi.
   Break In/Out, Overtime In/Out holatlarini o'chirib qo'ying (ishlatilmaydi).
5. Saqlang. Sinab ko'ring: ertalab o'zingiz yuz ko'rsating → ekranda «Check In», tushdan keyin → «Check Out».

> **Web-interfeys orqali** (brauzerda terminal IP manzili): **Configuration → Access Control (yoki Attendance) → Attendance Mode / Attendance Status**.
> Menyu nomlari firmware versiyasiga qarab biroz farq qiladi.
> **iVMS-4200** orqali: **Device Management → qurilma → Remote Configuration → Attendance**.

## Vaqt chegarasini qanday tanlash

- 12:00 kunduzgi smena (08:00–17:00) uchun mos: hech kim 12:00 dan keyin kelmaydi va 12:00 dan oldin ketmaydi.
- Agar kimdir odatda 13:00–14:00 da keladigan bo'lsa (yarim kunlik), chegarani 14:00 ga suring yoki shu xodimlar qo'lda tanlasin.

## Tungi va sutkalik xodimlar (`two_shifts`, `duty_24h`)

| Holat | Terminal qo'yadigan | Dastur nima qiladi |
|---|---|---|
| Sutkalik: 08:00 kelib, ertasi 08:00 ketadi | ikkalasi ham **Приход** | ✅ Ochiq smenadan ≥4 soat keyingi Приход chiqish deb olinadi (3-band), 26 soatgacha |
| Tungi: 20:00 kelib, 08:00 ketadi | kelish **Уход** (12:00 dan keyin) | ❌ Xodim kelishda **Приход ni qo'lda tanlashi kerak** |

Shuning uchun tungi xodimlarga ayting: **kelganda ekranda «Check In / Приход» ni tanlang**. Ketishda (ertalab)
avtomatik Приход qo'yilsa ham, dastur uni chiqish deb tushunadi.

## Tekshirish (dasturda)

1. Bir haftadan keyin **Oylik hisoblash** sahifasida joriy oyni terminaldan oling.
2. Har bir xodim yonidagi muammoli kunlar sonini (`Уход yo'q`, `Приход yo'q`, `«Нет»`) oldingi oy bilan solishtiring.
3. Dashboard'dagi **«Bugun Уход bosmaganlar»** ro'yxati deyarli bo'sh bo'lishi kerak.

## Muhim

- Sozlama o'zgarishi **eski yozuvlarga ta'sir qilmaydi** — faqat bundan keyingi bosishlarga.
- Terminal vaqti to'g'ri bo'lsin (Menu → System → Time, NTP yoki qo'lda). Noto'g'ri soat bo'lsa, avtomatik holat ham noto'g'ri bo'ladi.
- Bir nechta terminal bo'lsa, har birida bir xil sozlang.
