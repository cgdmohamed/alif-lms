# معمارية منصة ألف

## نظرة عامة

منصة تعليمية متعددة المستأجرين (Multi-tenant). مدير المنصة يملك مكتبة الدورات وينشئ المدارس والعروض والفواتير. كل مدرسة تستقبل الطلاب والمعلمين وتحصل على تراخيص دورات. الطلاب يشاهدون الدروس ويؤدون الاختبارات داخل نطاق مدرستهم، والمدرسون يقدّمون لقاءات عبر LiveKit مستضاف ذاتياً.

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
| `server/` | API مبني بـ Node + Express + TypeScript + Prisma، ويحتوي وحدات المصادقة والمدارس والمكتبة والفوترة والأعضاء واللقاءات، إضافةً إلى تخزين الوسائط المحلي ونقطة `/media/:key` العامة |
| `admin-web/` | لوحة ويب خفيفة (Vite + React + TypeScript) باتجاه RTL مع مشغّل Video.js قابل لإعادة الاستخدام |
| `mobile/` | تطبيق Expo / React Native باتجاه RTL للطلاب والمدرسين؛ نسخة الويب تستخدم Video.js والأجهزة تستخدم عميل LiveKit الأصلي داخل EAS development build (لا Expo Go) |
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
- سياسات RLS في `prisma/migrations/*` تقصر الصفوف على المدرسة الحالية أو على مدير المنصة. اللقاءات المشتركة تسمح بقراءة إضافية عبر عمود `LiveSession.visibleSchoolIds` (سياسة `live_shared_read`).
- `LiveAttendance` يسجّل حضور الطلاب الفعلي: مفتاح فريد `(sessionId, studentId)` يمنع التكرار، و`joinedAt`/`lastSeenAt`/`leftAt` تُحدَّث من طلبات التوكن ومن نقطة المغادرة. الصفوف محمية بـ RLS بنفس نمط بقية جداول المدرسة.
- ملفات 360 تُبنى باستعلامات `withDb` فقط، فتخضع لنفس حدود RLS؛ لا تُقرأ من قاعدة خارج سياق المستخدم.
- العمليات ذات الصلاحية الخاصة (إنشاء مدرسة، إصدار فاتورة، تسجيل دفعة، ...) تستخدم `withSystem` وهي محمية في طبقة المسارات بـ `requirePlatformOwner` أو `requireSchoolAdminOrPlatform` (إضافة/استيراد أعضاء المدرسة) أو فحص صلاحية صريح في خدمة اللقاءات.

## المصادقة

- `POST /auth/login` (إيميل/كلمة مرور) للأدمن والموظفين فقط، ويُعيد `accessToken` (JWT قصير، افتراضياً 15 دقيقة) و`refreshToken` (7 أيام) وملخص المستخدم. أي مستخدم لديه عضوية `STUDENT` يُرفض هنا.
- `POST /auth/student-login` للطلاب فقط: `{ "code": "ALF-XXXX-XXXX" }`. الرمز يُخزَّن كنص عادي في `SchoolMembership.studentCode` ليتمكن الموظفون من قراءته ومشاركته، ويُطبَّع إلى `ALF-XXXX-XXXX` عند الإدخال. الإيميل يبقى معلومة ثانوية للمراسلة فقط.
- كلمات مرور الموظفين تُخزَّن كـ bcrypt hash. الـ refresh token يُخزَّن كـ hash في قاعدة البيانات ويمكن إلغاؤه (`/auth/logout`). الطلاب لا يملكون كلمة مرور صالحة للدخول؛ حقل `passwordHash` لديهمplaceholder غير مستخدم.
- توكن الوصول يحمل `userId` و`globalRole` وربما `schoolId`/`schoolRole` (أول عضوية نشطة، أو المدرسة المطلوبة في طلب الدخول) و`sessionId` صف `RefreshToken` التي أصدرته. يتحقق `requireAuth` من نشاط هذه الجلسة في كل طلب، فتُرفض الجلسات المُلغاة فوراً؛ التوكنات القديمة التي لا تحمل `sessionId` تبقى متوافقة مع الإصدارات السابقة.
- صفحة «حسابي» في لوحة الإدارة عرض تفصيلي يُفتح من زر المستخدم في الترويسة، وليس تبويباً جديداً في القائمة الخماسية. تعتمد على `GET /auth/profile` و`PATCH /auth/profile/email` و`POST /auth/profile/password` و`POST /auth/profile/sessions/revoke` و`POST /auth/profile/sessions/revoke-others`.
- الجلسات المفتوحة هي صفوف `RefreshToken` غير المُلغاة وغير المنتهية؛ لا تُخزَّن توكنات خام في الواجهة ولا تُعرض تجزئة التوكن. تغيير الإيميل أو كلمة المرور يتطلب كلمة المرور الحالية ويُبقي الجلسة الحالية مفتوحة بينما يُلغي بقية الجلسات. يُمنع إنهاء الجلسة الحالية من داخل الصفحة ويتم ذلك عبر زر «خروج».
- يُسجَّل لكل دخول ناجح حدث `USER_LOGGED_IN` في `AuditLog` مع الطريقة (`PASSWORD` أو `STUDENT_CODE`) وعنوان IP ووكيل المستخدم، وتقرأه صفحة الحساب كسجل دخول. تغييرات الإيميل وكلمة المرور وإنهاء الجلسات تُسجَّل أيضاً. لم تُضف جداول أو ترحيلات جديدة لهذه الميزة؛ استُخدمت البنية الحالية.
- الأدوار:
  - `PLATFORM_OWNER`: مدير المنصة، يملك المكتبة والفوترة وكل المدارس.
  - `PLATFORM_INSTRUCTOR`: مدرس على مستوى المنصة، قد يقدّم لقاءات مصدرها `PLATFORM`.
  - `SCHOOL_ADMIN` / `SCHOOL_TEACHER` / `STUDENT`: أدوار داخل المدرسة.
