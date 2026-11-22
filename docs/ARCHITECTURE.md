# معمارية منصة ألف

## نظرة عامة

منصة تعليمية متعددة المستأجرين (Multi-tenant). مدير المنصة يملك مكتبة الدورات وينشئ المدارس والعروض والفواتير. كل مدرسة تستقبل الطلاب والمعلمين وتحصل على تراخيص دورات. الطلاب يشاهدون الدروس ويؤدون الاختبارات داخل نطاق مدرستهم، والمدرسون يقدّمون جلسات لايف عبر Agora.

```
admin-web (مدير المنصة / أدمن المدرسة)     mobile (طالب / معلم)
             |  HTTPS / JSON                        |  HTTPS / JSON
             +------------> server (Express) <------+
                              |  Prisma
                              v
                     PostgreSQL + RLS
                  alif_platform / alif_platform_test
```

## المكوّنات

| المجلد | الدور |
| --- | --- |
| `server/` | API مبني بـ Node + Express + TypeScript + Prisma، ويحتوي وحدات المصادقة والمدارس والمكتبة والفوترة والأعضاء واللايف، إضافةً إلى تخزين الوسائط المحلي ونقطة `/media/:key` العامة |
| `admin-web/` | لوحة ويب خفيفة (Vite + React + TypeScript) باتجاه RTL مع مشغّل Video.js قابل لإعادة الاستخدام |
| `mobile/` | تطبيق Expo / React Native باتجاه RTL للطلاب والمدرسين؛ نسخة الويب تستخدم Video.js والأجهزة تحتفظ بـ Agora الأصلي |
| `infra/` | `docker-compose` لتشغيل PostgreSQL 16 |
| `docs/` | هذا التوثيق ومرجع الـ API |

## قواعد البيانات والعزل (Multi-tenancy)

- قاعدتان منفصلتان: `alif_platform` للتشغيل و`alif_platform_test` للاختبارات. لا تُلمس قاعدة `alif` الافتراضية التي أنشأها `docker-compose`.
- مستخدمان للوصول:
  - `alif`: يُستخدم **لـ migrations فقط** (غير superuser لكنه يملك الصلاحيات اللازمة لتعديل المخطط).
  - `alif_app`: مستخدم التطبيق، **ليس** superuser، لذلك تطبَّق عليه سياسات RLS. لا يعمل التطبيق بصلاحيات تجاوز RLS أبداً.
- كل عملية قراءة/كتابة تمر عبر `withDb(ctx, ...)` أو `withSystem(...)` في `server/src/db.ts`. الدالة تضبط متغيرات الجلسة محلياً داخل الـ transaction:
  - `app.current_user_id`
  - `app.current_school_id`
  - `app.is_platform`
- سياسات RLS في `prisma/migrations/*` تقصر الصفوف على المدرسة الحالية أو على مدير المنصة. الجلسات المشتركة تسمح بقراءة إضافية عبر عمود `LiveSession.visibleSchoolIds` (سياسة `live_shared_read`).
- العمليات ذات الصلاحية الخاصة (إنشاء مدرسة، إصدار فاتورة، تسجيل دفعة، ...) تستخدم `withSystem` وهي محمية في طبقة المسارات بـ `requirePlatformOwner` أو `requireSchoolAdminOrPlatform` (إضافة/استيراد أعضاء المدرسة) أو فحص صلاحية صريح في خدمة اللايف.

## المصادقة

- `POST /auth/login` يُعيد `accessToken` (JWT قصير، افتراضياً 15 دقيقة) و`refreshToken` (7 أيام) وملخص المستخدم.
- كلمة المرور تُخزَّن كـ bcrypt hash. الـ refresh token يُخزَّن كـ hash في قاعدة البيانات ويمكن إلغاؤه (`/auth/logout`).
- توكن الوصول يحمل `userId` و`globalRole` وربما `schoolId`/`schoolRole` (أول عضوية نشطة، أو المدرسة المطلوبة في طلب الدخول).
- الأدوار:
  - `PLATFORM_OWNER`: مدير المنصة، يملك المكتبة والفوترة وكل المدارس.
  - `PLATFORM_INSTRUCTOR`: مدرس على مستوى المنصة، قد يقدّم جلسات لايف مصدرها `PLATFORM`.
  - `SCHOOL_ADMIN` / `SCHOOL_TEACHER` / `STUDENT`: أدوار داخل المدرسة.

## التراخيص والفوترة (يدوية)

