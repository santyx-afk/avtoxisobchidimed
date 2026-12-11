# 1C (MedHisob) tomonida qilinadigan ishlar

Bu hujjat 1C dasturchisi uchun. Ilova (Dimed Salary exe) tomoni tayyor:
- **Avanslarni olish (20-band):** Avanslar → «1C dan olish», yoki har kuni avtomatik.
- **Oy natijasini eksport qilish (29-band):** Oylik tarixi → «1C (JSON)» / «1C (Excel)».

1C tomonida uch yo'ldan bittasi kerak:
- **Variant C — 1C o'zi yuboradi (push, tavsiya).** Kassadan xarajat o'tkazilganda 1C avansni `HTTPConnector` bilan ilovaga yuboradi.
  Veb-serverda (Apache/IIS) nashr qilish kerak emas. Qayta o'tkazilsa — avans yangilanadi, bekor qilinsa — o'chadi. **7-bo'lim.**
- Variant A — ilova 1C dagi **HTTP-servisdan** oladi (4-bo'lim).
- Variant B — ilova 1C ning **OData** interfeysidan oladi (5-bo'lim).

> MedHisob — sizning konfiguratsiyangiz. Quyidagi hujjat va maydon nomlari (`Документ.Аванс`, `Сотрудник`,
> `СуммаДокумента` …) **namuna**. Avans aslida qaysi hujjatda (yoki registrda) yozilishini 1C dasturchisi aniqlaydi.

## 1. Avans qayerdan olinadi

Bitta avans to'lovi = bitta qator (bitta xodim, bitta summa). Odatiy variantlar:

| Avans qanday rasmiylashtiriladi | Qayerdan olish | `doc_id` |
|---|---|---|
| Alohida hujjat: bir hujjat — bir xodim (masalan `Документ.Аванс`, РКО «выплата сотруднику») | hujjatning o'zi | `Ссылка.УникальныйИдентификатор()` |
| Vedomost: bir hujjatda ko'p xodim (jadval qismi) | hujjatning jadval qismi | `УникальныйИдентификатор() + "-" + НомерСтроки` |
| Faqat registr (hisob-kitob registri) | registr harakatlari (`Регистратор`, `НомерСтроки`) | `Регистратор.УникальныйИдентификатор() + "-" + НомерСтроки` |

Shartlar:
- Faqat **o'tkazilgan** (`Проведен`) va o'chirishga belgilanmagan hujjatlar.
- Sana oy ichida bo'lsin (`month` parametri bo'yicha).
- **`doc_id` har qator uchun yagona va o'zgarmas bo'lsin.** Ilova dublikatni shu bo'yicha tekshiradi (ilovada `onec_doc_id` maydoni). Bir hujjat ikki marta olinmaydi.
- Hujjat keyin o'zgartirilsa yoki bekor qilinsa, ilovaga o'zi yetib bormaydi. Avansni ilovada qo'lda o'chirib, qayta oling.

## 2. Kerakli maydonlar

| Maydon | Turi | Majburiy | Izoh |
|---|---|---|---|
| `doc_id` | satr | ha | Yagona identifikator (1-bo'limga qarang) |
| `doc_number` | satr | yo'q | Hujjat raqami (ilovada izohga yoziladi: «1C №…») |
| `date` | `YYYY-MM-DD` | ha | To'lov sanasi |
| `month` | `YYYY-MM` | yo'q | Qaysi oy oyligidan ushlanadi. Berilmasa — `date` oyi |
| `amount` | son | ha | So'm, musbat (tiyin yaxlitlanadi) |
| `employee.ivms_id` | satr | tavsiya | Xodimning terminal (IVMS) ID'si — eng ishonchli moslash |
| `employee.name` | satr | ha* | F.I.Sh. (*`ivms_id` bo'lmasa majburiy) |
| `comment` | satr | yo'q | Izoh |

**Xodimni moslash.** Eng yaxshisi: 1C da xodim (yoki jismoniy shaxs) ma'lumotnomasiga `IVMS_ID` rekvizitini qo'shib,
terminaldagi ID'ni kiritish. Bo'lmasa ilova F.I.Sh. bo'yicha moslaydi: kirill/lotin, «ʻ» va otasining ismi farqi hisobga olinmaydi.
Topilmagan xodim bir marta qo'lda tanlanadi, ilova uni eslab qoladi.

## 3. JSON namunasi (HTTP-servis javobi)

`GET .../hs/dimed/advances?month=2026-11`

```json
{
  "month": "2026-11",
  "items": [
    {
      "doc_id": "3f2b8c1e-5a7d-11ef-8f2a-00155d010203",
      "doc_number": "MH-000123",
      "date": "2026-11-15",
      "amount": 500000,
      "employee": { "ivms_id": "1001", "name": "Narimbetov Ali Valiyevich" },
      "comment": "Avans, naqd"
    },
    {
      "doc_id": "8a01d4c2-5a7d-11ef-8f2a-00155d010203-2",
      "doc_number": "MH-000124",
      "date": "2026-11-15",
      "month": "2026-11",
      "amount": 300000,
      "employee": { "ivms_id": "", "name": "Toirov Bobur" },
      "comment": ""
    }
  ]
}
```

Ilova `items` dagi noto'g'ri qatorni (summa yo'q, sana noto'g'ri, xodim yo'q) o'tkazib yuboradi va ro'yxatda ko'rsatadi.
Javob UTF-8 bo'lsin (BOM bo'lsa ham bo'ladi). Kodlar:
- `200` — muvaffaqiyat;
- `401`/`403` — login yoki huquq xatosi;
- `400` — `month` noto'g'ri.

## 4. Variant A — HTTP-servis (tavsiya)

1. **Konfiguratorda** → Общие → HTTP-сервисы → qo'shish:
   - Имя: `Dimed`;
   - Корневой URL: `dimed`.
2. Shablon (Шаблон URL): `/advances`. Unga `GET` metodi, ishlovchi — `advancesGET`.
3. Servis moduli (namuna, `Документ.Аванс` o'rniga o'zingizning hujjatingiz):

```bsl
Функция advancesGET(Запрос)
	Месяц = Запрос.ПараметрыЗапроса.Получить("month");
	Если Месяц = Неопределено Или СтрДлина(Месяц) <> 7 Тогда
		Ответ = Новый HTTPСервисОтвет(400);
		Ответ.УстановитьТелоИзСтроки("{""error"":""month=YYYY-MM kerak""}", КодировкаТекста.UTF8);
		Возврат Ответ;
	КонецЕсли;
	НачалоМесяца = Дата(Число(Лев(Месяц, 4)), Число(Прав(Месяц, 2)), 1);

	Запрос1С = Новый Запрос;
	Запрос1С.Текст =
	"ВЫБРАТЬ
	|	Док.Ссылка КАК Ссылка,
	|	Док.Номер КАК Номер,
	|	Док.Дата КАК Дата,
	|	Док.СуммаДокумента КАК Сумма,
	|	Док.Сотрудник.Наименование КАК ФИО,
	|	Док.Сотрудник.IVMS_ID КАК IVMS,
	|	Док.Комментарий КАК Комментарий
	|ИЗ
	|	Документ.Аванс КАК Док
	|ГДЕ
	|	Док.Проведен
	|	И НЕ Док.ПометкаУдаления
	|	И Док.Дата МЕЖДУ &Начало И &Конец";
	Запрос1С.УстановитьПараметр("Начало", НачалоМесяца);
	Запрос1С.УстановитьПараметр("Конец", КонецМесяца(НачалоМесяца));
	Выборка = Запрос1С.Выполнить().Выбрать();

	Элементы = Новый Массив;
	Пока Выборка.Следующий() Цикл
		Элемент = Новый Структура;
		Элемент.Вставить("doc_id", Строка(Выборка.Ссылка.УникальныйИдентификатор()));
		Элемент.Вставить("doc_number", СокрЛП(Выборка.Номер));
		Элемент.Вставить("date", Формат(Выборка.Дата, "ДФ=yyyy-MM-dd"));
		Элемент.Вставить("amount", Выборка.Сумма);
		Элемент.Вставить("employee", Новый Структура("ivms_id, name", СокрЛП(Выборка.IVMS), Выборка.ФИО));
		Элемент.Вставить("comment", Выборка.Комментарий);
		Элементы.Добавить(Элемент);
	КонецЦикла;

	Запись = Новый ЗаписьJSON;
	Запись.УстановитьСтроку();
	ЗаписатьJSON(Запись, Новый Структура("month, items", Месяц, Элементы));

	Ответ = Новый HTTPСервисОтвет(200);
	Ответ.Заголовки.Вставить("Content-Type", "application/json; charset=utf-8");
	Ответ.УстановитьТелоИзСтроки(Запись.Закрыть(), КодировкаТекста.UTF8, ИспользованиеByteOrderMark.НеИспользовать);
	Возврат Ответ;
КонецФункции
```

   Vedomost (jadval qismi) bo'lsa: `ИЗ Документ.<Ведомость>.<ТабличнаяЧасть> КАК Стр`. Maydonlar `Стр.Ссылка.Номер`, `Стр.Ссылка.Дата`, `Стр.Сотрудник`, `Стр.Сумма`. `doc_id` esa `Строка(Стр.Ссылка.УникальныйИдентификатор()) + "-" + Стр.НомерСтроки`.
4. **Foydalanuvchi:** alohida 1C foydalanuvchisi yarating, masalan `dimed`. Unga faqat shu hujjatlarni o'qish va HTTP-servisdan foydalanish huquqi bo'lsin. Parol bo'sh bo'lmasin.
5. **Nashr qilish:** Конфигуратор → Администрирование → Публикация на веб-сервере (Apache yoki IIS):
   - «Публиковать HTTP-сервисы» → `Dimed` belgilansin;
   - nashr nomi, masalan `MedHisob`.
6. Ilova o'rnatilgan kompyuterdan server porti (odatda 80) ochiq bo'lsin.

**Test so'rovi** (ilova kompyuterida, PowerShell):

```powershell
$cred = Get-Credential   # dimed / parol
Invoke-RestMethod -Uri "http://192.168.1.10/MedHisob/hs/dimed/advances?month=2026-11" -Credential $cred
```

yoki `curl`:

```bash
curl -u dimed:PAROL "http://192.168.1.10/MedHisob/hs/dimed/advances?month=2026-11"
```

Ilovada sozlash: Sozlamalar → «1C (MedHisob) — avanslar»:
- Usul: HTTP-servis;
- Manzil: `http://192.168.1.10/MedHisob/hs/dimed/advances`;
- login va parol;
- moslash: IVMS ID.

So'ng «Ulanishni tekshirish» → «Saqlash». Xohlasangiz «Har kuni avtomatik olish» ni yoqing.

## 5. Variant B — OData (kod yozmasdan)

Faqat **bir hujjat = bir xodim** bo'lsa yaraydi (jadval qismli vedomost uchun HTTP-servis kerak).

1. Публикация на веб-сервере → «Публиковать стандартный интерфейс OData».
2. Hujjatni OData tarkibiga qo'shing. Buning ikki yo'li bor:
   - «Настройка стандартного интерфейса OData» qayta ishlash;
   - yoki bir marta kod bilan: `УстановитьСоставСтандартногоИнтерфейсаOData(<массив метаданных>)`.

   Xodim ma'lumotnomasini ham tarkibga qo'shing (F.I.Sh. olish uchun).
3. Ilovada:
   - Usul: OData;
   - Manzil: `http://192.168.1.10/MedHisob/odata/standard.odata`;
   - Hujjat: `Document_Аванс`;
   - Summa: `СуммаДокумента`;
   - Xodim F.I.Sh.: `Сотрудник/Description`;
   - ixtiyoriy IVMS ID: `Сотрудник/IVMS_ID`.

   Ilova `Ref_Key`ni `doc_id` sifatida oladi. Bundan tashqari `Number`, `Date`, `Posted` va `DeletionMark` maydonlarini, hamda `Комментарий` bo'lsa uni ham oladi.

Test so'rovi:

```bash
curl -u dimed:PAROL "http://192.168.1.10/MedHisob/odata/standard.odata/Document_%D0%90%D0%B2%D0%B0%D0%BD%D1%81?\$format=json&\$top=3&\$expand=%D0%A1%D0%BE%D1%82%D1%80%D1%83%D0%B4%D0%BD%D0%B8%D0%BA"
```

## 6. Oy natijasini 1C ga yuklash (29-band, ixtiyoriy)

Buxgalter yopilgan oyni «Oylik tarixi → 1C (JSON)» bilan saqlaydi: `dimed_1c_YYYY-MM.json`. Excel varianti ham bor.
1C tomonida uni yuklaydigan tashqi qayta ishlash (обработка) yozilsa, qo'lda ko'chirish kerak bo'lmaydi.

Fayl formati (`format: "dimed-salary/1c-salary"`, `version: 1`):

```json
{
  "format": "dimed-salary/1c-salary",
  "version": 1,
  "month": "2026-11",
  "closed": true,
  "generated_at": "2026-12-01T10:00:00.000Z",
  "currency": "UZS",
  "totals": { "employees": 42, "accrued": 135000000, "bonus": 0, "penalties": 0, "advance": 1445000, "other_deductions": 0, "deductions": 1445000, "net": 133555000 },
  "employees": [
    {
      "employee_id": "…", "ivms_id": "1001", "name": "Narimbetov Ali", "position": "Hamshira", "department": "",
      "calc_type": "fix", "work_days": 24, "expected_days": 25, "hours": 192.5,
      "base_salary": 4000000, "salary": 3840000, "overtime_pay": 0, "weekend_pay": 0,
      "bonus": 0, "accrued": 3840000, "penalties": 0,
      "advance": 500000, "advances": [{ "date": "2026-11-15", "amount": 500000, "onec_doc_id": "3f2b8c1e-…", "reason": "1C №MH-000123" }],
      "other_deductions": 0, "deductions": 500000, "net": 3340000
    }
  ]
}
```

Qoidalar:
- `accrued = salary + overtime_pay + weekend_pay + bonus` — hisoblangan (`bonus` — qo'lda qo'shilgan premiya).
- `penalties` — kechikish va erta ketish jarimalari.
- `other_deductions` — qo'lda qo'shilgan ushlanmalar (sababi ilovada).
- `deductions = penalties + advance + other_deductions` — ushlanmalar jami.
- `net = accrued - deductions` — to'lanadi.
- Summalar butun so'mda.
- `closed: false` — oy hali yopilmagan (raqamlar o'zgarishi mumkin). Bunday faylni yuklamang.
- Xodimni 1C da `ivms_id` bo'yicha (bo'lmasa `name`) toping.
- `advances[].onec_doc_id` — 1C dan kelgan avans hujjati. Shu bo'yicha avansni 1C dagi hujjat bilan solishtirish mumkin.

## 7. Variant C — 1C o'zi yuboradi (push, tavsiya)

Tayyor modul: [`1c/DimedSync.bsl`](1c/DimedSync.bsl). Konfiguratsiyadagi DynamoSync bilan bir xil sxema:
hodisaga obuna hujjatni **navbatga** qo'yadi (kassir tarmoqni kutmaydi), reglament topshirig'i har daqiqada navbatni
`HTTPConnector` (vbondarevsky/Connector) bilan yuboradi. Dimed yopiq bo'lsa hujjat navbatda qoladi va keyin qayta yuboriladi.

**Avans** — `Document.CashExpense`, unda:
- `OperationType = Enums.ExpenseOperationType.SalaryToEmployee` («Xodimga maosh») va `Employee` to'ldirilgan;
- `Base` bo'sh (asosi `StaffAgreementAccrual` bo'lsa — bu kelishuv bo'yicha hisoblangan summani to'lash, avans emas);
- valyuta so'm (yoki bo'sh).

Qoida bitta joyda — `DimedSync.IsAdvance()`. Boshqacha bo'lsa, shu funksiyani o'zgartiring.

### 7.1. Konfiguratorda (EDT) qo'shiladiganlar

| Obyekt | Nomi | Sozlama |
|---|---|---|
| Rekvizit | `Catalog.Staff.IVMS_ID` | String(20). Xodim kartochkasida terminal (IVMS) ID'si |
| Konstanta | `DimedSyncEnabled` | Boolean |
| Konstanta | `DimedAppURL` | String(200), masalan `http://192.168.1.20:8789` |
| Konstanta | `DimedAppToken` | String(100) — Dimed Sozlamalaridan nusxa |
| Ma'lumotlar registri | `DimedSyncQueue` | Davriy emas, yozish — mustaqil. O'lchov `ObjectRef` — `DocumentRef.CashExpense`. Resurslar: `AttemptsCount` Number(5,0), `NextAttemptDate` Date (sana va vaqt), `QueuedAt` Date (sana va vaqt), `LastError` String(1024), `LastErrorDate` Date (sana va vaqt) |
| Umumiy modul | `DimedSync` | Server, **Privileged**; matni — `1c/DimedSync.bsl` |
| Hodisaga obuna | `DimedCashExpenseBeforeWrite` | Manba `DocumentObject.CashExpense`, hodisa `BeforeWrite`, ishlovchi `DimedSync.CashExpenseBeforeWrite` |
| Hodisaga obuna | `DimedCashExpenseOnWrite` | Manba `DocumentObject.CashExpense`, hodisa `OnWrite`, ishlovchi `DimedSync.CashExpenseOnWrite` |
| Reglament topshirig'i | `DimedSyncJob` | Metod `DimedSync.RunSync`, Predefined, Use; jadval — har kuni, har 60 soniyada |

`IVMS_ID` qo'shilmaguncha modul kompilyatsiya bo'lmaydi (so'rovda `Doc.Employee.IVMS_ID` bor).
Fayl rejimidagi baza: reglament topshiriqlari bitta ochiq seansda bajariladi (DynamoSync uchun ishlatilayotgan «yurituvchi» seansning o'zi yetadi).

### 7.2. Ilovada (Dimed Salary)

Sozlamalar → «1C (MedHisob) — avanslar»:
1. Usul: **«1C o'zi yuboradi (Connector)»**, port (odatda `8789`), xodimni moslash: IVMS ID → **Saqlash**.
2. Kartada ko'ringan **manzil** va **token**ni 1C konstantalariga kiriting: `DimedAppURL`, `DimedAppToken`.
3. Windows xavfsizlik devori portga ruxsat so'rasa — ruxsat bering (faqat xususiy tarmoq). Server faqat lokal tarmoq manzillaridan qabul qiladi.

So'ng 1C da `DimedSyncEnabled` konstantasini yoqing. Tekshirish (1C, server kontekstida, masalan tashqi qayta ishlashdan):

```bsl
Message(DimedSync.CheckConnection());                        // "OK: Dimed ulandi"
Message(DimedSync.EnqueuePeriod(BegOfMonth(CurrentDate()), CurrentDate())); // joriy oy avanslarini bir marta yuborish
DimedSync.ProcessQueueNow();
```

Yoki PowerShell'da (ilova kompyuterida; `TOKEN` — Sozlamalardagi token):

```powershell
Invoke-RestMethod -Uri "http://127.0.0.1:8789/onec/ping" -Headers @{ Authorization = "Bearer TOKEN" }
```

### 7.3. So'rov va javob

`POST {DimedAppURL}/onec/advance`, `Authorization: Bearer {DimedAppToken}`, `Content-Type: application/json`:

```json
{ "action": "post", "doc_id": "3f2b8c1e-5a7d-11ef-8f2a-00155d010203", "doc_number": "KX-000123",
  "date": "2026-12-10", "amount": 500000, "employee": { "ivms_id": "1001", "name": "Narimbetov Ali" },
  "comment": "Kassa: Asosiy kassa" }
```

Hujjat endi avans bo'lmasa (o'tkazish bekor qilindi, o'chirishga belgilandi, turi/xodimi o'zgardi): `{ "action": "delete", "doc_id": "…" }`.

| Kod | `status` | Ma'nosi | 1C navbati |
|---|---|---|---|
| 200 | `created` / `updated` / `unchanged` | Avans yozildi | olinadi |
| 200 | `deleted` / `not_found` | Avans o'chirildi (yoki yo'q edi) | olinadi |
| 202 | `pending` | Xodim topilmadi yoki oy yopilgan — ilovada Avanslar → «1C dan olish» oynasida qo'lda tanlanadi (tanlov eslab qolinadi) | olinadi, jurnalga ogohlantirish |
| 400 | — | Ma'lumot noto'g'ri (summa, sana, xodim yo'q) | qayta urinish |
| 401 / 429 | — | Token noto'g'ri / 5 marta xato token — 5 daqiqa blok | qayta urinish |
| 409 | `locked` | Avval yozilgan avans yopilgan oyda — o'zgartirilmadi | qayta urinish (oy ochilgach o'tadi) |
| 503 | — | Dimed oynasi yopiq | qayta urinish |