- ملفات 360: الطالب يرى ملفه عبر `/profiles/me`، وأدمن المدرسة ومعلموها يرون ملفات الطلاب عبر `/schools/:schoolId/profiles/students/:membershipId` (قراءة فقط)، وملف المدرسة الكامل `/schools/:schoolId/profiles/school` لأدمن المدرسة ومدير المنصة فقط. صفحات 360 في لوحة الإدارة ليست روابط في القائمة الجانبية بل عروض تفصيلية تُفتح من صفوف الأعضاء والمدارس مع زر رجوع؛ مدرسو المنصة بلا سياق مدرسة لا يصلون إليها.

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
- نوع العنصر في `Lesson.kind`: `LESSON` أو `QUIZ` أو `ASSIGNMENT`. أمّا `Lesson.type` فإمّا `VIDEO` أو `TEXT` أو `LIVE_RECORDING`؛ درس `TEXT` يعرض محرّر نصوص فقط بلا حقول فيديو، وتسجيلات `LIVE_RECORDING` تُنشأ تلقائياً وترتبط باللقاء عبر `liveSessionId`. عنصر `QUIZ` مجموعة أسئلة من `Question`، وعنصر `ASSIGNMENT` يحمل `instructions` و`dueAt` و`submissionType` و`maxPoints` و`timeLimitMinutes`.
- لكل عنصر محتوى نصي منسَّق اختياري في العمود `Lesson.content` (`Text`)، وتعليمات التكليف في `Lesson.instructions` (`Text`). محرّر Tiptap عربي RTL في لوحة الإدارة (عريض/مائل/تحته خط/عناوين/قوائم/اقتباس/روابط) يُنتج HTML، والخادم ينظّفه بـ `sanitize-html` على قائمة وسوم محدودة قبل التخزين فيكون آمناً للعرض في الويب والموبايل؛ موبايل يعرضه بـ `@native-html/render` كعروض أصلية. التعديل والحذف من اللوحة عبر أيقونات، والوحدات قابلة للطيّ.
- تسليم التكليف يُنشأ أو يُحدَّث عبر `POST /library/lessons/:id/submissions` (نص و/أو ملف)، ويقتصر على تسليم واحد لكل طالب لكل تكليف بفهرس فريد `(lessonId, studentId)`. الملفات تُخزَّن في `MEDIA_DIR` بمفاتيح UUID ولا تُقدَّم عبر `/media/:key` العام؛ تنزيلها يتم عبر `GET /library/submissions/:id/file` بعد التحقق من الملكية أو صلاحية المعلم والترخيص. التقييم عبر `PATCH /library/submissions/:id/grade` مقيد بـ `maxPoints`، ولا تُكشف مفاتيح التخزين في أي استجابة.
- يُرفع فيديو الدرس من اللوحة عبر مربع سحب ملفات أو يُربط برابط خارجي `http(s)`؛ لا يوجد حقل لإدخال `videoKey` الخام. الرفع يمرّ عبر `POST /library/lessons/:id/video` (بعد إنشاء الدرس) فيُخزَّن في `MEDIA_DIR` بمفتاح UUID عشوائي مع امتداد الفيديو. الامتدادات المسموحة والحجم الأقصى مُقيَّدة على السيرفر، ويُنظَّف الملف المرفوع إن فشل ربطه بالدرس.
- كل استجابة درس تُطبّق `toPublicLesson`: يُحذف `videoKey` ويُضاف `videoUrl` الآمن (رابط خارجي أو `/media/:key`) مع بيانات `attachments` التي لا تحوي `fileKey`. `POST /library/lessons/:id/video` يرفض حقول الفيديو لدرس `TEXT` ولعناصر `QUIZ`/`ASSIGNMENT`.
- مرفقات الدروس العادية تُخزَّن في `MEDIA_DIR` بمفاتيح UUID عبر نموذج `LessonAttachment` مع RLS `library_read` / `library_write`. الرفع والحذف لمدير المنصة فقط، والقائمة والتنزيل يخضعان لنفس بوابة النشر والترخيص والمقاعد والتعيين. التنزيل يمرّ عبر `GET /library/attachments/:id/file` المصادَّق عليه، فلا يظهر مفتاح التخزين في URL أو الاستجابة؛ الموبايل يحفظ الملف في ذاكرة التطبيق ويعرضه عبر عارض النظام.
- `GET /media/:key` نقطة عامة لأن عنصر الفيديو لا يستطيع إرسال ترويسة المصادقة؛ المفاتيح غير قابلة للتخمين، والصيغة تمنع اختراق المسارات. الروابط الخارجية تُمرَّر مباشرة، وأسماء ملفات تسجيل Egress تُبقى داخلية.
- مشغّل Video.js موحّد في الويب الإداري ونسخة الموبايل على الويب: HLS عبر `hls.js`، وبقية الصيغ عبر عنصر الفيديو الأصلي. على أجهزة الموبايل يُفتح الفيديو المسجَّل في مشغّل الجهاز بينما يبقى LiveKit للقاءات المباشرة.
- الطلاب يرون الدورات `PUBLISHED` فقط، ومدير المنصة يرى كل الحالات. `GET /library/courses/:id` يمنع الوصول لمحتوى الدورة إن لم تكن المدرسة تملك ترخيصاً ACTIVE وغير منتهي، أو إذا تجاوز عدد الطلاب المعيّنين مقاعد الترخيص، أو إذا لم يكن الطالب معيّناً للدورة. نفس القواعد تطبّقها `GET /billing/access/:courseId` وتصحيح الاختبار. لا توجد فترة سماح.
- تعيينات المدرسة (`Assignment` model) تربط مدرسة + دورة إمّا بصف كامل أو بطالب محدد، وهي منفصلة عن عناصر `ASSIGNMENT` داخل الوحدات. المقاعد المحسوبة هي union للطلاب النشطاء في الصفوف المعيّنة والطلاب المعيّنين مباشرة، بدون تكرار. إضافة تعيين أو إضافة طالب لصف معيّن تتم تحت قفل `pg_advisory_xact_lock` على `(schoolId, courseId)` لمنع تجاوز السعة عند التزامن. إلغاء التعيين يحرّر المقعد فوراً.
- تحققات قاعدة البيانات الإضافية (شكل الهدف، عدم التكرار، نفس المدرسة، وربط المستخدمين) جاهزة في migration منفصلة ولم تُطبَّق على أي قاعدة محمية؛ هي طبقة دفاع إضافية ولا يعتمد عليها المنطق البرمجي.
- مدير المدرسة والمعلم لا يحتاجان تعييناً شخصياً، لكنهما يخضعان لشرط الترخيص النشط والسعة؛ مدير المنصة يتجاوز القيود.
- إجابات الاختبار تُرسل إلى `POST /library/lessons/:id/quiz/submit` فيُصحَّحها السيرفر ويعيد النتيجة فقط؛ الإجابة الصحيحة (`correctIndex`) لا تُرسل للعميل في بيانات الدورة. تنطبق نفس قواعد الترخيص والمقاعد والتعيين على فتح عنصر `QUIZ` أو `ASSIGNMENT` وتسليمه.