1. مدير المنصة ينشئ `SubscriptionOffer` لمدرسة ببنود: دورة + مقاعد + أشهر + سعر وحدة بالهللات.
2. إصدار الفاتورة ينشئ `Invoice` برقم تسلسلي من `invoice_number_seq` (الصيغة `INV-<سنة>-<رقم>`) ومرجع تحويل `TR-...`، وينشئ تراخيص `PENDING` لكل بند.
3. الفاتورة تُعرض كـ PDF عربي RTL (خط Noto Naskh Arabic + تشكيل بـ `bidi-shaper` + رمز QR يحمل رقم الفاتورة والمرجع والمبلغ).
4. المدرسة تحوّل المبلغ بنكياً؛ مدير المنصة يسجّل الدفعات (`Installment`) يدوياً.
5. عند اكتمال المبلغ فقط (`paid == total`) تتحوّل التراخيص إلى `ACTIVE` ويُعاد حساب تاريخ الانتهاء من تاريخ الدفع. **لا توجد فترة سماح**: انتهاء الترخيص يمنع الوصول فوراً.
6. كل المبالغ تُخزَّن كأعداد صحيحة بالهللات. الضريبة 15٪ (`vatBasisPoints = 1500`)، والحساب `round(subtotal * 1500 / 10000)`.

## مكتبة الدورات

- `Course` → `Module` → `Lesson` → `Question`؛ والتسليمات في نموذج منفصل `Submission` يربط `Lesson` بالطالب مع `schoolId` الخاص بـ RLS.
- لوحة الإدارة ترتب الوحدات وعناصر المحتوى بالسحب (بدون حقول ترتيب رقمية) عبر `PATCH /library/courses/:courseId/modules/reorder` و`PATCH /library/modules/:moduleId/lessons/reorder`؛ الخادم يتحقق من اكتمال القائمة ويكتب `order` تسلسلياً داخل transaction. تشمل قائمة العناصر الدروس والاختبارات والتكليفات معاً.
- نوع العنصر في `Lesson.kind`: `LESSON` أو `QUIZ` أو `ASSIGNMENT`. أمّا `Lesson.type` (`VIDEO` أو `LIVE_RECORDING`) فيبقى خاصاً بمصدر الفيديو فقط. عنصر `QUIZ` مجموعة أسئلة من `Question`، وعنصر `ASSIGNMENT` يحمل `instructions` و`dueAt` و`submissionType` و`maxPoints` و`timeLimitMinutes`.
- لكل عنصر محتوى نصي منسَّق اختياري في العمود `Lesson.content` (`Text`)، وتعليمات التكليف في `Lesson.instructions` (`Text`). محرّر Tiptap عربي RTL في لوحة الإدارة (عريض/مائل/تحته خط/عناوين/قوائم/اقتباس/روابط) يُنتج HTML، والخادم ينظّفه بـ `sanitize-html` على قائمة وسوم محدودة قبل التخزين فيكون آمناً للعرض في الويب والموبايل؛ موبايل يعرضه بـ `@native-html/render` كعروض أصلية. التعديل والحذف من اللوحة عبر أيقونات، والوحدات قابلة للطيّ.
- تسليم التكليف يُنشأ أو يُحدَّث عبر `POST /library/lessons/:id/submissions` (نص و/أو ملف)، ويقتصر على تسليم واحد لكل طالب لكل تكليف بفهرس فريد `(lessonId, studentId)`. الملفات تُخزَّن في `MEDIA_DIR` بمفاتيح UUID ولا تُقدَّم عبر `/media/:key` العام؛ تنزيلها يتم عبر `GET /library/submissions/:id/file` بعد التحقق من الملكية أو صلاحية المعلم والترخيص. التقييم عبر `PATCH /library/submissions/:id/grade` مقيد بـ `maxPoints`، ولا تُكشف مفاتيح التخزين في أي استجابة.
- يُرفع فيديو الدرس من اللوحة عبر مربع سحب ملفات أو يُربط برابط خارجي `http(s)`؛ لا يوجد حقل لإدخال `videoKey` الخام. الرفع يمرّ عبر `POST /library/lessons/:id/video` (بعد إنشاء الدرس) فيُخزَّن في `MEDIA_DIR` بمفتاح UUID عشوائي مع امتداد الفيديو. الامتدادات المسموحة والحجم الأقصى مُقيَّدة على السيرفر، ويُنظَّف الملف المرفوع إن فشل ربطه بالدرس.
- `GET /media/:key` نقطة عامة لأن عنصر الفيديو لا يستطيع إرسال ترويسة المصادقة؛ المفاتيح غير قابلة للتخمين، والصيغة تمنع اختراق المسارات. الروابط الخارجية تُمرَّر مباشرة، وأسماء ملفات تسجيل Agora تُبقى داخلية.
- مشغّل Video.js موحّد في الويب الإداري ونسخة الموبايل على الويب: HLS عبر `hls.js`، وبقية الصيغ عبر عنصر الفيديو الأصلي. على أجهزة الموبايل يُفتح الفيديو المسجَّل في مشغّل الجهاز بينما يبقى Agora RTC للجلسات المباشرة.
- الطلاب يرون الدورات `PUBLISHED` فقط، ومدير المنصة يرى كل الحالات. `GET /library/courses/:id` يمنع الوصول لمحتوى الدورة إن لم تكن المدرسة تملك ترخيصاً ACTIVE وغير منتهي، أو إذا تجاوز عدد الطلاب المعيّنين مقاعد الترخيص، أو إذا لم يكن الطالب معيّناً للدورة. نفس القواعد تطبّقها `GET /billing/access/:courseId` وتصحيح الاختبار. لا توجد فترة سماح.
- تعيينات المدرسة (`Assignment` model) تربط مدرسة + دورة إمّا بصف كامل أو بطالب محدد، وهي منفصلة عن عناصر `ASSIGNMENT` داخل الوحدات. المقاعد المحسوبة هي union للطلاب النشطاء في الصفوف المعيّنة والطلاب المعيّنين مباشرة، بدون تكرار. إضافة تعيين أو إضافة طالب لصف معيّن تتم تحت قفل `pg_advisory_xact_lock` على `(schoolId, courseId)` لمنع تجاوز السعة عند التزامن. إلغاء التعيين يحرّر المقعد فوراً.
- تحققات قاعدة البيانات الإضافية (شكل الهدف، عدم التكرار، نفس المدرسة، وربط المستخدمين) جاهزة في migration منفصلة ولم تُطبَّق على أي قاعدة محمية؛ هي طبقة دفاع إضافية ولا يعتمد عليها المنطق البرمجي.
- مدير المدرسة والمعلم لا يحتاجان تعييناً شخصياً، لكنهما يخضعان لشرط الترخيص النشط والسعة؛ مدير المنصة يتجاوز القيود.
- إجابات الاختبار تُرسل إلى `POST /library/lessons/:id/quiz/submit` فيُصحَّحها السيرفر ويعيد النتيجة فقط؛ الإجابة الصحيحة (`correctIndex`) لا تُرسل للعميل في بيانات الدورة. تنطبق نفس قواعد الترخيص والمقاعد والتعيين على فتح عنصر `QUIZ` أو `ASSIGNMENT` وتسليمه.

