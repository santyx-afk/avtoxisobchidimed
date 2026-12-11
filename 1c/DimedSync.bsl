////////////////////////////////////////////////////////////////////////////////
// DimedSync                                                   versiya 1.0
//
// Kassadan xarajat (Document.CashExpense) avanslarini Dimed Salary ilovasiga
// (avtoxisobchi) yuborish. Turi: Server, Privileged (Привилегированный).
//
// Sxema DynamoSync bilan bir xil:
//   1) hodisaga obuna (BeforeWrite / OnWrite) hujjatni
//      InformationRegister.DimedSyncQueue navbatiga qo'yadi. Bu yerda HECH
//      QANDAY HTTP so'rov yo'q - kassir tarmoqni kutmaydi, Dimed yopiq bo'lsa
//      ham hujjat o'tkaziladi;
//   2) ScheduledJob.DimedSyncJob (har daqiqada) navbatni HTTPConnector
//      (vbondarevsky/Connector) orqali yuboradi;
//   3) yuborish paytida hujjat bazadan QAYTA o'qiladi: o'tkazilgan avans bo'lsa
//      action = "post" (Dimed yaratadi yoki yangilaydi), aks holda
//      action = "delete" (Dimed o'chiradi). Hujjat necha marta o'zgarmasin,
//      navbatda bitta yozuv turadi va Dimed'ga oxirgi holati boradi.
//
// Avans deb nima hisoblanadi - IsAdvance() funksiyasida (bitta joyda).
//
// Dimed javobi:
//   200 - yozildi (created / updated / unchanged / deleted / not_found);
//   202 - qabul qilindi, lekin Dimed'da qo'lda tanlash kerak (xodim topilmadi
//         yoki oy yopilgan) - navbatdan olinadi, jurnalga ogohlantirish;
//   boshqasi yoki tarmoq xatosi - navbatda qoladi, keyinroq qayta yuboriladi
//         (1 daq, 5 daq, 15 daq, 1 soat, 3 soat, 12 soat ...).
//
// Kerakli metadata (1C-TODO.md, "Variant C"):
//   Catalog.Staff.IVMS_ID                       - String(20)
//   Constant.DimedSyncEnabled                   - Boolean
//   Constant.DimedAppURL                        - String(200), masalan http://192.168.1.20:8789
//   Constant.DimedAppToken                      - String(100), Dimed Sozlamalaridan
//   InformationRegister.DimedSyncQueue          - o'lchov ObjectRef (DocumentRef.CashExpense),
//                                                 resurslar AttemptsCount, NextAttemptDate,
//                                                 QueuedAt, LastError, LastErrorDate
//   ScheduledJob.DimedSyncJob                   - DimedSync.RunSync, har 60 soniyada
//   EventSubscription DimedCashExpenseBeforeWrite - BeforeWrite -> DimedSync.CashExpenseBeforeWrite
//   EventSubscription DimedCashExpenseOnWrite     - OnWrite     -> DimedSync.CashExpenseOnWrite
////////////////////////////////////////////////////////////////////////////////

#Region Public

////////////////////////////////////////////////////////////////////////////////
// Sozlamalar

// Qaytaradi:
//   Structure - Enabled, URL (oxirida "/" siz), Token, MaxAttempts, PortionSize, Timeout.
//
Function Settings() Export

	URL = TrimAll(Constants.DimedAppURL.Get());
	While StrEndsWith(URL, "/") Do
		URL = Left(URL, StrLen(URL) - 1);
	EndDo;

	Result = New Structure;
	Result.Insert("Enabled",     Constants.DimedSyncEnabled.Get() = True);
	Result.Insert("URL",         URL);
	Result.Insert("Token",       TrimAll(Constants.DimedAppToken.Get()));
	Result.Insert("MaxAttempts", 20);  // ~ 9 kun (oxirgi kechikish 12 soat)
	Result.Insert("PortionSize", 100);
	Result.Insert("Timeout",     15);

	Return Result;

EndFunction