## اللقاءات (LiveKit مستضاف ذاتياً)

- عند إنشاء المدرسة يُحدَّد نمط التسليم: `PLATFORM_ONLY` أو `SCHOOL_ONLY` أو `BOTH`.
- لكل لقاء `deliverySource` (`PLATFORM` أو `SCHOOL`)، ويجوز لمدير المنصة أو أدمن المدرسة كسر النمط الافتراضي عبر `deliveryException = true`.
- الموعد `scheduledAt` حقل تاريخ ووقت مخزَّن على `LiveSession` ويُستخدم مباشرة في جدول اللقاءات: تقويم شهري RTL في لوحة الإدارة (شبكة 6 أسابيع، عدد اللقاءات لكل يوم، جدول أعمال اليوم المختار، وقائمتا القادم/السابق) وجدول أسبوعي في الموبايل مع الأيام القابلة للاختيار واللقاءات مرتّبة حسب الوقت. الواجهتان تستخدمان نفس بيانات `GET /live/sessions` وتعرضان أرقاماً لاتينية `0123456789` وأسماء أشهر وأيام عربية؛ لا توجد حقول إدخال يدوية للمعرّفات أو التوكنات.
- مصدر `PLATFORM` يتطلب محاضراً بصلاحية `PLATFORM_INSTRUCTOR` (أو مدير المنصة). مصدر `SCHOOL` يتطلب عضوية نشطة بصلاحية `SCHOOL_TEACHER` أو `SCHOOL_ADMIN` في تلك المدرسة.
- لوحة الإدارة لا تعرض حقل معرّف محاضر يدوياً: مفتاح تبديل يختار بين «مدرسو المنصة» (خيارات من `GET /live/instructors`) و«معلمو المدرسة» (خيارات من `GET /schools/:schoolId/members`)، ويظهر حقل الاختيار المناسب فقط. تغيير المصدر أو المدرسة يُفرغ الاختيار السابق لتفادي إرسال معرّف من مصدر آخر.
- إنشاء اللقاء يتطلب ترخيصاً فعّالاً للدورة في المدرسة (مدير المنصة مستثنى)، وإصدار توكن الدخول يخضع لنفس بوابة `evaluateCourseAccess` المستخدمة في محتوى الدورة: ترخيص نشط + سعة متاحة للجميع، وتعيين صالح للطلاب فقط، مع تجاوز كامل لمدير المنصة.
- لكل جلسة `roomName` فريد بصيغة `alif-<عشوائي>` تُنشأ تلقائياً. هوية المشارك `alif:<sessionId>:<userId>:<deviceId>`؛ أي أن لكل جهاز مستخدم مشاركاً مستقلاً، ولا يُثق بأي هوية يرسلها العميل.
- توكنات الغرفة تُوقَّع على السيرفر فقط بـ `livekit-server-sdk`؛ `LIVEKIT_API_KEY` و`LIVEKIT_API_SECRET` و`LIVEKIT_WEBHOOK_SECRET` لا تصل إلى أي واجهة. استجابة التوكن تحمل الحقول الآمنة فقط: `serverUrl` و`token` و`expiresAt` و`role` و`participantRole` و`canPublish` و`canSubscribe` و`credentialsConfigured`. لا حقول لإدخال أو لصق توكن أو معرّف يدوياً.
  - TTL الافتراضي 600 ثانية (`LIVEKIT_TOKEN_TTL`)؛ العميل يجدّد التوكن ويعيد الاتصال قبل `expiresAt` ولا يعرضه للمستخدم.
  - صلاحيات صريحة في التوكن: `roomJoin: true`، `canPublish`، `canSubscribe: true`، `canPublishData: false`، `canUpdateOwnMetadata: false`. الأسئلة والأيدي والإشراف تمر عبر REST/قاعدة البيانات، لا عبر قنوات بيانات LiveKit.
  - المضيف/المحاضر المُسند (ومدير المنصة إذا كان هو المحاضر المُسند) ينشر المايك والكاميرا؛ طاقم المدرسة (`COHOST`) والطلاب (`LEARNER`) يشتركون فقط.
  - سجلّات HTTP تُخفِي ترويسات `Authorization` و`Cookie` وتوقيع webhook؛ لا تُطبع أي قيم حساسة في السجلات.