## اللايف (Agora)

- عند إنشاء المدرسة يُحدَّد نمط التسليم: `PLATFORM_ONLY` أو `SCHOOL_ONLY` أو `BOTH`.
- لكل جلسة `deliverySource` (`PLATFORM` أو `SCHOOL`)، ويجوز لمدير المنصة أو أدمن المدرسة كسر النمط الافتراضي عبر `deliveryException = true`.
- الموعد `scheduledAt` حقل تاريخ ووقت مخزَّن على `LiveSession` ويُستخدم مباشرة في جدول الجلسات: تقويم شهري RTL في لوحة الإدارة (شبكة 6 أسابيع، عدد الجلسات لكل يوم، جدول أعمال اليوم المختار، وقائمتا القادم/السابق) وجدول أسبوعي في الموبايل مع الأيام القابلة للاختيار والجلسات مرتّبة حسب الوقت. الواجهتان تستخدمان نفس بيانات `GET /live/sessions` وتعرضان أرقاماً لاتينية `0123456789` وأسماء أشهر وأيام عربية؛ لا توجد حقول إدخال يدوية للمعرّفات أو التوكنات.
- مصدر `PLATFORM` يتطلب محاضراً بصلاحية `PLATFORM_INSTRUCTOR` (أو مدير المنصة). مصدر `SCHOOL` يتطلب عضوية نشطة بصلاحية `SCHOOL_TEACHER` أو `SCHOOL_ADMIN` في تلك المدرسة.
- لوحة الإدارة لا تعرض حقل معرّف محاضر يدوياً: مفتاح تبديل يختار بين «مدرسو المنصة» (خيارات من `GET /live/instructors`) و«معلمو المدرسة» (خيارات من `GET /schools/:schoolId/members`)، ويظهر حقل الاختيار المناسب فقط. تغيير المصدر أو المدرسة يُفرغ الاختيار السابق لتفادي إرسال معرّف من مصدر آخر.
- إنشاء الجلسة يتطلب ترخيصاً فعّالاً للدورة في المدرسة (مدير المنصة مستثنى)، وإصدار توكن الدخول يخضع لنفس بوابة `evaluateCourseAccess` المستخدمة في محتوى الدورة: ترخيص نشط + سعة متاحة للجميع، وتعيين صالح للطلاب فقط، مع تجاوز كامل لمدير المنصة.
- توكنات RTC تُنشأ على السيرفر فقط بمكتبة `agora-token` (إصدار `007`)؛ بيانات اعتماد Agora لا تصل للعميل أبداً. لا يسمح لأي واجهة بإدخال أو لصق التوكن أو الـ uid أو معرّف القناة أو App ID يدوياً؛ العميل يجلب التوكن من الخادم ويستخدمه داخلياً مع تجديد تلقائي قبل انتهائه، ولا يعرضه للمستخدم.
  - `uid` رقمي مشتق من معرّف المستخدم (UUID) بشكل حتمي.
  - المحاضر المُسند فقط يحصل على `PUBLISHER`، وكل من عداه `SUBSCRIBER`.
  - الانتهاء يُمرَّر كـ Unix timestamp مطلق (`now + AGORA_TOKEN_TTL`).
  - سجلّات HTTP تُخفِي ترويسات `Authorization` و`Cookie` وتوقيع webhook؛ لا تُطبع أي قيم حساسة في السجلات.