Javob tanasi: `{ "ok": true, "status": "created", "message": "1C №KX-000123: avans qo'shildi — 500 000 so'm, 2026-12-10" }`.
Navbat holati — `DimedSyncQueue` registri (`LastError` ustuni) va jurnal (`DimedSync.*` hodisalari).

## 8. Tekshiruv ro'yxati

- [ ] Avans qaysi hujjat/registrda ekani aniqlandi.
- [ ] Xodim ma'lumotnomasiga `IVMS_ID` qo'shildi va to'ldirildi (ixtiyoriy, lekin tavsiya).
- [ ] Variant C: `DimedSync` modul, `DimedSyncQueue` registri, 2 ta obuna, `DimedSyncJob`, 3 ta konstanta qo'shildi; `CheckConnection()` → OK.
- [ ] (yoki) HTTP-servis `Dimed` / `advances` yozildi (yoki OData tarkibi sozlandi).
- [ ] `dimed` foydalanuvchisi yaratildi (faqat o'qish).
- [ ] Veb-serverda nashr qilindi; test so'rovi ilova kompyuteridan JSON qaytardi.
- [ ] Ilovada «Ulanishni tekshirish» muvaffaqiyatli, «1C dan olish» oynasida xodimlar moslandi.
- [ ] (ixtiyoriy) 29-band: JSON'ni 1C ga yuklaydigan qayta ishlash.