// Qaytaradi:
//   String - muammo tavsifi; muammo bo'lmasa bo'sh satr.
//
Function SettingsProblem(Val SyncSettings) Export

	Missing = New Array;
	If Not ValueIsFilled(SyncSettings.URL) Then
		Missing.Add("DimedAppURL");
	EndIf;
	If Not ValueIsFilled(SyncSettings.Token) Then
		Missing.Add("DimedAppToken");
	EndIf;

	If Missing.Count() = 0 Then
		Return "";
	EndIf;

	Return "To'ldirilmagan konstantalar: " + StrConcat(Missing, ", ");

EndFunction

////////////////////////////////////////////////////////////////////////////////
// Avans qoidasi

// Kassadan xarajat hujjati Dimed uchun avansmi.
//
//   * operatsiya turi "Xodimga maosh" (SalaryToEmployee) va xodim ko'rsatilgan;
//   * Asos (Base) bo'sh. Asos = "Xodimlar kelishuvi hisobi"
//     (StaffAgreementAccrual) bo'lsa - bu kelishuv bo'yicha hisoblangan
//     summani to'lash, avans emas: Dimed uni oylikdan ushlamasligi kerak;
//   * valyuta so'm (yoki ko'rsatilmagan) - Dimed faqat so'mda hisoblaydi.
//
Function IsAdvance(Val OperationType, Val Employee, Val Base, Val Currency) Export

	If OperationType <> Enums.ExpenseOperationType.SalaryToEmployee Then
		Return False;
	EndIf;
	If Not ValueIsFilled(Employee) Then
		Return False;
	EndIf;
	If ValueIsFilled(Base) Then
		Return False;
	EndIf;
	If ValueIsFilled(Currency) And Currency <> Catalogs.Currencies.UZS Then
		Return False;
	EndIf;

	Return True;

EndFunction

////////////////////////////////////////////////////////////////////////////////
// Hodisaga obuna ishlovchilari (EventSubscription)

// Document.CashExpense -> BeforeWrite (ПередЗаписью) obunasi.
// Yozishdan OLDINGI holat avans bo'lganmi - shuni eslab qoladi: hujjat
// avans bo'lishdan chiqsa (turi/xodimi o'zgardi, o'tkazish bekor qilindi),
// Dimed'dagi avansni o'chirish uchun ham navbatga qo'yish kerak.
//
// Parametrlar:
//   Source      - DocumentObject.CashExpense
//   Cancel      - Boolean
//   WriteMode   - DocumentWriteMode
//   PostingMode - DocumentPostingMode
//
Procedure CashExpenseBeforeWrite(Source, Cancel, WriteMode, PostingMode) Export

	If Cancel Or Source.DataExchange.Load Then
		Return;
	EndIf;

	If Not Constants.DimedSyncEnabled.Get() Then
		Return;
	EndIf;

	WasAdvance = False;
	If Not Source.IsNew() Then
		Try
			WasAdvance = StoredIsPostedAdvance(Source.Ref);
		Except
			LogError(EventLogEventName() + ".Enqueue", Source.Ref, DetailErrorDescription(ErrorInfo()));
			WasAdvance = True; // bilmasak - navbatga qo'yamiz, yuborishda aniqlanadi
		EndTry;
	EndIf;

	Source.AdditionalProperties.Insert("DimedWasAdvance", WasAdvance);
	Source.AdditionalProperties.Insert("DimedWriteMode", WriteMode);

EndProcedure

// Document.CashExpense -> OnWrite (ПриЗаписи) obunasi.
//
// Parametrlar:
//   Source - DocumentObject.CashExpense
//   Cancel - Boolean
//
Procedure CashExpenseOnWrite(Source, Cancel) Export

	If Cancel Or Source.DataExchange.Load Then
		Return;
	EndIf;

	If Not Constants.DimedSyncEnabled.Get() Then
		Return;
	EndIf;

	WasAdvance = Undefined;
	Source.AdditionalProperties.Property("DimedWasAdvance", WasAdvance);
	WriteMode = Undefined;
	Source.AdditionalProperties.Property("DimedWriteMode", WriteMode);
	If Source.AdditionalProperties.Property("DimedWasAdvance") Then
		Source.AdditionalProperties.Delete("DimedWasAdvance");
	EndIf;
	If Source.AdditionalProperties.Property("DimedWriteMode") Then
		Source.AdditionalProperties.Delete("DimedWriteMode");
	EndIf;

	// ПриЗаписи da Posted hali eski bo'lishi mumkin - yozish rejimiga qaraymiz.
	If WriteMode = DocumentWriteMode.Posting Then
		PostedNow = True;
	ElsIf WriteMode = DocumentWriteMode.UndoPosting Then
		PostedNow = False;
	Else
		PostedNow = Source.Posted;
	EndIf;

	IsAdvanceNow = PostedNow And Not Source.DeletionMark
		And IsAdvance(Source.OperationType, Source.Employee, Source.Base, Source.Currency);

	If WasAdvance = True Or IsAdvanceNow Then
		EnqueueSafely(Source.Ref);
	EndIf;