- قراءات الجلسات تمر عبر `withDb` مع سياق `AuthContext` فتخضع لـ RLS، بينما الكتابات الموثوقة بعد التحقق (الحالة، الحضور، أحداث التسجيل، الإشراف) تمر عبر `withSystem`. إزالة مشارك تمنع تجديد توكنه وكل تفاعلاته، وتفصل كل أجهزته المطابقة للهوية أو سمة `userId` في الغرفة.
- كل استجابة لقاء تمرّ عبر `toPublicLiveSession`: تُحذف `roomName` و`recordingKey` ويُضاف `hasRecording`. مشاهدة اللقاء على الويب تمرّ عبر `GET /live/sessions/:id/playback`: السيرفر يتحقق من الصلاحية، ثم يستبدل `{roomName}` أو `{recordingKey}` في قوالب الـ CDN ويُعيد رابطاً ومعلومات النوع فقط. لا يُرسَل اسم الغرفة أو مفتاح التسجيل أو التوكن إلى المشغّل، ولا تُضبط القوالب إلا في `server/.env`. غياب القالب يعيد `url: null` وتظهر رسالة عربية بدل رابط فارغ.
- تفاصيل الدورة في الموبايل تجلب لقاءات الدورة من `GET /live/sessions?courseId=`: عدّاد تنازلي للقادمة، زر انضمام للجاري يمرّ عبر نقطة التوكن، وسجل تسجيلات منتهية يعرض التاريخ وزر تشغيل يطلب المصدر من `/playback`. لا تُنشأ لقاءات وهمية داخل الوحدات.
- التسجيل والتفاعل:
  - خادم LiveKit يحتاج Redis مشتركاً مع عامل **Egress منفصل**؛ السيرفر يستدعي Egress لبدء/إيقاف تسجيل الغرفة وإنتاج MP4 في `EGRESS_S3_BUCKET` / `EGRESS_S3_REGION`. دور IAM على العامل مُفضَّل في الإنتاج؛ مفاتيح `EGRESS_S3_ACCESS_KEY` / `EGRESS_S3_SECRET_ACCESS_KEY` للتطوير المحلي فقط.
  - `POST /api/v1/live/recordings/webhook` نقطة عامة مسجّلة في LiveKit. تتحقق من التوقيع على **البايتات الخام** للجسم عبر ترويسة `Authorization` (SHA-256/JWT) باستخدام `LIVEKIT_WEBHOOK_SECRET` أو `LIVEKIT_API_SECRET`. أحداث Egress و`participant_joined`/`participant_left` تُعالج بمفتاح `sha256` مخزَّن في `LiveRecordingEvent` لمنع التكرار. لا توجد نقطة `GET` للتحقق من الـ webhook.
  - حالة التحكم في `LiveRecordingEvent` بالمفتاح `recording:control:<sessionId>` تحمل الآن `schemaVersion: 2` و`phase` و`generation` و`segments`. الإيقاف المؤقت يُنهي مقطع Egress ويحفظ مفتاحه، والاستئناف يضيف مقطعاً جديداً، والإيقاف النهائي يضع `FINALIZING`. بعد وصول webhooks نهائية لكل المقاطع يُدمج السيرفر المقاطع بffmpeg في ملف واحد ويُنشأ/يُحدَّث درس `LIVE_RECORDING` واحداً داخل وحدة `تسجيلات اللقاءات`، مع ضبط `LiveSession.recordingKey` وربط الدرس عبر `Lesson.liveSessionId`؛ التشغيل عبر `/playback` دون كشف اسم الملف. الصفوف القديمة تبقى متوافقة وتُقرأ كحالة نهائية بمقطع واحد.
  - بدء/إيقاف مؤقت/استئناف/إيقاف نهائي/استعلام متاح عبر `POST /live/sessions/:id/recording/start` و`pause` و`resume` و`stop` و`GET .../status`؛ كل انتقال متكرر دون تأثير مزدوج، و`stop` يُعيد قبل اكتمال الدمج ثم يُكملها الـ webhook في الخلفية.
  - التسجيل تلقائي لكل اللقاءات: `POST /live/sessions/:id/start` يستدعي بدء Egress، و`POST /live/sessions/:id/end` يوقف أي تسجيل نشط ويبدأ الدمج حتى لو كان موقفاً مؤقتاً. تُعاد نتيجة التشغيل في حقل `recording` (`started` | `already_active` | `stopped` | `already_stopped` | `no_recording` | `skipped` | `failed`)؛ أي فشل Egress يُسجَّل ولا يُفشل بدء اللقاء أو إنهاءه. أزرار البدء/الإيقاف المؤقت/الاستئناف/الإيقاف النهائي تبقى في استوديو المحاضر.
  - الأسئلة والأيدي المرفوعة والتدقيق والملخص تُخزَّن في قاعدة البيانات وتُقرأ عبر REST (استطلاع في العميل)؛ `canPublishData: false` يمنع استخدام قنوات بيانات LiveKit لهذا الغرض.
  - على الويب ينضم التطبيق بعميل LiveKit web بالتوكن نفسه (بث/مشاهدة حسب الدور) مع تجديد تلقائي؛ يبقى رابط `playback` بديلاً عند تعذر الانضمام. على الجهاز يُستخدم عميل LiveKit الأصلي داخل EAS development build؛ Expo Go غير مدعوم. لا تُعرض أي بيانات اعتماد خام.
  - **تسهيلات التطوير المحلي فقط**: عندما يعمل السيرفر بـ `NODE_ENV=development` تُخفَّف قواعد ظهور اللقاءات وحالتها ونمط التسليم/المصدر. بوابة الترخيص والمقاعد والتعيين تبقى سارية، ولا تُطبَّق أي تسهيلات في `test` أو `production`.
  - **اختبار تكاملي فعلي اختياري**: `npm run test:livekit:preflight` ثم `ALIF_LIVEKIT_E2E=1 npm run test:livekit` من مجلد `server`؛ التفاصيل والشروط في `docs/LIVEKIT_TESTING.md`. لا يدخل هذا الاختبار في `npm test`، ولا يستخدم network mocks.
  - **المتبقي خارج هذا المستودع**: نشر خادم LiveKit وRedis وعامل Egress، وضبط S3/CDN، ومعرّف مشروع EAS وبيانات التوقيع، وتشغيل بناء EAS وتثبيته على الجهاز. السبورة ليست نظاماً تعاونياً: Excalidraw مدمج في استوديو المحاضر، وcanvas مخصّص يُلتقط بـ `captureStream()` ويُنشر كمسار `ScreenShare` على الغرفة نفسها، فيصل للمتعلمين وEgress كأي مسار فيديو آخر.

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
| `VITE_WHITEBOARD_FPS` (عميل) | معدل التقاط سبورة الاستوديو، بين 10 و15 (الافتراضي 15)؛ تُرسَم المشاهد الثابتة بدقة 1920×1080 |
| `BANK_ACCOUNT_REF` | الحساب الظاهر في الفاتورة |
| `MEDIA_DIR` | مجلد فيديوهات الدروس المرفوعة (افتراضي `uploads`)؛ يُفضَّل مجلد مثبَّت في الإنتاج |
| `MEDIA_MAX_UPLOAD_MB` | الحد الأقصى لحجم رفع الفيديو بالميجابايت (افتراضي 500) |
| `LIVEKIT_URL` | عنوان خادم LiveKit العام (`wss://` في الإنتاج، `ws://` محلياً فقط) |
| `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` | بيانات خادم LiveKit؛ تبقى على السيرفر ولا تُلتزم في المستودع |
| `LIVEKIT_WEBHOOK_SECRET` | اختياري؛ للتحقق من توقيع webhook، وإلا يُستخدم `LIVEKIT_API_SECRET` |
| `LIVEKIT_TOKEN_TTL` | عمر توكن الغرفة بالثواني (الافتراضي 600) |
| `LIVEKIT_EGRESS_STATUS_TIMEOUT_MS` / `LIVEKIT_EGRESS_RETRY_AFTER_SECONDS` | مهلة انتظار قبول Egress وقيمة `Retry-After` عند امتلاء السعة |
| `LIVE_EGRESS_RESOLUTION` / `LIVE_EGRESS_FPS` / `LIVE_EGRESS_VIDEO_BITRATE_KBPS` / `LIVE_EGRESS_AUDIO_BITRATE_KBPS` / `LIVE_EGRESS_FORMAT` / `LIVE_EGRESS_LAYOUT` | بروفايل Room Composite؛ الافتراضي `1920x1080` و15 fps و2500 kbps فيديو و128 kbps صوت وMP4 وتخطيط `speaker`، مع التقاط الصوت والصورة ومشاركة الشاشة معاً |
| `LIVE_RECORDING_FFMPEG_PATH` / `LIVE_RECORDING_FFPROBE_PATH` / `LIVE_RECORDING_MERGE_TIMEOUT_MS` / `LIVE_RECORDING_MERGE_DIR` | أدوات وأدق مهلة دمج مقاطع pause/resume في MP4 واحد؛ الافتراضي `ffmpeg` و`ffprobe` و600000 ms ومجلد النظام المؤقت. يجب أن تتوفر الأدوات على الخادم نفسه، مع صلاحية قراءة/كتابة S3 |
| `LIVE_RECORDING_RETENTION_DAYS` | مدة صلاحية التسجيل للمشاهدة (افتراضي 30 يوماً)؛ تطابق سياسة حفظ S3، وبعدها تُنظَّف المراجع من قاعدة البيانات |
| `EGRESS_S3_BUCKET` / `EGRESS_S3_REGION` / `EGRESS_S3_KEY_PREFIX` | وجهة ملفات التسجيل؛ يُفضَّل دور IAM على عامل Egress. اترك `EGRESS_S3_KEY_PREFIX` فارغاً إذا كان `storage.prefix` مضبوطاً في `egress.yaml` حتى لا يتكرر البادئة |
| `EGRESS_S3_ACCESS_KEY` / `EGRESS_S3_SECRET_ACCESS_KEY` | اختياري؛ للتطوير المحلي/مناطق S3 المتوافقة فقط. تُستخدم أيضاً لإصدار روابط تشغيل `S3 Presigned GET` قصيرة الأجل من `/playback` |
| `EGRESS_S3_ENDPOINT` | اختياري؛ نقطة S3 متوافقة بدلاً من AWS S3 |
| `LIVE_PLAYBACK_URL_TEMPLATE` | اختياري؛ قالب HLS/CDN عام للبث الحي، مع `{roomName}` كعنصر نائب |
| `LIVE_RECORDING_PLAYBACK_URL_TEMPLATE` | اختياري؛ قالب تسجيل عام، مع `{recordingKey}` كعنصر نائب |
| `LIVE_PLAYBACK_SIGNING_SECRET` / `LIVE_PLAYBACK_URL_TTL_SECONDS` | سر توقيع HMAC لروابط البث/القوالب وعمر الروابط القصير (افتراضي 3600 ثانية)؛ على الـ CDN التحقق من `expires` و`signature`. تُحدد هذه القيمة أيضاً عمر رابط S3 Presigned |