- قناة الجلسة `agoraChannel` فريدة وتُنشأ تلقائياً.
- مشاهدة الجلسة على الويب تمرّ عبر `GET /live/sessions/:id/playback`: السيرفر يتحقق من الصلاحية، ثم يستبدل `{channel}` أو `{recordingKey}` في قوالب الـ CDN ويُعيد رابطاً ومعلومات النوع فقط. لا تُرسَل القناة أو مفتاح التسجيل أو التوكن إلى المشغّل، ولا تُضبط القوالب إلا في `server/.env`. غياب القالب يعيد `url: null` وتظهر رسالة عربية بدل رابط فارغ.
- Cloud Recording:
  - `POST /live/recordings/callback` عام (بدون JWT)، لكنه يتحقق من HMAC-SHA256 على **البايتات الخام** للجسم باستخدام `AGORA_RECORDING_CALLBACK_SECRET` (يقبل base64 أو hex).
  - `LiveRecordingEvent` يمنع تكرار معالجة نفس الحدث (idempotency).
  - عند اكتمال التسجيل يُنشأ درس من نوع `LIVE_RECORDING` داخل وحدة `تسجيلات الللايف`، ويُحدَّث `LiveSession.recordingKey`.
  - بدء/إيقاف/استعلام التسجيل متاح من الخادم عبر `POST /live/sessions/:id/recording/start` و`stop` و`GET .../status`؛ يستدعي Agora Cloud Recording REST ويحفظ `resourceId/sid` في `LiveRecordingEvent`.
  - التسجيل تلقائي لكل الجلسات: `POST /live/sessions/:id/start` يستدعي بدء التسجيل، و`POST /live/sessions/:id/end` يوقف أي تسجيل نشط. تُعاد نتيجة التشغيل في حقل `recording` ضمن الاستجابة (`started` | `already_active` | `stopped` | `already_stopped` | `no_recording` | `skipped` | `failed`). يُخزَّن وسم التحكم `recording:control:<sessionId>` في `LiveRecordingEvent`، وأي فشل من Agora يُسجَّل ولا يُفشل بدء الجلسة أو إنهاءها. أزرار البدء/الإيقاف اليدوية تبقى كحل طوارئ.
  - التسجيل التلقائي يتطلب `AGORA_RECORDING_CALLBACK_URL` عاماً يمكن لـ Agora الوصول إليه؛ غيابه يُنتج `skipped` مع سبب واضح بدلاً من تعطيل الجلسة.
  - دمج SDK الأصلي `react-native-agora` وتهيئة `expo-dev-client` وEAS أصبحا في المستودع؛ الموبايل ينضم تلقائياً بالتوكن القادم من السيرفر مع تجديد تلقائي، ولا توجد حقول لإدخال أو نسخ أي توكن أو معرّف.
  - **المتبقي خارج هذا المستودع**: تهيئة مزوّد التخزين الفعلي في `AGORA_RECORDING_STORAGE_CONFIG`، وبيانات Cloud Recording Customer ID/Secret، ومعرّف مشروع EAS وبيانات التوقيع، وتشغيل بناء EAS وتثبيته على الجهاز. الواجهة توضح الحالة ولا تعرض بيانات الاعتماد الخام.