EndProcedure

////////////////////////////////////////////////////////////////////////////////
// Reglament topshirig'i va qo'lda yuborish

// ScheduledJob.DimedSyncJob ishlovchisi.
Procedure RunSync() Export

	SyncSettings = Settings();
	If Not SyncSettings.Enabled Then
		Return;
	EndIf;

	Problem = SettingsProblem(SyncSettings);
	If ValueIsFilled(Problem) Then
		LogError(EventLogEventName() + ".Settings", Undefined, Problem);
		Return;
	EndIf;

	ProcessQueue(SyncSettings);

EndProcedure

// Navbatni hozir yuborish (tashqi qayta ishlash yoki formadagi tugmadan).
// Urinishlari tugaganlar ham qayta yuboriladi.
Procedure ProcessQueueNow() Export

	SyncSettings = Settings();
	Problem = SettingsProblem(SyncSettings);
	If ValueIsFilled(Problem) Then
		Raise Problem;
	EndIf;

	SyncSettings.MaxAttempts = 1000000;
	ProcessQueue(SyncSettings, True);

EndProcedure

// Davrdagi o'tkazilgan avanslarni navbatga qo'yadi (birinchi ulanishda joriy
// oyni yuborish uchun). Dimed takrorni doc_id bo'yicha o'zi aniqlaydi.
//
// Parametrlar:
//   FromDate, ToDate - Date
//
// Qaytaradi:
//   Number - navbatga qo'yilgan hujjatlar soni.
//
Function EnqueuePeriod(Val FromDate, Val ToDate) Export

	Query = New Query;
	Query.Text =
		"SELECT
		|	Doc.Ref AS Ref,
		|	Doc.OperationType AS OperationType,
		|	Doc.Employee AS Employee,
		|	Doc.Base AS Base,
		|	Doc.Currency AS Currency
		|FROM
		|	Document.CashExpense AS Doc
		|WHERE
		|	Doc.Posted
		|	AND NOT Doc.DeletionMark
		|	AND Doc.Date BETWEEN &FromDate AND &ToDate
		|	AND Doc.OperationType = VALUE(Enum.ExpenseOperationType.SalaryToEmployee)";

	Query.SetParameter("FromDate", BegOfDay(FromDate));
	Query.SetParameter("ToDate", EndOfDay(ToDate));

	Selection = Query.Execute().Select();

	Total = 0;
	While Selection.Next() Do
		If IsAdvance(Selection.OperationType, Selection.Employee, Selection.Base, Selection.Currency) Then
			Enqueue(Selection.Ref);
			Total = Total + 1;
		EndIf;
	EndDo;

	Return Total;

EndFunction

// Ulanishni tekshirish: Dimed ishlayaptimi va token to'g'rimi.
//
// Qaytaradi:
//   String - "OK ..." yoki xato matni.
//
Function CheckConnection() Export

	SyncSettings = Settings();
	Problem = SettingsProblem(SyncSettings);
	If ValueIsFilled(Problem) Then
		Return Problem;
	EndIf;

	Try
		Response = HTTPConnector.Get(SyncSettings.URL + "/onec/ping", Undefined, RequestParameters(SyncSettings));
	Except
		Return "Dimed'ga ulanib bo'lmadi: " + BriefErrorDescription(ErrorInfo());
	EndTry;

	If Response.StatusCode = 200 Then
		Return "OK: Dimed ulandi";
	EndIf;

	Return "Dimed HTTP " + Format(Response.StatusCode, "NG=0") + ": " + AnswerMessage(Response);

EndFunction