> ملاحظة على Windows: أوقف أي عملية تستخدم المنفذ 4000 قبل `npx prisma generate` لتفادي قفل `query_engine-windows.dll`.

## الاختبارات

`npm test` داخل `server/` يشغّل Vitest على `alif_platform_test` ويغطي:
- المصادقة وعزل المستأجرين ( tenant isolation )، بما فيها سجل الدخول والجلسات النشطة وتغيير الإيميل/كلمة المرور وإلغاء جلسة أو كل الجلسات الأخرى مع بقاء الجلسة الحالية.
- الحسابات المالية وتوليد PDF.
- المدارس والمكتبة والفوترة.
- ملفات 360: تجميع بيانات الطالب والمدرسة، الصلاحيات لكل دور، عزل المدارس، وإخفاء المفاتيح والتوكنات الخام.
- اللقاءات: نمط التسليم والاستثناء، أدوار المحاضرين، الترخيص، توقيع الـ webhook وتوليد درس التسجيل مرة واحدة، والتسجيل التلقائي عند بدء/إنهاء اللقاء مع بقاء التحكم اليدوي، وتتبّع الحضور عند الانضمام والمغادرة.
- التسجيل: بروفايل Egress ومنع طلبات البدء المكررة، انتقالات start/pause/resume/stop، ترتيب المقاطع وتجاهل webhooks المتأخرة، دمج المقاطع في ملف واحد وإعادة المحاولة عند فشل النسخ التياري، توقيع روابط التشغيل وانتهاؤها، حظر التسجيلات خارج مدة الحفظ، وتنظيف مراجعها يومياً.

الاختبار الفعلي مع خادم LiveKit وعامل Egress اختياري وخارج `npm test`: `npm run test:livekit:preflight` ثم `ALIF_LIVEKIT_E2E=1 npm run test:livekit` من `server/`. التفاصيل في `docs/LIVEKIT_TESTING.md`.