## البيئة والتشغيل

```bash
# قاعدة البيانات
docker compose -f infra/docker-compose.yml up -d

# السيرفر
cd server
cp .env.example .env
npm install
# لا تشغّل migrations على قاعدة alif ولا على حجم infra_postgres_data.
# استخدم مثيل Postgres منفصل بحجم مستقل، وحدّد المتغيرات في بيئة الأمر فقط:
DATABASE_URL=postgres://.../alif_platform npx prisma migrate deploy
DATABASE_URL=postgres://.../alif_platform_test npx prisma migrate deploy
npx prisma generate
npm run prisma:seed             # ينشئ owner@alif.local / ChangeMe123!
npm run dev                     # http://localhost:4000/api/v1

# اللوحات
cd admin-web && npm install && npm run dev   # http://localhost:5173
cd mobile && npm install && npx expo start   # http://localhost:19006
```

متغيرات الأهمية:

| المتغير | الغرض |
| --- | --- |
| `DATABASE_URL` | مستخدم `alif` للـ migrations فقط |
| `APP_DATABASE_URL` | مستخدم `alif_app` غير superuser للتطبيق (RLS) |
| `JWT_ACCESS_SECRET` / `JWT_REFRESH_SECRET` | توقيع التوكنات |
| `CORS_ORIGIN` | مصادر اللوحتين (`http://localhost:5173,http://localhost:19006`) مفصولة بفواصل |
| `BANK_ACCOUNT_REF` | الحساب الظاهر في الفاتورة |
| `MEDIA_DIR` | مجلد فيديوهات الدروس المرفوعة (افتراضي `uploads`)؛ يُفضَّل مجلد مثبَّت في الإنتاج |
| `MEDIA_MAX_UPLOAD_MB` | الحد الأقصى لحجم رفع الفيديو بالميجابايت (افتراضي 500) |
| `AGORA_APP_ID` / `AGORA_APP_CERTIFICATE` | بيانات Agora الحقيقية (تُضبط محلياً في `.env` ولا تُلتزم في المستودع) |
| `AGORA_TOKEN_TTL` | عمر توكن الغرفة بالثواني |
| `AGORA_RECORDING_CALLBACK_SECRET` | سر توقيع webhook التسجيل |
| `AGORA_RECORDING_CUSTOMER_ID` / `AGORA_RECORDING_CUSTOMER_SECRET` | بيانات Cloud Recording REST (placeholders افتراضياً) |
| `AGORA_RECORDING_STORAGE_CONFIG` | كائن JSON الخاص بمزوّد التخزين؛ لا يُستخدم فعلياً بدون إعدادات حقيقية |
| `AGORA_RECORDING_CALLBACK_URL` | اختياري؛ عنوان HTTPS عام يتجاوز العنوان المستنتج من الطلب (مهم خلف بروكسي) |
| `AGORA_RECORDING_REGION` | اختياري؛ مضيف REST إقليمي بدلاً من `api.agora.io` |
| `LIVE_PLAYBACK_URL_TEMPLATE` | اختياري؛ قالب HLS عام للبث الحي، مع `{channel}` كعنصر نائب |
| `LIVE_RECORDING_PLAYBACK_URL_TEMPLATE` | اختياري؛ قالب تسجيل عام، مع `{recordingKey}` كعنصر نائب |

> ملاحظة على Windows: أوقف أي عملية تستخدم المنفذ 4000 قبل `npx prisma generate` لتفادي قفل `query_engine-windows.dll`.

## الاختبارات

`npm test` داخل `server/` يشغّل Vitest على `alif_platform_test` ويغطي:
- المصادقة وعزل المستأجرين ( tenant isolation ).
- الحسابات المالية وتوليد PDF.
- المدارس والمكتبة والفوترة.
- جلسات اللايف: نمط التسليم والاستثناء، أدوار المحاضرين، الترخيص، توقيع الـ webhook وتوليد درس التسجيل مرة واحدة، والتسجيل التلقائي عند بدء/إنهاء الجلسة مع بقاء التحكم اليدوي.