// Navbat holati.
//
// Qaytaradi:
//   Structure - QueueCount, DeadCount.
//
Function QueueState() Export

	SyncSettings = Settings();

	Query = New Query;
	Query.Text =
		"SELECT
		|	COUNT(*) AS QueueCount,
		|	SUM(CASE WHEN Queue.AttemptsCount >= &MaxAttempts THEN 1 ELSE 0 END) AS DeadCount
		|FROM
		|	InformationRegister.DimedSyncQueue AS Queue";
	Query.SetParameter("MaxAttempts", SyncSettings.MaxAttempts);

	Selection = Query.Execute().Select();
	Selection.Next();

	Return New Structure("QueueCount, DeadCount",
		Selection.QueueCount, ?(Selection.DeadCount = Null, 0, Selection.DeadCount));

EndFunction

////////////////////////////////////////////////////////////////////////////////
// Navbat

// Hujjatni navbatga qo'yadi (bor bo'lsa - urinishlar nolga qaytadi).
Procedure Enqueue(Val DocumentRef) Export

	If Not ValueIsFilled(DocumentRef) Then
		Return;
	EndIf;

	CurrentDate = CurrentSessionDate();

	RecordManager = InformationRegisters.DimedSyncQueue.CreateRecordManager();
	RecordManager.ObjectRef = DocumentRef;
	RecordManager.Read();

	If Not RecordManager.Selected() Then
		RecordManager.ObjectRef = DocumentRef;
		RecordManager.QueuedAt  = CurrentDate;
	EndIf;

	RecordManager.AttemptsCount   = 0;
	RecordManager.NextAttemptDate = CurrentDate;
	RecordManager.LastError       = "";
	RecordManager.LastErrorDate   = '00010101';
	RecordManager.Write();

EndProcedure

Procedure Dequeue(Val DocumentRef) Export

	RecordManager = InformationRegisters.DimedSyncQueue.CreateRecordManager();
	RecordManager.ObjectRef = DocumentRef;
	RecordManager.Read();

	If RecordManager.Selected() Then
		RecordManager.Delete();
	EndIf;

EndProcedure

#EndRegion

#Region Private

Procedure ProcessQueue(Val SyncSettings, Val IgnoreSchedule = False)

	QueryText =
		"SELECT TOP %1
		|	Queue.ObjectRef AS ObjectRef
		|FROM
		|	InformationRegister.DimedSyncQueue AS Queue
		|WHERE
		|	Queue.AttemptsCount < &MaxAttempts
		|	AND (Queue.NextAttemptDate <= &CurrentDate OR &IgnoreSchedule)
		|
		|ORDER BY
		|	Queue.NextAttemptDate,
		|	Queue.QueuedAt";

	Query = New Query;
	Query.Text = StrTemplate(QueryText, Format(SyncSettings.PortionSize, "NG=0"));
	Query.SetParameter("MaxAttempts", SyncSettings.MaxAttempts);
	Query.SetParameter("CurrentDate", CurrentSessionDate());
	Query.SetParameter("IgnoreSchedule", IgnoreSchedule);

	Selection = Query.Execute().Select();

	HTTPSession = HTTPConnector.NewSession();
	Sent = 0;
	Failed = 0;
	Answer = Undefined;

	While Selection.Next() Do

		DocumentRef = Selection.ObjectRef;

		Try
			Answer = SendDocument(DocumentRef, SyncSettings, HTTPSession);
		Except
			// Tarmoq xatosi: Dimed yopiq yoki kompyuter o'chiq - qolganlarini ham
			// hozir urinish befoyda, keyingi aylanishda davom etadi.
			Failed = Failed + 1;
			ErrorText = DetailErrorDescription(ErrorInfo());
			RegisterFailure(DocumentRef, ErrorText);
			LogError(EventLogEventName() + ".Send", DocumentRef, ErrorText);
			Break;
		EndTry;

		If Answer.StatusCode = 200 Or Answer.StatusCode = 202 Then
			Dequeue(DocumentRef);
			Sent = Sent + 1;
			If Answer.StatusCode = 202 Then
				// Xodim topilmadi yoki oy yopilgan: Dimed'da qo'lda tanlanadi.
				LogWarning(EventLogEventName() + ".Pending", DocumentRef, Answer.Message);
			EndIf;
			Continue;
		EndIf;

		Failed = Failed + 1;
		ErrorText = "Dimed HTTP " + Format(Answer.StatusCode, "NG=0") + ": " + Answer.Message;
		RegisterFailure(DocumentRef, ErrorText);
		LogError(EventLogEventName() + ".Send", DocumentRef, ErrorText);

		// 401 token noto'g'ri, 429 blok, 503 Dimed oynasi yopiq - qolganlari ham o'tmaydi.
		// 400 / 409 / 500 - faqat shu hujjatning muammosi, keyingisiga o'tamiz.
		If Answer.StatusCode = 401 Or Answer.StatusCode = 429 Or Answer.StatusCode = 503 Then
			Break;
		EndIf;

	EndDo;

	If Sent > 0 Or Failed > 0 Then
		LogInfo(EventLogEventName() + ".Run", Undefined,
			StrTemplate("Yuborildi: %1, xato: %2", Format(Sent, "NG=0"), Format(Failed, "NG=0")));
	EndIf;

EndProcedure

// Hujjatning joriy holatini Dimed'ga yuboradi. Faqat tarmoq xatosida istisno
// chiqaradi; HTTP xato kodi natijada qaytadi.
//
// Qaytaradi:
//   Structure - StatusCode, Message.
//
Function SendDocument(Val DocumentRef, Val SyncSettings, HTTPSession)

	Parameters = RequestParameters(SyncSettings);
	Parameters.Insert("Json", Payload(DocumentRef));

	Response = HTTPConnector.Post(SyncSettings.URL + "/onec/advance", Undefined, Parameters, HTTPSession);

	Return New Structure("StatusCode, Message", Response.StatusCode, AnswerMessage(Response));

EndFunction

Function RequestParameters(Val SyncSettings)

	Headers = New Map;
	Headers.Insert("Authorization", "Bearer " + SyncSettings.Token);

	Parameters = New Structure;
	Parameters.Insert("Headers", Headers);
	Parameters.Insert("Timeout", SyncSettings.Timeout);

	Return Parameters;

EndFunction

// Yuboriladigan JSON:
//   {"action": "post", "doc_id": "<UUID>", "doc_number": "...", "date": "YYYY-MM-DD",
//    "amount": 500000, "employee": {"ivms_id": "1001", "name": "..."}, "comment": "..."}
// yoki hujjat endi avans bo'lmasa (o'tkazilmagan, o'chirilgan, turi o'zgargan):
//   {"action": "delete", "doc_id": "<UUID>"}
//
Function Payload(Val DocumentRef)

	Query = New Query;
	Query.Text =
		"SELECT
		|	Doc.Number AS Number,
		|	Doc.Date AS Date,
		|	Doc.Posted AS Posted,
		|	Doc.DeletionMark AS DeletionMark,
		|	Doc.OperationType AS OperationType,
		|	Doc.Employee AS Employee,
		|	Doc.Base AS Base,
		|	Doc.Currency AS Currency,
		|	Doc.Amount AS Amount,
		|	Doc.Cashbox AS Cashbox,
		|	Doc.Employee.Description AS EmployeeName,
		|	Doc.Employee.IVMS_ID AS IVMS
		|FROM
		|	Document.CashExpense AS Doc
		|WHERE
		|	Doc.Ref = &Ref";
	Query.SetParameter("Ref", DocumentRef);

	Selection = Query.Execute().Select();

	Result = New Structure;
	Result.Insert("doc_id", String(DocumentRef.UUID()));

	If Not Selection.Next()
		Or Not Selection.Posted
		Or Selection.DeletionMark
		Or Not IsAdvance(Selection.OperationType, Selection.Employee, Selection.Base, Selection.Currency) Then
		Result.Insert("action", "delete");
		Return Result;
	EndIf;

	Employee = New Structure;
	Employee.Insert("ivms_id", TrimAll(Selection.IVMS));
	Employee.Insert("name", TrimAll(Selection.EmployeeName));

	Result.Insert("action", "post");
	Result.Insert("doc_number", TrimAll(Selection.Number));
	Result.Insert("date", Format(Selection.Date, "DF=yyyy-MM-dd"));
	Result.Insert("amount", Round(Selection.Amount, 0));
	Result.Insert("employee", Employee);
	Result.Insert("comment", ?(ValueIsFilled(Selection.Cashbox), "Kassa: " + String(Selection.Cashbox), ""));

	Return Result;

EndFunction

// Dimed javobidagi "message" yoki "error" (bo'lmasa - javob matnining boshi).
Function AnswerMessage(Val Response)

	Text = "";
	Try
		Text = HTTPConnector.AsText(Response); // kodlash Content-Type dan (Dimed: utf-8)
	Except
		Return "<javob matnini o'qib bo'lmadi>";
	EndTry;

	Try
		JSONReader = New JSONReader;
		JSONReader.SetString(Text);
		Answer = ReadJSON(JSONReader);
		JSONReader.Close();
		Value = Undefined;
		If Answer.Property("message", Value) And ValueIsFilled(Value) Then
			Return String(Value);
		EndIf;
		If Answer.Property("error", Value) And ValueIsFilled(Value) Then
			Return String(Value);
		EndIf;
	Except
		// JSON emas - matnning o'zi
	EndTry;

	Return Left(Text, 500);

EndFunction

// Hujjat bazada (yozishdan oldin) o'tkazilgan avans bo'lganmi.
Function StoredIsPostedAdvance(Val DocumentRef)

	Query = New Query;
	Query.Text =
		"SELECT
		|	Doc.Posted AS Posted,
		|	Doc.DeletionMark AS DeletionMark,
		|	Doc.OperationType AS OperationType,
		|	Doc.Employee AS Employee,
		|	Doc.Base AS Base,
		|	Doc.Currency AS Currency
		|FROM
		|	Document.CashExpense AS Doc
		|WHERE
		|	Doc.Ref = &Ref";
	Query.SetParameter("Ref", DocumentRef);

	Selection = Query.Execute().Select();
	If Not Selection.Next() Then
		Return False;
	EndIf;

	Return Selection.Posted And Not Selection.DeletionMark
		And IsAdvance(Selection.OperationType, Selection.Employee, Selection.Base, Selection.Currency);

EndFunction

// Navbatga qo'yish kassir ishini to'xtatmasligi kerak.
Procedure EnqueueSafely(Val DocumentRef)

	Try
		Enqueue(DocumentRef);
	Except
		LogError(EventLogEventName() + ".Enqueue", DocumentRef, DetailErrorDescription(ErrorInfo()));
	EndTry;

EndProcedure

Procedure RegisterFailure(Val DocumentRef, Val ErrorText)

	CurrentDate = CurrentSessionDate();

	RecordManager = InformationRegisters.DimedSyncQueue.CreateRecordManager();
	RecordManager.ObjectRef = DocumentRef;
	RecordManager.Read();

	If RecordManager.Selected() Then
		Attempts = RecordManager.AttemptsCount + 1;
	Else
		Attempts = 1;
		RecordManager.ObjectRef = DocumentRef;
		RecordManager.QueuedAt  = CurrentDate;
	EndIf;

	RecordManager.AttemptsCount   = Attempts;
	RecordManager.LastError       = Left(ErrorText, 1024);
	RecordManager.LastErrorDate   = CurrentDate;
	RecordManager.NextAttemptDate = CurrentDate + RetryDelay(Attempts);
	RecordManager.Write();

EndProcedure

// Urinishlar soniga qarab kechikish (soniyada).
Function RetryDelay(Val Attempts)

	Delays = New Array;
	Delays.Add(60);     // 1 daqiqa
	Delays.Add(300);    // 5 daqiqa
	Delays.Add(900);    // 15 daqiqa
	Delays.Add(3600);   // 1 soat
	Delays.Add(10800);  // 3 soat
	Delays.Add(43200);  // 12 soat

	Index = Min(Max(Attempts, 1), Delays.Count());

	Return Delays[Index - 1];

EndFunction

Function EventLogEventName()

	Return "DimedSync";

EndFunction

Procedure LogError(Val EventName, Val Data, Val Comment)

	WriteLogEvent(EventName, EventLogLevel.Error, , Data, Left(String(Comment), 5000));

EndProcedure

Procedure LogWarning(Val EventName, Val Data, Val Comment)

	WriteLogEvent(EventName, EventLogLevel.Warning, , Data, Left(String(Comment), 5000));

EndProcedure

Procedure LogInfo(Val EventName, Val Data, Val Comment)

	WriteLogEvent(EventName, EventLogLevel.Information, , Data, Left(String(Comment), 5000));

EndProcedure

#EndRegion
