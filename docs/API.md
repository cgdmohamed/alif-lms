# مرجع API

## الأساسيات

- العنوان: `http://localhost:4000/api/v1`
- الصيغة: JSON (إلا ما ذكر غير ذلك، مثل ملف PDF أو ملفات الفيديو عبر `/media/:key`).
- الاتجاه: واجهات عربية RTL، لكن أسماء الحقول بالإنجليزية.
- المصادقة: أضف الترويسة `Authorization: Bearer <accessToken>` لكل المسارات ما لم يُذكر أنها عامة (منها `POST /live/recordings/webhook` و`GET /media/:key`). الـ webhook العام يستخدم ترويسة `Authorization` الخاصة بتوقيع LiveKit، لا توكن جلسة المستخدم.
- الأخطاء بصيغة موحّدة:

```json
{ "error": { "code": "FORBIDDEN", "message": "لا توجد صلاحية", "details": null } }
```

- رموز شائعة: `BAD_REQUEST` (400)، `UNAUTHORIZED` (401)، `FORBIDDEN` (403)، `NOT_FOUND` (404)، `CONFLICT` (409)، `INTERNAL_ERROR` (500).
- المبالغ دائماً بالهللات كعدد صحيح: `1000` = `10.00 ر.س`.
- التواريخ بصيغة ISO-8601.

### الأدوار والصلاحيات

| الدور | الصلاحية |
| --- | --- |
| `PLATFORM_OWNER` | كل شيء: المدارس، المكتبة، العروض، الفواتير، الدفعات، اللقاءات، وإدارة الفريق |
| `PLATFORM_OPERATIONS` | إدارة الفريق (`STAFF_*`) وإدارة المدارس (`SCHOOL_MANAGE`: القائمة والتفاصيل وملف المدرسة وتغيير الحالة وتبديل المدير الأساسي)؛ لا يمنح `FINANCE_MANAGE` ولا تجاوز RLS ولا صلاحيات مدير المنصة الأخرى |
| `PLATFORM_CONTENT_MANAGER` | دور محتوى معرَّف مسبقاً؛ بلا صلاحيات إدارة فريق أو مالية |
| `PLATFORM_FINANCE` | يملك `FINANCE_MANAGE` لكتابات الفوترة من PR-9، بلا صلاحيات إدارة الفريق وبلا تجاوز RLS |
| `PLATFORM_INSTRUCTOR` | لقاءات مصدرها `PLATFORM`، ومحتوى مكتبة منشور |
| `SCHOOL_ADMIN` | أعضاء وصفوف مدرسته (بيانات الموظفين، لا الطلاب)، لقاءاتها، فواتيرها للقراءة |
| `SCHOOL_TEACHER` | لقاءات مدرسته وإدارة لقاءاته، محتوى منشور |
| `STUDENT` | قراءة المحتوى المنشور واللقاءات المرئية لمدرسته |

> `NONE` عنصر نائب توافق ولا يُسنَد كدور فريق. قد يحمل الموظف أكثر من دور من الأدوار الخمسة `PLATFORM_OWNER` و`PLATFORM_OPERATIONS` و`PLATFORM_CONTENT_MANAGER` و`PLATFORM_FINANCE` و`PLATFORM_INSTRUCTOR`؛ الصلاحيات مصفوفة ثابتة في الكود وتُمنح بالاستبعاد الافتراضي (deny by default)، ولا توجد جداول صلاحيات أو محرك RBAC ديناميكي. المالك والعمليات فقط يحصلان على `STAFF_READ`/`STAFF_CREATE`/`STAFF_UPDATE`/`STAFF_DEACTIVATE` و`SCHOOL_MANAGE`؛ و`FINANCE_MANAGE` للمالك والمالية فقط، أما بقية الأدوار فلا تحصل على هذه الصلاحيات. لا يمنح `SCHOOL_MANAGE` أو `FINANCE_MANAGE` تجاوز RLS تلقائياً، و`dbContext().isPlatform` يبقى حصراً لـ `PLATFORM_OWNER`؛ تفتح مسارات المالية قراءةً موسّعة بعد فحص نطاق صريح.

> تُعاد قراءة الدور العام (`globalRole`) وروابط الأدوار (`globalRoles`) ودور المدرسة (`schoolRole`) من قاعدة البيانات في كل طلب مصادَقة؛ لذلك تسري ترقية أو سحب الصلاحية في الطلب التالي دون انتظار إعادة تسجيل الدخول. انظر «المصادقة» في `docs/ARCHITECTURE.md`. صلاحيتا `INDIVIDUALS_READ` و`INDIVIDUALS_MANAGE` (قناة «ألف للأفراد»، الخطة الموحدة PR-1) تُمنحان للمالية مع `FINANCE_MANAGE`، والقراءة وحدها (`INDIVIDUALS_READ`) لموظف العمليات؛ وقد جُهزتا هنا لاستخدام مسارات `/storefront/admin/*` في المراحل القادمة.

---

## المصادقة — `/auth`

### `POST /auth/login` (عام — للأدمن والموظفين فقط)

```json
{ "email": "owner@alif.local", "password": "ChangeMe123!", "schoolId": "<uuid اختياري>" }
```

> **الطلاب لا يستخدمون هذا المسار.** أي مستخدم لديه عضوية `STUDENT` يُرفض هنا حتى لو عرف إيميله وكلمة مروره. الطلاب يسجّلون الدخول برمز الدخول الخاص بهم عبر `POST /auth/student-login`. الإيميل للمراسلة فقط.

### `POST /auth/student-login` (عام — للطلاب فقط)

```json
{ "code": "ALF-XXXX-XXXX" }
```

يقبل الرمز بأحرف صغيرة أو بمسافات/شرطات مختلفة ويُطبَّع إلى `ALF-XXXX-XXXX`. يُعيد نفس شكل استجابة `login` أعلاه مع `schoolRole: "STUDENT"` و`schoolId`. الرمز غير الصالح أو غير النشط يُعيد `401`.

```json
{
  "accessToken": "...",
  "refreshToken": "...",
  "user": {
    "id": "uuid",
    "name": "الطالب",
    "email": "student@school.test",
    "globalRole": "NONE",
    "globalRoles": [],
    "schoolId": "uuid",
    "schoolRole": "STUDENT"
  }
}
```

الاستجابة:

```json
{
  "accessToken": "...",
  "refreshToken": "...",
  "user": {
    "id": "uuid",
    "name": "مدير المنصة",
    "email": "owner@alif.local",
    "globalRole": "PLATFORM_OWNER",
    "globalRoles": ["PLATFORM_OWNER"],
    "schoolId": null,
    "schoolRole": null
  }
}
```

يحمل access token أيضاً `globalRoles`، لكن `requireAuth` يعيد قراءة روابط الأدوار من قاعدة البيانات في كل طلب فلا يُعتمد على التوكن وحده.

### `POST /auth/refresh` (عام)

```json
{ "refreshToken": "..." }
```

يُعيد نفس شكل الاستجابة أعلاه ويُبطل التوكن القديم.

### `POST /auth/logout` (عام)

```json
{ "refreshToken": "..." }
```

الاستجابة `204` بدون جسم.

### `GET /auth/me`

يُعيد المستخدم مع عضوياته النشطة (المدرسة، الدور، الصف، `liveDeliveryMode`، وللطلاب `studentCode`). أُضيف الحقلان `globalRoles` (قائمة أدوار المنصة من روابط `UserRole`، وهي المصدر المعتمد) و`permissions` (قائمة رمزية محسوبة من المصفوفة الثابتة، مثل `STAFF_READ` و`SCHOOL_MANAGE`) إلى جانب `globalRole` التوافقي. مثال:

```json
{
  "id": "uuid",
  "name": "مدير المنصة",
  "email": "owner@alif.local",
  "globalRole": "PLATFORM_OWNER",
  "globalRoles": ["PLATFORM_OWNER"],
  "permissions": ["STAFF_READ", "STAFF_CREATE", "STAFF_UPDATE", "STAFF_DEACTIVATE"],
  "avatarUrl": null,
  "createdAt": "2026-11-24T10:00:00.000Z",
  "updatedAt": "2026-11-24T10:00:00.000Z",
  "memberships": []
}
```

### `GET /auth/profile`

عرض تفصيلي لحساب المستخدم الحالي (لا يُضاف إلى القائمة الجانبية). يُعيد بيانات المستخدم و**الجلسات المفتوحة** وآخر 20 عملية دخول ناجحة. الجلسات هي صفوف `RefreshToken` النشطة؛ تُعرض معرّفات UUID وتواريخ فقط، ولا يُعرض أبداً `tokenHash` أو التوكن الخام أو كلمة المرور.

```json
{
  "user": {
    "id": "uuid",
    "name": "مدير المنصة",
    "email": "owner@alif.local",
    "globalRole": "PLATFORM_OWNER",
    "globalRoles": ["PLATFORM_OWNER"],
    "permissions": ["STAFF_READ", "STAFF_CREATE", "STAFF_UPDATE", "STAFF_DEACTIVATE"],
    "avatarUrl": null,
    "createdAt": "2026-11-24T10:00:00.000Z",
    "updatedAt": "2026-11-24T10:00:00.000Z",
    "memberships": []
  },
  "sessions": [
    {
      "id": "uuid",
      "createdAt": "2026-11-24T10:00:00.000Z",
      "expiresAt": "2026-12-01T10:00:00.000Z",
      "current": true
    }
  ],
  "loginHistory": [
    {
      "id": "uuid",
      "createdAt": "2026-11-24T10:00:00.000Z",
      "method": "PASSWORD",
      "ip": "203.0.113.9",
      "userAgent": "Mozilla/5.0 ...",
      "schoolId": null
    }
  ]
}
```

طريقة الدخول `PASSWORD` أو `STUDENT_CODE` أو `UNKNOWN` للسجلات القديمة. يُسجَّل لكل دخول ناجح حدث تدقيق `USER_LOGGED_IN` يحمل الطريقة وعنوان IP ووكيل المستخدم (مقتطعاً ومُطهَّراً).

### `PATCH /auth/profile/name`

```json
{ "name": "الاسم الجديد", "currentPassword": "..." }
```

يتطلب كلمة المرور الحالية، ويرفض الاسم الأقل من حرفين أو الأكثر من 120 حرفاً بـ `400`، وكلمة المرور غير الصحيحة بـ `401`. الاسم الذي يساوي الحالي لا يُحدِّث شيئاً ولا يُنهي جلسات. عند النجاح يُعاد `{ "name": "..." }` ويُسجَّل التغيير في سجل التدقيق، وتبقى الجلسة الحالية مفتوحة.

### `PATCH /auth/profile/email`

```json
{ "email": "new@example.com", "currentPassword": "..." }
```

يتطلب كلمة المرور الحالية، ويرفض الإيميل المكرر بـ `409`. عند النجاح يُحدَّث الإيميل وتُنهى كل الجلسات الأخرى؛ تبقى الجلسة الحالية مفتوحة. يُسجَّل التغيير في سجل التدقيق.

### `POST /auth/profile/password`

```json
{ "currentPassword": "...", "newPassword": "..." }
```

كلمة المرور الجديدة 8 إلى 72 حرفاً، ولا يجوز أن تساوي الحالية. الاستجابة `204` بدون جسم. تُنهى كل الجلسات الأخرى، وتبقى الجلسة الحالية مفتوحة؛ إنهاء الجلسة الحالية يتم عبر `POST /auth/logout`.

### `POST /auth/profile/sessions/revoke`

```json
{ "sessionId": "uuid" }
```

ينهى جلسة أخرى مفتوحة للمستخدم نفسه. الاستجابة `204`. رفض محاولة إنهاء الجلسة الحالية بـ `400`، والجلسة غير الموجودة أو غير النشطة بـ `404`/`400`.

### `POST /auth/profile/sessions/revoke-others`

لا يحتاج جسماً. يُعيد `{ "revoked": <عدد> }` بعد إغلاق كل الجلسات الأخرى للمستخدم الحالي.

> يحمل access token معرّف `sessionId` الجلسة التي أصدرته، و`requireAuth` يتحقق من نشاطها في كل طلب؛ لذلك تنتهي الجلسات المُلغاة فوراً وليس عند انتهاء الـ JWT أو عند التحديث فقط.

---

## إدارة الفريق — `/staff`

مسارات الفريق مخصّصة لأدوار المنصة وتتطلب مصادقة وصلاحية ثابتة من المصفوفة في الكود: `STAFF_READ` للقراءة، و`STAFF_CREATE`/`STAFF_UPDATE`/`STAFF_DEACTIVATE` للتعديل. يملكها `PLATFORM_OWNER` و`PLATFORM_OPERATIONS` فقط؛ لا يملكها `PLATFORM_CONTENT_MANAGER` ولا `PLATFORM_FINANCE` ولا `PLATFORM_INSTRUCTOR`، ولا تمنح هذه الأدوار تجاوز RLS. تمرّ العمليات عبر سياق النظام (`withSystem`) بعد التحقق من الصلاحية، ويُعاد `403` لمن لا يملك الصلاحية. لا يمكن لغير المالك إسناد دور `PLATFORM_OWNER` أو إزالته، كذلك لا يمكنه تغيير إيميل مدير المنصة أو كلمة مروره حتى لو أُرسلت الأدوار الحالية دون تغيير (`403`)؛ فتعديل كلمة المرور وحدها كان يسمح بتسجيل الدخول بصلاحية المالك. أمّا تغيير الموظف لأدواره هو فمسموح ما دام دور المالك خارج التغيير. ولا يمكن إلغاء تنشيط المالك أو إزالة دور المالك عن النفس أو إلغاء تنشيط النفس (`409`/`403`).

| الطريقة | المسار | الوصف |
| --- | --- | --- |
| GET | `/staff?page=1&pageSize=20&q=<نص>&role=<دور>&status=ACTIVE\|INACTIVE` | قائمة الفريق مع ترقيم (`total`/`page`/`pageSize`/`totalPages`)؛ `q` يبحث في الاسم والإيميل، و`role` يقبل أدوار المنصة الخمسة القابلة للإسناد، و`status` يقيّد النشطين/المُعطَّلين. بدون `status` تظهر الأدوار الحالية والموظفون المُعطَّلون الذين مُسحت روابطهم. |
| POST | `/staff` | `{ "email", "name", "password", "roles": ["PLATFORM_OPERATIONS", ...] }` — `roles` مصفوفة من 1 إلى 5 أدوار قابلة للإسناد بلا تكرار، و`NONE` مرفوض. الاستجابة `201`. |
| PATCH | `/staff/:userId` | `{ "name"?, "email"?, "password"?, "roles"? }` — حقل واحد على الأقل، و`roles` يستبدل قائمة الأدوار كاملة. الإيميل المكرر أو غير الموجود يُعاد `409`/`404`. |
| POST | `/staff/:userId/deactivate` | إلغاء تنشيط الموظف؛ يُعيد نفس ملخص الموظف مع `revokedSessions`. |

ملخص الموظف في الاستجابة: `{ id, email, name, avatarUrl, globalRole, globalRoles, active, deactivatedAt, createdAt, updatedAt }`. `globalRole` هو الدور الأساسي التوافقي، و`globalRoles` هي روابط الأدوار المصدر المعتمد، و`active` تعني وجود رابط دور واحد على الأقل دون `staffDeactivatedAt`. **لا تُعاد أبداً تجزئة كلمة المرور ولا أي توكن أو سر.**

تغيير الأدوار أو الإيميل أو كلمة المرور يُلغي جلسات الهدف النشطة ويُغلق مقابسها الفورية، وتسري الأدوار الجديدة في الطلب التالي؛ تبقى جلسة الفاعل الحالية مفتوحة إن كان يعدّل نفسه. الإلغاء يمسح روابط الأدوار، ويضبط `globalRole` إلى `NONE`، ويضع `staffDeactivatedAt`، ويلغي الجلسات النشطة، ويبقى الصف قابلاً للعرض في `GET /staff?status=INACTIVE`. يُسجَّل كل تغيير في `AuditLog`: `STAFF_CREATED` و`STAFF_UPDATED` و`STAFF_ROLES_CHANGED` (بالأدوار القديمة والجديدة `from`/`to` بلا أسرار) و`STAFF_DEACTIVATED`.

---

## إدارة المحاضرين — `/instructors`

سياق المحاضر يعيش على صف `User` الحالي (ترحيل `20261128190000_pr4_instructor_context`) بلا جدول ملف شخصي ولا تصنيفات ديناميكية. المسارات تستخدم نفس صلاحيات `STAFF_*` الثابتة: `STAFF_READ` للدليل، و`STAFF_CREATE`/`STAFF_UPDATE`/`STAFF_DEACTIVATE` للكتابة. الإنشاء يمرّ عبر مسار الفريق المشترك ويضيف رابط `PLATFORM_INSTRUCTOR`؛ الإيقاف يمرّ عبر مسار إيقاف الفريق نفسه فيلغي الجلسات ويحتفظ بالتاريخ. لا تُعاد هشاشة كلمة مرور أو توكنات، ولا توجد صلاحية جديدة أو محرك RBAC ديناميكي.

| الطريقة | المسار | الوصف |
| --- | --- | --- |
| GET | `/instructors?page=1&pageSize=20&q=<نص>&specialization=<نص>&status=ACTIVE\|INACTIVE` | دليل مُرقّم وقابل للبحث بالاسم أو الإيميل والتصفية بالتخصص والحالة. |
| POST | `/instructors` | `{ "email", "name", "password", "specializations": [], "availability": [], "blackoutDates": [] }` — الاستجابة `201`. |
| PATCH | `/instructors/:userId/context` | `{ "specializations"?, "availability"?, "blackoutDates"? }` — حقل واحد على الأقل؛ يستبدل السياق المُرسل ويُسجّل `INSTRUCTOR_CONTEXT_UPDATED` بـ `from`/`to` وأسماء الحقول بلا أسرار. |
| POST | `/instructors/:userId/deactivate` | يُوقف محاضراً عبر مسار الفريق المشترك؛ يُعيد ملخص الفريق مع `revokedSessions`. |
| GET | `/instructors/:userId/360` | ملف مجمّع للهوية والسياق والدورات واللقاءات والحضور والنتائج والنشاط. |
| GET | `/instructors/:userId/assignments?page=1&pageSize=20&schoolId=<uuid>` | سجل التعيينات، مرتّباً من الأحدث مع ترقيم وتصفية اختيارية بالمدرسة. يدمج لقاءات `LiveSession.instructorId` مع تعيينات المجموعات التدريبية (`CourseRun.leadInstructorId` و`CourseRunInstructor`)؛كل عنصر يحمل `kind` (`SESSION` \| `COURSE_RUN`) و`courseRunId`، وتفرّق عناصر المجموعات بـ `runName` و`runRole` (`LEAD` \| `ADDITIONAL`). |

ملخص المحاضر يحمل حقول الفريق نفسها مضافاً إليها `specializations` و`availability` و`blackoutDates`. نوافذ الأسبوع `{ "day", "start", "end" }` تستخدم أيام UTC (`0` الأحد إلى `6` السبت) ووقت `HH:mm` UTC؛ القبول للبداية داخل النافذة هو `start <= time < end`، ونافذة فارغة تعني «بلا قيود». تواريخ الإجازة `YYYY-MM-DD`. عند إنشاء لقاء يُرفض الموعد بـ `409` إن كان في يوم إجازة أو خارج كل النوافذ؛ التدقيق `LIVE_SESSION_CREATED` يحمل الآن `instructorId`. التخصصات والإجازات تُطبَّع عند الكتابة (إزالة التكرار مع بقاء الترتيب) ولا تُقبل التواريخ غير الصالحة أو النوافذ المتداخلة أو المعكوسة.

لا يُعدّ موظف مُوقف سابقاً محاضراً إلا إذا حفظ الترحيل `20261128193000_pr4_former_instructor_marker` أثر دور `PLATFORM_INSTRUCTOR` قبل مسح روابط الأدوار؛ لذلك لا يظهر الموظف المالي أو المعلم المُوقف في دليل المحاضرين أو ملفهم 360، ويُمسح الأثر عند إسناد أدوار جديدة عبر `/staff`. تحسب ملفات 360 جميع المجاميع من كامل اللقاءات داخل نطاق الصلاحية، بينما تُعرض «اللقاءات الأخيرة» بحد أقصى 50 لقاءً.

قراءة 360 والسجل مخصّصة: مدير المنصة أو `STAFF_READ` يرى كل شيء، والمحاضر نفسه يرى ملفه، وطاقم المدرسة يرى فقط اللقاءات المرتبطة بمدرسته عبر لقاء حقيقي؛ أدمن المدرسة المعني، والمعلمون، والمحاضرون من مدارس أخرى يرون نطاق مدرستهم، بينما يُرفض طاقم مدرسة بلا علاقة والطلاب بـ `403`. لا تُعاد `recordingKey` أو `roomName` أو كلمات المرور أو التوكنات في الملفات أو السجل. استجابات اللقاءات تعرض تخصصات المحاضر في `instructor.specializations` دون اسم العمود الخام.

---

## المجموعات التدريبية — `/schools/:schoolId/course-runs`

المجموعة التدريبية (`CourseRun`) هي سياق تنفيذ تابع للمدرسة يربط دورة وفترة وحالة ومحاضراً رئيسياً، وتُجمّد عضوية طلابها عند الإنشاء، بخلاف `ClassGroup` الذي يمثل صفاً دراسياً متغيراً (ترحيل `20261128200000_pr5_course_runs`). لا توجد قيم enum جديدة سوى `CourseRunStatus` (`DRAFT` \| `ACTIVE` \| `COMPLETED` \| `CANCELLED`)، ولا جدول `CourseRunGroup`، ولا صلاحيات أو قواعد RBAC جديدة. الجداول الثلاثة `CourseRun` و`CourseRunMember` و`CourseRunInstructor` مملوكة للمدرسة بمفتاح `schoolId` وسياستَي RLS `course_run*_read` (المنصة أو المدرسة الحالية) و`course_run*_write` (المنصة فقط) مع `FORCE RLS`؛ وتُجرى القراءة بعد حراس المسار عبر `withSystem` لأن RLS الخاص بالمستخدم يخفي محاضري المنصة عند ملء العلاقات، بينما يبقى العزل المباشر بين المستأجرين مختبراً في اختبارات RLS.

القراءة (قائمة وتفاصيل وخيارات المحاضرين) متاحة لمدير المنصة أو لمن يحمل `SCHOOL_MANAGE` أو لأدمن المدرسة على مدرسته فقط عبر `requireSchoolManagerRead`؛ فيُرفض الطلاب والمعلمون حتى لو كانوا أعضاء في المدرسة. والكتابة متاحة لمدير المنصة أو أدمن المدرسة على مدرسته فقط (`requireSchoolManagerOrSchoolAdmin`)، وتبقى الكتابات ممنوعة على مدرسة `SUSPENDED`/`CLOSED`. صار المسار مركّباً قبل `membersRouter` حتى لا يحجب حارس `requireSchoolParamAccess` الخاص بالأعضاء موظفي المنصة بلا عضوية، وحارس المسار هنا مقصور على `/:schoolId/course-runs/*` كي لا يؤثر على بقية مسارات `/schools`. إنشاء المجموعة أو إضافة أعضاء يتطلب أن تكون الدورة `PUBLISHED` وأن للمدرسة ترخيصاً فعّالاً بها عبر `findActiveLicense`؛ ومدير المنصة وحده يتجاوز هذا الشرط. المحاضر الرئيسي والإضافيون يجب أن يكونوا مدرس منصة أو مالك منصة فعّالين، أو معلماً/أدمن مدرسة نشطاً في المدرسة نفسها؛ والمحاضر الرئيسي يُخزَّن على `CourseRun.leadInstructorId` بينما يخزّن `CourseRunInstructor` الإضافيين فقط.

| الطريقة | المسار | الوصف |
| --- | --- | --- |
| GET | `/schools/:schoolId/course-runs?page=1&pageSize=20&q=<نص>&courseId=<uuid>&status=<حالة>&instructorId=<uuid>` | قائمة مُرقّمة مرتّبة من الأحدث، قابلة للبحث بالاسم أو عنوان الدورة والتصفية بالدورة والحالة والمحاضر (رئيسي أو إضافي). كل عنصر يحمل `memberCount` و`instructorCount` (المحاضر الرئيسي مشمول). |
| GET | `/schools/:schoolId/course-runs/:runId` | تفاصيل المجموعة مع الأعضاء المجمدين (`studentId`، `sourceClassGroupId`، `joinedAt`) والمحاضرين الإضافيين. |
| GET | `/schools/:schoolId/course-runs/eligible-instructors?page=1&pageSize=100&q=<نص>` | خيارات المحاضرين المؤهلين لهذه المدرسة، مُرقّمة وقابلة للبحث بالاسم أو الإيميل. كل عنصر `{ userId, name, source: 'PLATFORM' \| 'SCHOOL', role: 'PLATFORM_OWNER' \| 'PLATFORM_INSTRUCTOR' \| 'SCHOOL_ADMIN' \| 'SCHOOL_TEACHER' }`؛ لا تُعاد الإيميلات. تستخدم نفس منطق الأهلية المستخدم عند إسناد المجموعة، وتسمح لأدمن المدرسة باختيار مدرس منصة دون الاطلاع على دليل الموظفين. |
| POST | `/schools/:schoolId/course-runs` | `{ "name", "courseId", "period"?, "status"?, "leadInstructorId", "additionalInstructorIds": [], "members"?: { "classGroupIds": [], "studentIds": [] } }` — الاستجابة `201`. الحالة الافتراضية `DRAFT`. الاستجابة تفاصيل المجموعة. |
| PATCH | `/schools/:schoolId/course-runs/:runId` | `{ "name"?, "period"?, "status"?, "leadInstructorId"? }` — حقل واحد على الأقل؛ لا يمكن تغيير الدورة، وتغيير المحاضر الرئيسي يُزيله من الإضافيين إن كان مسجلاً كأحدهم. |
| POST | `/schools/:schoolId/course-runs/:runId/members` | `{ "classGroupIds": [], "studentIds": [] }` — صف واحد على الأقل؛ الاستجابة `{ "added", "totalMembers" }`. إضافة صفوف كاملة أو طلاب مباشرين أو أكثر من صف في عملية واحدة؛ المكرَّر يتجاهله `skipDuplicates`. |
| DELETE | `/schools/:schoolId/course-runs/:runId/members/:memberId` | يُعيد `{ "removed" }`؛ يزيل العضوية من هذه المجموعة فقط ولا يغيّر عضوية المدرسة أو الصف. |
| POST | `/schools/:schoolId/course-runs/:runId/instructors` | `{ "userIds": [] }` — الاستجابة `{ "added" }`؛ المحاضر الرئيسي لا يُضاف كإضافي. |
| DELETE | `/schools/:schoolId/course-runs/:runId/instructors/:userId` | يُعيد `{ "removed" }`؛ لا يمكن إزالة المحاضر الرئيسي (يُغيَّر عبر `PATCH`). |
| GET | `/schools/:schoolId/course-runs/:runId/attendance` | حضور المجموعة: `{ runId, items: [{ id, courseRunId, sessionId, userId, name, role, joinedAt, lastSeenAt, leftAt, removedAt, intervals: [{ joinedAt, leftAt }] }] }`؛ صفوف المجموعة ومدرسستها فقط، بحد أقصى 200 صفاً و1000 فاصل، وبنفس حراس قراءة إدارة المدرسة. الفواصل مرتبطة بـ `sessionId` و`userId` معاً، فإذا حضر المتعلّم أكثر من لقاء في المجموعة لا يظهر في كل صف إلا فواصل لقائه هو، وكذلك في استجابة التصحيح. |
| PATCH | `/schools/:schoolId/course-runs/:runId/attendance/:attendanceId` | `{ "joinedAt"?, "leftAt"?, "reason"? }` — حقل وقت واحد على الأقل؛ يُصحِّح وقتَي الدخول/المغادرة في صف الحضور فقط (الفواصل سجل غير قابل للتعديل)، ويرفض `leftAt` الأسبق من `joinedAt` بـ `400`. يُسجَّل `LIVE_ATTENDANCE_CORRECTED` مع `from`/`to` و`reason` و`courseRunId`. |

تُجمَّد العضوية كلقطة `studentId` مع `sourceClassGroupId` اختياري كمصدر فقط بلا مفتاح خارجي ولا علاقة حيّة؛ لذلك لا تؤدي ترقية الصف أو نقل الطالب أو حذف الصف إلى تغيير عضوية المجموعة، ويتقدّم مصدر الصف على الإضافة المباشرة إذا تكرّر الطالب في الاختيار. تُسجَّل كل عملية في `AuditLog` بـ `COURSE_RUN_CREATED` و`COURSE_RUN_UPDATED` (بـ `from`/`to`) و`COURSE_RUN_MEMBERS_ADDED` و`COURSE_RUN_MEMBER_REMOVED` و`COURSE_RUN_INSTRUCTORS_ADDED` و`COURSE_RUN_INSTRUCTOR_REMOVED`.

نسب التنفيذ إلى المجموعة اختياري وقابل للإضافة: `courseRunId` يقبل عند إنشاء اللقاء (`POST /live/sessions`) بعد التحقق أن المجموعة تخص المدرسة والدورة نفسها وأن المحاضر مسند إليها، ثم يُنسخ تلقائياً إلى الحضور وفواصل الحضور من صف اللقاء، وإلى `AttemptRun` و`LessonCompletion` و`Progress` من سياق اللقاء المباشر. في PR-7 صار يقبل أيضاً في `POST /library/lessons/:id/quiz/submit`، لكن فقط إذا كان الطالب عضواً مجمداً في تلك المجموعة وللمجموعة نفس الدورة؛ وأي معرّف آخر يُرفض بـ `403`. الأعمدة قابلة للـ `null` على الجداول الستة (`LiveSession` و`AttemptRun` و`LessonCompletion` و`Progress` و`LiveAttendance` و`LiveAttendanceInterval`) مع `ON DELETE SET NULL`، فتبقى السجلات القديمة والإحصاءات التاريخية دون تغيير، ولا تُمسح عند حذف المجموعة.

---

## نتائج التنفيذ التاريخية — `/execution-results`

قراءة تحليلية فقط؛ لا تُنشئ ولا تعدّل أي سجل، وتقرأ حصراً من صفوف `AttemptRun` غير القابلة للتغيير (`definitionSnapshot` و`answerSpecSnapshot` و`answerSnapshot` تُخزَّن عند التقديم ولا تُعاد أو تُحدَّث هنا). الصلاحية ثابتة: مدير المنصة أو من يحمل `SCHOOL_MANAGE` (مثل موظفي العمليات) يرى كل المدارس، وأدمن المدرسة يرى مدرسته فقط ويُرفض إن مرّر `schoolId` آخر؛ المعلمون والطلاب يُرفضون بـ `403`، وغير المصادَّق عليهم بـ `401`. تُجرى القراءة بسياق النظام بعد فحص النطاق صراحةً، تماماً كما في المجموعات التدريبية.

| الطريقة | المسار | الوصف |
| --- | --- | --- |
| GET | `/execution-results?page=1&pageSize=20&schoolId=<uuid>&courseRunId=<uuid>&courseId=<uuid>&classGroupId=<uuid>&period=<نص>&studentId=<uuid>&phase=PRE\|POST&mode=QUIZ\|PRACTICE\|LIVE&resultStatus=<حالة>&from=<iso>&to=<iso>` | قائمة مُرقّمة بصف واحد لكل محاولة، مرتّبة من الأحدث. `classGroupId` يصفّي حسب `sourceClassGroupId` المحفوظ في عضوية **صاحب المحاولة نفسها** (`courseRunId` + `studentId`) لا حسب وجود أي عضو من الصف في المجموعة، فلا تتسرّب محاولات الطلاب المضافين مباشرةً أو من صفوف أخرى إلى تقرير الصف؛ `period` حسب `CourseRun.period`، و`from`/`to` على `completedAt`. |
| GET | `/execution-results/pre-post?schoolId=<uuid>&courseRunId=<uuid>&courseId=<uuid>&classGroupId=<uuid>&period=<نص>&studentId=<uuid>&from=<iso>&to=<iso>` | يقارن أحدث محاولة `GRADED` مكتملة لكل مرحلة لكل متعلّم داخل المجموعة نفسها (أو الدورة إذا لم تُنسب المحاولة لمجموعة): `{ items: [{ studentId, studentName, courseRunId, runName, period, pre, post, scoreDelta, percentDelta }] }`. يُعرض فقط إذا وُجدت المرحلتان معاً؛ `pre`/`post` تحمل `{ attemptRunId, lessonId, lessonTitle, snapshotTitle, score, maxScore, scorePercent, completedAt }` من اللقطة المجمّدة، لا من تعريف الدرس الحالي. حد الفحص 2000 محاولة أحدث أولاً. |

كل عنصر في القائمة حقل مسطّح جاهز للتصدير: `{ id, schoolId, schoolName, studentId, studentName, courseId, courseTitle, lessonId, lessonTitle, assessmentPhase, courseRunId, runName, period, mode, participantMode, groupKey, snapshot: { title, kind, questionCount }, score, maxScore, scorePercent, resultStatus, startedAt, completedAt }`. `snapshot` بيانات وصفية مشتقة من `definitionSnapshot` فقط؛ لا تُعاد `answerSpecSnapshot` ولا `answerSnapshot` ولا الإجابة الصحيحة بأي شكل. تصفية `phase` تعتمد على حقل `Lesson.assessmentPhase` الجديد (`PRE`/`POST`، قابل للـ `null` للدروس القديمة) من ترحيل `20261128220000_pr7_execution_results`.

---

## المدارس — `/schools`

إنشاء المدرسة يبقى لـ `PLATFORM_OWNER`. قائمة المدارس وتفاصيلها متاحة لمدير المنصة أو لمن يحمل `SCHOOL_MANAGE` من موظفي المنصة. تعديل بيانات المدرسة متاح لأدمن المدرسة على مدرسته فقط أو لمدير المنصة على أي مدرسة. تغيير الحالة وتبديل المدير الأساسي متاحان لمدير المنصة أو `SCHOOL_MANAGE`، وقائمة مرشّحي التبديل متاحة لهم ولأدمن المدرسة. المستندات لأدمن المدرسة أو مدير المنصة، والملاحظات الداخلية للإدارة (مدير المنصة أو `SCHOOL_MANAGE` أو أدمن المدرسة) فقط. أمّا مسارات الأعضاء والصفوف والتعيينات والملفات فتتطلب مصادقة وصلاحية على المدرسة تُحدَّد لكل مسار (انظر أدناه).

### `GET /schools`

قائمة المدارس صفّياً (`page`/`pageSize`) مع أعداد الأعضاء والتراخيص والفواتير؛ تتطلب `SCHOOL_MANAGE` أو `PLATFORM_OWNER`.

### `POST /schools`

```json
{
  "name": "مدرسة النور",
  "code": "NOOR",
  "vatNumber": "300000000000003",
  "address": "الرياض",
  "contactName": "أحمد",
  "contactPhone": "+966 50 123 4567",
  "contactEmail": "contact@example.com",
  "liveDeliveryMode": "BOTH"
}
```

`liveDeliveryMode` أحد: `PLATFORM_ONLY` | `SCHOOL_ONLY` | `BOTH` (الافتراضي `BOTH`). حقول التواصل اختيارية؛ `contactEmail` يُفحص كإيميل، و`contactPhone` يقبل الأرقام و`+` و`()` و`-` والمسافات فقط، والقيمة الفارغة تُخزَّن `null`.

### `PATCH /schools/:schoolId`

يعدّل بيانات المدرسة. الحقول القابلة للتعديل: `name` و`vatNumber` و`address` و`contactName` و`contactPhone` و`contactEmail` و`liveDeliveryMode`. إرسال قيمة فارغة لحقول النص أو التواصل يمسحها (`null`). لا يمكن تغيير `code` أو `status` عبر هذه النقطة، ويُسجَّل التعديل كـ `SCHOOL_UPDATED` بأسماء الحقول المغيّرة فقط. تُرفض التعديلات على مدرسة `SUSPENDED` أو `CLOSED` بـ `403`، وتبقى القراءة متاحة.

```json
{
  "name": "مدرسة النور",
  "vatNumber": "300000000000003",
  "address": "الرياض",
  "contactName": "أحمد",
  "contactPhone": "+966 50 123 4567",
  "contactEmail": "contact@example.com",
  "liveDeliveryMode": "BOTH"
}
```

### `GET /schools/:id`

مدرسة واحدة مع صفوفها وأعدادها؛ تتطلب `SCHOOL_MANAGE` أو `PLATFORM_OWNER`.

### دورة حياة المدرسة وإدارة المدير الأساسي

| الطريقة | المسار | الوصف |
| --- | --- | --- |
| PATCH | `/schools/:schoolId/status` | `{ "status", "reason" }`؛ `status` أحد `ACTIVE` \| `SUSPENDED` \| `CLOSED` والسبب مطلوب (3–500 حرف). يتطلب `SCHOOL_MANAGE` أو `PLATFORM_OWNER`. تغيير الحالة نفسه أو تغيير مدرسة مغلقة يُعيد `409`. يُسجَّل كـ `SCHOOL_STATUS_CHANGED` مع `from`/`to` والسبب. المدرسة المغلقة نهائية؛ والمدرسة الموقوفة تُقرأ لكن تُمنع كتاباتها. |
| GET | `/schools/:schoolId/admin/candidates` | قائمة مرشّحين نشطين من `SCHOOL_ADMIN`/`SCHOOL_TEACHER` في المدرسة نفسها، باستثناء المدير الأساسي الحالي، مرتّبة بالأحدث (`take=100`). كل عنصر `{ id, role, status, studentCode, createdAt, user: { id, name, email }, classGroup }`. متاحة لمدير المنصة أو `SCHOOL_MANAGE` حتى بلا عضوية في المدرسة، ولأدمن المدرسة؛ المعلمون والطلاب ممنوعون (`403`). غُيّرت القراءة عبر سياق النظام بعد فحص الصلاحية في المسار، دون منح سياق مستخدم أوسع. |
| POST | `/schools/:schoolId/admin/replace` | `{ "membershipId" }` لعضو موظف نشط في المدرسة نفسها؛ لا يجوز تعيين طالب. يتطلب `SCHOOL_MANAGE` أو `PLATFORM_OWNER`. في معاملة واحدة يُوقف المدير السابق ويُرقّي العضو المحدد إلى `SCHOOL_ADMIN` ويحدّث `School.primaryAdminMembershipId` ويلغي جلسات المدير السابق ويُغلق مقابسه. يُعيد `{ schoolId, primaryAdminMembershipId, previousAdminMembershipId, sessionsEnded }` ويُسجَّل كـ `SCHOOL_ADMIN_REPLACED` بلا توكنات.|

### مستندات المدرسة — `/schools/:schoolId/documents`

ممرات خاصة بالمدرسة تُدار بصلاحية أدمن المدرسة أو مدير المنصة؛ لا يظهر مفتاح التخزين في أي قائمة أو استجابة.

| الطريقة | المسار | الوصف |
| --- | --- | --- |
| GET | `/schools/:schoolId/documents?page=1&pageSize=10` | `{ items, total, page, pageSize, totalPages }` ببيانات وصفية فقط: `id` و`fileName` و`mimeType` و`sizeBytes` و`createdAt`. |
| POST | `/schools/:schoolId/documents` | رفع `multipart/form-data` بالحقل `file` عبر مسار رفع المرفقات الحالي؛ الصيغ المدعومة pdf/doc/docx/txt/rtf/odt وصور وzip. يُسجَّل كـ `SCHOOL_DOCUMENT_ADDED`. |
| GET | `/schools/:schoolId/documents/:documentId/file` | تنزيل المرفق بعد مصادَقة وتأكيد ملكية المدرسة؛ يضع `Content-Disposition` باسم الملف ولا يكشف المسار. |
| DELETE | `/schools/:schoolId/documents/:documentId` | حذف السجل والملف، مع تدقيق `SCHOOL_DOCUMENT_REMOVED`. |

### الملاحظات الداخلية — `/schools/:schoolId/notes`

للإدارة فقط: مدير المنصة أو `SCHOOL_MANAGE` أو أدمن المدرسة. المعلمون والطلاب ممنوعون (`403`). السجلات تُضاف ولا تُعدَّل أو تُحذف (مسارات التعديل/الحذف غير موجودة). تُقرأ أسماء الكتّاب عبر بحث نظامي مقصور على معرّفات الكتّاب الموجودين فعلاً في ملاحظات هذه المدرسة؛ لا استعلام مستخدمين عام ولا علاقة إلزامية تتجاوز RLS، حتى لو كان الكاتب موظف منصة بلا عضوية في المدرسة. وتعرض لوحة الإدارة تبويب الملاحظات بصلاحية إدارة المدرسة (`SCHOOL_MANAGE`/المالك/أدمن المدرسة)، لا بصلاحية تعديل الملف أو المستندات.

| الطريقة | المسار | الوصف |
| --- | --- | --- |
| GET | `/schools/:schoolId/notes?page=1&pageSize=10` | ملاحظات مرتّبة من الأحدث، وكل عنصر `{ id, body, createdAt, authorId, authorName }`. |
| POST | `/schools/:schoolId/notes` | `{ "body" }` بطول 1–2000 حرف؛ الكاتب ووقته يُخزَّنان تلقائياً ويُسجَّل كـ `SCHOOL_NOTE_ADDED`. |

كتابة المستندات والملاحظات، كتعديل بيانات المدرسة وأعضائها وتعييناتها، تُرفض بـ `403` عندما تكون المدرسة `SUSPENDED` أو `CLOSED`؛ القراءة تبقى متاحة لعرض السجل.

### أعضاء وصفوف المدرسة — `/schools/:schoolId/...`

تتطلب القراءة مصادقة + صلاحية على المدرسة، وكل عمليات الكتابة في هذا القسم تتطلب صلاحية مدير المدرسة أو مدير المنصة. تُرفض الكتابات بـ `403` إذا كانت المدرسة `SUSPENDED` أو `CLOSED`، وتبقى القراءة متاحة.

| الطريقة | المسار | الوصف |
| --- | --- | --- |
| GET | `/schools/:schoolId/classes?page=1&pageSize=10&q=<text>` | الصفوف مرتّبة بالاسم، مع بحث غير حساس لحالة الحروف في الاسم أو المرحلة. يُعيد كل عنصر `{ id, schoolId, name, grade, createdAt, studentCount, assignmentCount }`؛ `studentCount` يعدّ الطلاب فقط و`assignmentCount` يعدّ الإسنادات المرتبطة بالصف |
| POST | `/schools/:schoolId/classes` | إنشاء صف: `{ "name": "أول متوسط", "grade": "1م" }`؛ المرحلة اختيارية، والاسم مطلوب وفريد داخل المدرسة غير حساس لحالة الحروف، وإلا `409`. يُسجَّل في سجل التدقيق كـ `CLASS_CREATED` |
| PATCH | `/schools/:schoolId/classes/:classId` | `{ "name"?, "grade"? }` لتعديل الاسم أو المرحلة؛ أرسل `grade: null` لمسح المرحلة. حقل واحد على الأقل مطلوب، والاسم المكرر أو الصف غير الموجود يُعيد `409`/`404`. يُسجَّل كـ `CLASS_UPDATED` |
| DELETE | `/schools/:schoolId/classes/:classId` | حذف صف فارغ فقط؛ أي عضوية أو إسناد مرتبط يمنع الحذف بـ `409` حتى لا تُفقد الروابط، ويُسجَّل الحذف كـ `CLASS_DELETED` |
| GET | `/schools/:schoolId/members?role=STUDENT&classGroupId=<uuid>` | الأعضاء مع ترقيم مستقل (`page`/`pageSize`)؛ التصفية الاختيارية `role` تقبل أدوار العضوية أو `STAFF` التي تجمع `SCHOOL_ADMIN` و`SCHOOL_TEACHER` دون تغيير قيم قاعدة البيانات، و`classGroupId` يقيّد النتائج بعضوّي صف واحد |
| POST | `/schools/:schoolId/members` | `{ "email", "name", "role", "password"?, "classGroupId"? }` — للأدمن/المعلمين: إن لم يُعطَ password يُولَّد ويُعاد في `generatedPassword`. للطالب: يُولَّد `studentCode` ويُعرض في جدول الأعضاء، ولا تُستخدم كلمة مرور |
| POST | `/schools/:schoolId/members/import` | `{ "csv": "اسم,ايميل,صف\n...", "defaultClassId"? }` — يُعيد `{ created, failed, errors, codes: [{ email, code }] }` |
| POST | `/schools/:schoolId/members/:membershipId/student-code` | توليد رمز دخول جديد للطالب ويُبطل القديم؛ يُعيد `{ "studentCode": "ALF-XXXX-XXXX" }`. يتطلب صلاحية مدير المدرسة أو مدير المنصة |
| PATCH | `/schools/:schoolId/members/:membershipId` | `{ "name"?, "email"?, "password"? }` لتعديل بيانات موظف (مدير/معلم)؛ يتطلب صلاحية مدير المدرسة أو مدير المنصة. يُرفض تعديل الطلاب وأي حقل `role`/`status` بـ `400`، والإيميل المكرر بـ `409`، وعضوية مدرسة أخرى أو غير الموجودة بـ `404`. يُعاد `{ id, name, email, sessionsEnded }` بلا أي تجزئة كلمة مرور. تغيير الإيميل أو كلمة المرور يُنهي جلسات الموظف الأخرى، وتبقى جلسة الفاعل إن كان يعدّل نفسه. يُسجَّل التعديل في سجل التدقيق |
| PATCH | `/schools/:schoolId/members/:membershipId/status` | `{ "status": "ACTIVE" \| "INACTIVE", "reason"? }` للطلاب فقط؛ الإيقاف يُلغي جلسات الطالب ويمنع دخوله برمزه ويُسجَّل `STUDENT_STATUS_CHANGED` مع `from`/`to` والسبب وعدد الجلسات المُنهاة. يُعاد `{ membershipId, status, sessionsEnded }`؛ الإعادة للنشاط تُزيل سبب الإيقاف ووقته |
| PATCH | `/schools/:schoolId/members/:membershipId/role` | `{ "role": "STUDENT" \| "SCHOOL_TEACHER" }` للتبديل بين الدورين فقط؛ `SCHOOL_ADMIN` يُدار عبر `POST /schools/:schoolId/admin/replace`. التحويل إلى معلم يُلغي رمز الطالب والصف، والتحويل إلى طالب يُنشئ رمزاً جديداً ويفحص السعة إن وُجد صف، وتُلغى الجلسات ويُسجَّل `MEMBER_ROLE_CHANGED`. يُعاد `{ membershipId, role, studentCode, sessionsEnded }` |
| POST | `/schools/:schoolId/members/bulk` | `{ "items": [...], "dryRun"? }` حتى 200 صف؛ الإجراءات `DEACTIVATE` (مع `reason` اختياري)، `ACTIVATE`، `SET_CLASS` (`classGroupId` أو `null`)، `SET_ROLE` (`role`). كل صف في معاملة مستقلة عند التنفيذ، و`dryRun: true` يعيد تشغيل الدفعة بالترتيب داخل معاملة واحدة ثم يتراجع عنها، فتعكس النتائج أثر الصفوف السابقة على المقاعد وحالة العضوية والدور دون كتابة دائمة. يُعاد `{ dryRun, total, succeeded, failed, results: [{ membershipId, action, ok, error?, status?, role?, classGroupId?, sessionsEnded? }] }`؛ الفشل الجزئي مُعلن في النتائج ولا يُخفى |
| POST | `/schools/:schoolId/members/promote` | `{ "membershipIds": [...], "targetClassGroupId", "period", "reason"? }` حتى 200 طالب؛ عملية ذرية واحدة تُعيد فحص مقاعد الترخيص للصف الهدف قبل أي تعديل، وترفض الطالب غير النشط أو غير الموجود. تُحدَّث لقطة الانتقال على العضويات ويُسجَّل `STUDENTS_PROMOTED` بالفترتين والمعرّفات. يُعاد `{ promoted, targetClassGroupId, period }` |
| POST | `/schools/:schoolId/classes/:classId/promote` | `{ "name"?, "grade"? (أو `null`), "period", "reason"? }`؛ ترقية الصف في مكانه دون تغيير `id`، فتبقى الإسنادات وسجل الطلاب مرتبطة به. تُحفظ لقطة الاسم/المرحلة السابقة على الصف والطلاب النشطين، ويُسجَّل `CLASS_PROMOTED` بعدد الطلاب. اسم مكرر يُعيد `409` والصف غير الموجود `404` |

صيغة سطر CSV: `الاسم,الإيميل,اسم الصف` (الصف اختياري ويُستخدم `defaultClassId` بدلاً منه). يُتجاهل سطر العنوان إن احتوى `email` أو `الإيميل` أو `البريد`.

- يُحلَّ اسم الصف في كل سطر مقابل صفوف المدرسة نفسها (مقارنة غير حساسة لحالة الحروف). الصف غير المعروف يُبلَّغ عنه في `errors` للسطر نفسه ولا يُنشأ الطالب.
- يُستخدم `defaultClassId` فقط عندما يُحذف اسم الصف من السطر، ويُرفض إن لم يكن الصف تابعاً للمدرسة.
- يُعاد فحص سعة المقعد للصف الذي حُدِّد في السطر قبل إنشاء العضوية؛ امتلاء الترخيص يُسجَّل كخطأ للسطر ولا يُوقف بقية الاستيراد.

إيقاف الطلاب وتغيير أدوارهم وعمليات الجملة والترقية كلها تخضع لحارس المدرسة النشطة ذاته: تُرفض الكتابة بـ `403` إن كانت المدرسة `SUSPENDED` أو `CLOSED`، وتبقى القراءة والتاريخ متاحين. تُخزَّن أحدث لقطة انتقال فقط على `SchoolMembership` و`ClassGroup` (`statusReason`، `deactivatedAt`، `previousRole`، `previousClassGroupId`، `previousGrade`، `academicPeriod`، `promotedAt`)؛ أما السلسلة الكاملة فتبقى في `AuditLog` بلا تاريخ متغير في جدول العضوية نفسه.

### تعيين الدورات والمقاعد — `/schools/:schoolId/assignments`

تتطلب القراءة مصادقة وصلاحية على المدرسة، والإنشاء/الحذف صلاحية مدير المدرسة أو مدير المنصة؛ وتُرفض الكتابات بـ `403` إذا كانت المدرسة غير نشطة. التعيين هو الذي يمنح الطلاب حق الوصول إلى الدورة؛ لا يكفي وجود ترخيص نشط.

| الطريقة | المسار | الوصف |
| --- | --- | --- |
| GET | `/schools/:schoolId/assignments?courseId=<uuid>` | قائمة التعيينات، مع تصفية اختيارية حسب الدورة |
| GET | `/schools/:schoolId/assignments/seats?courseId=<uuid>` | `{ seats, used, remaining }` أو `null` إن لم يكن ترخيص نشط |
| POST | `/schools/:schoolId/assignments` | `{ "courseId", "target": "CLASS"\|"STUDENT", "classGroupId"? , "studentId"?, "dueAt"? }` |
| DELETE | `/schools/:schoolId/assignments/:id` | إلغاء التعيين وتحرير المقعد فوراً |

قواعد المقاعد:

- المقعد المحسوب هو union بين الطلاب المعيّنين مباشرة والطلاب النشطاء في الصفوف المعيّنة؛ لا يُحتسب الطالب مرتين.
- يُرفض التعيين برمز `409` إن لم يكن هناك ترخيص ACTIVE وغير منتهٍ، أو إن كان عدد الطلاب بعد التعيين سيتجاوز `seats`.
- إضافة طالب إلى صف معيّن تُرفض أيضاً برمز `409` عندما يكون الترخيص ممتلئاً.
- مدير المدرسة والمعلم يحتاجان ترخيصاً نشطاً ومساحة كافية، لكن لا يحتاجان تعييناً شخصياً. مدير المنصة يتجاوز هذه القيود.
- الطالب يحتاج تعييناً صالحاً؛ إذا تجاوزت المقاعد الحد يمنع الوصول حتى لو كان معيّناً (`reason: OVER_CAPACITY`).

### `GET /assignments/me`

تُعيد تكليفات المستخدم المسجَّل فقط: التعيينات المباشرة له، مضافاً إليها تعيينات الصفّ النشط الذي ينتمي إليه في مدرسته الحالية. مرتّبة حسب الموعد النهائي ثم الأحدث. تتطلب مصادقة؛ ومدير المنصة بدون سياق مدرسة يُعيد قائمة فارغة.

### ملفات 360 (قراءة فقط)

| الطريقة | المسار | الصلاحية |
| --- | --- | --- |
| GET | `/profiles/me` | طالب داخل مدرسته؛ يُعيد ملفه هو فقط |
| GET | `/schools/:schoolId/profiles/students/:membershipId` | أدمن المدرسة أو معلمها أو مدير المنصة |
| GET | `/schools/:schoolId/profiles/school` | أدمن المدرسة أو مدير المنصة أو `SCHOOL_MANAGE` (لا يُسمح للمعلم) |

الاستجابة من `profiles/students/...` و`profiles/me` واحدة وتحوي:

- `identity`: الاسم والإيميل و`studentCode` والمدرسة والصف وتاريخ الانضمام وحالة العضوية.
- `summary`: عدد الدورات المسندة والمتاحة، متوسط التقدّم، محاولات الاختبارات، التسليمات، واللقاءات التي حضرها الطالب فعلياً.
- `courses`: لكل دورة التعيين والترخيص والمقاعد (`used`/`remaining`) و`access` (`allowed` و`reason`) والتقدّم وملخص الاختبارات.
- `submissions`: التسليمات مع الحالة والدرجة والحد الأعلى ووقت التقييم.
- `liveSessions`: اللقاءات المرتبطة بدورات الطالب مع `hasRecording` و`hasAttendance` ووقت الانضمام/المغادرة المسجّل فعلياً.
- `activity`: آخر الأحداث مرتّبة من الأحدث.

استجابة `profiles/school` تحوي `school` (بما فيها بيانات التواصل و`status` و`primaryAdminMembershipId`) و`stats` (الطلاب، الفريق، الصفوف، التراخيص، المقاعد، وإجمالي المفوتر/المدفوع/المتبقي بالهللات) و`members` (مع علم `isPrimary`) و`classes` و`licenses` و`assignments` و`billing.invoices` و`liveSessions` و`documents` و`internalNotes` (للإدارة فقط) و`activity` (بما فيها سجل تغييرات الحالة).

كل ملفات 360 تُخفي `recordingKey` و`roomName` و`fileKey` و`videoKey` والتوكنات، وتُعيد الأرقام بصيغة ASCII `0123456789` في الواجهات.

---

## مكتبة الدورات — `/library`

### `GET /library/courses`

قائمة الدورات صفّياً عبر `page` و`pageSize`. يرى الطالب الدورات `PUBLISHED` التي تملك مدرسته ترخيصاً `ACTIVE` وغير منتهية **والتي أُسندت إليه مباشرة أو إلى صفّه** فقط، بشرط توفر مقعد ضمن الترخيص؛ لا تظهر دورات المدارس الأخرى ولا الدورات غير المرخّصة أو منتهية الترخيص أو غير المسندة إليه. تُطبَّق قاعدة الوصول نفسها المستخدمة في `GET /library/courses/:id`، لذلك لا تظهر دورة لا يستطيع الطالب فتحها. يرى المعلم ومدير المدرسة الكتالوج المنشور كاملاً ليتمكنا من طلب ترخيص دورات جديدة، ويرى مدير المنصة الجميع. يمكن تمرير `categoryId` (UUID) لتصفية الدورات على الخادم قبل الترقيم، فيكون `total` عدد الدورات المطابقة بعد تصفية الوصول لا عدد صفحة واحدة؛ يُرفض المعرّف غير الصالح بـ `400`.

### `GET /library/quizzes/me`

قائمة عناصر الاختبار التي يحق للمستخدم فتحها، بالشكل `{ id, title, courseId, courseTitle, moduleId, moduleTitle, questionCount }`. تشمل الدروس التي تحمل `kind: "QUIZ"` والدروس القديمة التي تحتوي أسئلة. يرى الطالب اختبارات الدورات المنشورة التي تملك مدرسته ترخيصاً نشطاً وله مقعد مؤكَّد فيها فقط؛ ويرى مدير المنصة اختبارات كل الدورات المنشورة. لا تُرسل الأسئلة ولا الإجابات الصحيحة من هذه النقطة.

### `GET /library/assignments/me`

قائمة عناصر التكليف داخل الدورات التي يحق للمستخدم فتحها، بالشكل `{ id, title, courseId, courseTitle, moduleId, moduleTitle, dueAt, maxPoints, submissionStatus }`. قيمة `submissionStatus` إمّا `SUBMITTED` أو `GRADED` أو `RETURNED` أو `null` إن لم يسلّم الطالب بعد. تخضع القائمة للترخيص والمقاعد والتعيين مثل بقية محتوى الدورة، ومدير المنصة يرى تكليفات كل الدورات المنشورة. هذه النقطة مكمّلة لـ `GET /assignments/me` الخاص بتعيينات المدرسة، ولا تُرسل تعليمات التكليف ولا تسليمات الطلاب.

### `GET /library/courses/:id`

تفاصيل الدورة مع الوحدات وعناصر المحتوى والأسئلة (بدون الإجابة الصحيحة). يحتاج الطالب إلى تعيين صالح ضمن مقاعد الترخيص؛ ويُمنع الوصول إن لم يكن هناك ترخيص نشط أو إذا تجاوزت المقاعد حدّ الترخيص. لا توجد فترة سماح بعد الانتهاء.

كل عنصر داخل الوحدة يحمل `kind`: إمّا `LESSON` (درس عادي) أو `QUIZ` (اختبار) أو `ASSIGNMENT` (تكليف). تُترتَّب الأنواع الثلاثة معاً في الحقل `order` نفسه، وتُسحب معاً في منشئ الدورات. يحمل عنصر `ASSIGNMENT` أيضاً `instructions` (HTML منظَّف أو `null`) و`dueAt` و`submissionType` (`TEXT` أو `FILE` أو `BOTH`) و`maxPoints` و`timeLimitMinutes`. أسئلة الاختبار تُدار عبر نقاط `/questions` نفسها، ولا تُكشف الإجابة الصحيحة للعميل.

لا تُعيد استجابة الدرس حقل `videoKey` الخام أبداً؛ بدلاً منه يظهر `videoUrl` (`string | null`) وهو إمّا رابط خارجي `http(s)` أو مسار عام `/media/:key` لملف مرفوع. أسماء ملفات تسجيل Egress تبقى داخلية، ويُحلّ تشغيلها عبر `GET /live/sessions/:id/playback` فقط. يقبل السيرفر في المدخلات رابطاً خارجياً أو مفتاح رفع بصيغة `<uuid>.<ext>`، ولا تُقبل قيم عشوائية أو مسارات محلية.

نوع الدرس `type` إمّا `VIDEO` أو `TEXT` أو `LIVE_RECORDING`. درس `TEXT` يُحرَّر بمحرّر النصوص فقط ولا يقبل `videoKey` أو `durationSeconds`. تسجيلات `LIVE_RECORDING` تُنشأ تلقائياً من webhook وتحمل `liveSessionId` الذي يربطها باللقاء الأصلي؛ لا يمكن إنشاؤها يدوياً. الدروس العادية (`kind: "LESSON"` وباستثناء `LIVE_RECORDING`) تقبل مرفقات قابلة للتنزيل عبر النقاط أدناه، ولا تُقبل المرفقات على `QUIZ` أو `ASSIGNMENT`.

يحمل الدرس حقل `content` (HTML أو `null`) للمحتوى المنسَّق. الخادم ينظّف الـ HTML عند كل إنشاء/تحديث ويسمح فقط بوسوم التنسيق المدعومة (`p, br, strong, em, u, s, ul, ol, li, blockquote, h2, h3, a, code, pre`)؛ الروابط تُجبر على `target="_blank" rel="noopener noreferrer"` وتُرفض المخططات غير `http/https/mailto`. أي محتوى فارغ أو إزالة كل الوسوم يُخزَّن كـ `null`. لا يُقبل `content` بأكثر من 50000 حرف. يحمل الدرس أيضاً `attachments`: قائمة `{ id, fileName, mimeType, sizeBytes, createdAt }` دون مفاتيح التخزين.

### `GET /media/:key` (عام)

يقدّم ملف فيديو مرفوعاً من `MEDIA_DIR`. المفتاح هو UUID عشوائي مع امتداد الفيديو، لذلك لا يُخمَّن؛ لا توجد مصادقة لأن عنصر `<video>` لا يستطيع إرسال ترويسة `Authorization`. المفتاح غير المطابق للصيغة يُرفض بـ `400`، والملف غير الموجود يُعيد `404`. تُرسَل ترويسة `Cache-Control: public, max-age=31536000, immutable`.

### `POST /library/lessons/:id/video` (مدير المنصة فقط)

رفع `multipart/form-data` بالحقل `file` لإرفاق فيديو بدرس `VIDEO` موجود. الامتدادات المسموحة: `mp4`, `m4v`, `webm`, `mov`, `ogv`, `ogg`، والحد الأقصى للحجم `MEDIA_MAX_UPLOAD_MB` (الافتراضي 500 ميجابايت). أي امتداد آخر أو تجاوز الحجم يُعيد `400`. الاستجابة تُعيد الدرس المحدَّث مع `videoUrl` آمن فقط:

```json
{ "id": "uuid", "videoUrl": "/media/7f7a1c9e-...mp4" }
```

التدفق المعتاد في اللوحة: إنشاء الدرس أولاً عبر `POST /library/modules/:id/lessons` (بدون `videoKey`) ثم استدعاء نقطة الرفع مرة واحدة. بديل ذلك إرسال رابط خارجي في `videoKey` عند إنشاء الدرس؛ لا تُقبل قيم عشوائية أو مسارات محلية، ولا تُقبل حقول الفيديو لدرس `TEXT` أو لعناصر `QUIZ`/`ASSIGNMENT`.

### مرفقات الدروس (مدير المنصة للرفع والحذف)

| الطريقة | المسار | الوصف |
| --- | --- | --- |
| GET | `/library/lessons/:id/attachments` | قائمة البيانات الوصفية للمرفقات بعد التحقق من النشر والترخيص والمقاعد والتعيين. تُعيد `{ id, fileName, mimeType, sizeBytes, createdAt }` دون `fileKey`. |
| POST | `/library/lessons/:id/attachments` | `multipart/form-data` بالحقل `file` — مدير المنصة فقط. الامتدادات: `pdf, doc, docx, txt, rtf, odt, png, jpg, jpeg, gif, zip` والحد الأقصى 25 ميجابايت. تُعيد `201` مع بيانات المرفق دون مفتاح التخزين. تُرفض التسجيلات و`QUIZ`/`ASSIGNMENT` بـ `400`. |
| DELETE | `/library/attachments/:id` | مدير المنصة فقط؛ يحذف السجل والملف ويُعيد `{ "id" }`. |
| GET | `/library/attachments/:id/file` | تنزيل محقَّق المصادقة والترخيص، مع `Content-Disposition: attachment` و`Cache-Control: private, no-store`. لا يظهر مفتاح الملف في المسار أو الاستجابة. |

تُخزَّن المرفقات تحت `MEDIA_DIR` بأسماء UUID ولا تُقدَّم عبر `/media/:key` العام.

### `POST /library/lessons/:id/quiz/submit`

تصحيح الاختبار على السيرفر (لا تُرسل الإجابة الصحيحة قبل التقديم؛ تظهر في مراجعة الاستجابة بعد التسجيل فقط). يتطلب الدورة منشورة وترخيصاً نشطاً لمدرسة الطالب وتعييناً صالحاً له ضمن المقاعد المتاحة.

```json
{ "answers": [0, 2, 1], "courseRunId": "uuid-اختياري" }
```

`courseRunId` اختياري ويُرفض إلا إذا كان الطالب عضواً مجمداً في المجموعة وللمجموعة نفس الدورة (PR-7)؛ يُخزَّن في `AttemptRun` ليظهر في نتائج التنفيذ التاريخية. كل إرسال بمفتاح `idempotencyKey` جديد يسجّل محاولة جديدة؛ إعادة المفتاح نفسه تُعيد المحاولة الأصلية دون تكرارها. الاستجابة:

```json
{
  "attemptNumber": 1,
  "totalQuestions": 3,
  "correctAnswers": 2,
  "totalPoints": 3,
  "earnedPoints": 2,
  "scorePercent": 67,
  "results": [true, false, true],
  "questionResults": [
    {
      "ordinal": 0,
      "prompt": "س1",
      "correct": true,
      "selectedAnswer": "ب",
      "correctAnswer": "ب",
      "pointsEarned": 1,
      "pointsPossible": 1,
      "status": "GRADED"
    }
  ]
}
```

`GET /library/lessons/:id/quiz/result` يُعيد أحدث محاولة مُرسَلة للطالب بالشكل نفسه (أو `null`)، فتبقى حالة الاختبار بعد إغلاق ورقة النتيجة أو إعادة فتح الدرس. المراجعة (`questionResults`) لا تُعاد أبداً قبل وجود محاولة مسجّلة.

### تسليمات التكليفات — `/library/submissions`

تُقبَل التسليمات فقط على عنصر يحمل `kind: "ASSIGNMENT"`، وتخضع الدورة للنشر وللترخيص والمقاعد والتعيين كما في بقية المحتوى. لكل طالب تسليم واحد لكل تكليف (`lessonId + studentId`)؛ إرسال تسليم جديد يستبدل السابق ويعيد درجة أي تقييم سابق إلى `null`. لا تُعيد أي استجابة حقل `fileKey` الخام.

| الطريقة | المسار | الوصف |
| --- | --- | --- |
| POST | `/library/lessons/:id/submissions` | `multipart/form-data` بالحقل الاختياري `text` (حتى 50000 حرف) والحقل الاختياري `file`. يجب وجود واحد منهما على الأقل، ويُرفض النص إن كان نوع التكليف `FILE`، أو الملف إن كان `TEXT`. الامتدادات المسموحة: `pdf, doc, docx, txt, rtf, odt, png, jpg, jpeg, gif, zip`، والحد الأقصى 25 ميجابايت. يُعيد `201` مع `{ id, lessonId, studentId, text, fileName, status, points, feedback, submittedAt, updatedAt, gradedAt }`. |
| GET | `/library/lessons/:id/submissions/me` | تسليم الطالب الحالي للتكليف، أو `null`. |
| GET | `/library/lessons/:id/submissions` | الطالب يرى تسليمه فقط؛ المعلم أو أدمن المدرسة أو مدير المنصة يرى تسليمات جميع الطلاب مع بيانات `{ id, name, email }` للطالب. |
| PATCH | `/library/submissions/:id/grade` | `{ "points": number, "feedback"?: string, "status"?: "SUBMITTED"\|"GRADED"\|"RETURNED" }` — للمعلم أو أدمن المدرسة أو مدير المنصة فقط. الافتراضي `GRADED`، ويُرفض أي عدد نقاط يتجاوز `maxPoints` الخاص بالتكليف بـ `400`. |
| GET | `/library/submissions/:id/file` | تنزيل ملف التسليم بعد التحقق من الصلاحية والترخيص، مع ترويسة `Content-Disposition: attachment` و`Cache-Control: private, no-store`. الطالب يرى ملفه فقط، والمعلم يرى ملفات مدرسته. |

تُخزَّن ملفات التسليم تحت `MEDIA_DIR` بأسماء UUID ولا تُقدَّم عبر مسار `/media/:key` العام؛ تنزيلها يتم حصراً عبر نقطة التحقق أعلاه. عند استبدال ملف قديم يُحذف الملف السابق بعد نجاح حفظ التسليم الجديد، وعند فشل العملية يُحذف الملف المرفوع حديثاً.

### مسارات مدير المنصة فقط

| الطريقة | المسار | الجسم |
| --- | --- | --- |
| POST | `/library/courses` | `{ "title", "description"?, "coverUrl"?, "status"?: "DRAFT"\|"PUBLISHED"\|"ARCHIVED" }` |
| PATCH | `/library/courses/:id` | أي حقل من الحقول أعلاه |
| POST | `/library/courses/:id/modules` | `{ "title", "order"?: number }` |
| POST | `/library/modules/:id/lessons` | `{ "title", "content"?, "order"?, "type"?: "VIDEO"\|"TEXT", "kind"?: "LESSON"\|"QUIZ"\|"ASSIGNMENT", "assessmentPhase"?: "PRE"\|"POST", "videoKey"?, "durationSeconds"?, "instructions"?, "dueAt"?, "submissionType"?: "TEXT"\|"FILE"\|"BOTH", "maxPoints"?, "timeLimitMinutes"? }` — `kind` يحدد نوع العنصر داخل الوحدة؛ حقول التكليف تُستخدم مع `ASSIGNMENT`. `type: "TEXT"` لا يقبل حقول الفيديو، و`LIVE_RECORDING` تُنشأ تلقائياً فقط. `videoKey` إمّا رابط `http(s)` أو مفتاح رفع مولَّد، ولا يظهر في الواجهة |
| PATCH | `/library/lessons/:id` | أي حقل من حقول الإنشاء أعلاه عدا `kind` و`type` — يمكن تغيير `assessmentPhase` بين `PRE` و`POST`؛ والدروس التي لم تُصنَّف تبقى بلا مرحلة — يحدّث العنوان و/أو المحتوى المنسَّق وحقول التكليف؛ أرسل `content: null` لمسح محتوى الدرس، أو `instructions: ""` لمسح تعليمات التكليف. `videoKey` إمّا رابط `http(s)` أو مفتاح رفع مولَّد، ويُرفض لدرس `TEXT` أو لعنصر غير `LESSON` |
| DELETE | `/library/lessons/:id` | يحذف العنصر وما يتبعه من أسئلة وتسليمات؛ يُعيد `{ "id" }`. عنصر غير موجود يُعيد `404` |
| POST | `/library/lessons/:id/video` | `multipart/form-data` بالحقل `file` — يرفع فيديو لدرس `VIDEO` ويُعيد `videoUrl` آمناً |
| POST | `/library/lessons/:id/questions` | `{ "prompt", "options": string[2..6], "correctIndex", "points"?, "order"? }` — يُستخدم لعناصر `QUIZ` |
| PATCH | `/library/questions/:id` | أي حقل من حقول السؤال المذكورة أعلاه؛ الحقول المحذوفة تُبقى كما هي. إن أُرسل `options` مع `correctIndex` يجب أن يكون `correctIndex` داخل النطاق، وإلا `400` |
| DELETE | `/library/questions/:id` | يحذف السؤال ومحاولاته المرتبطة؛ يُعيد `{ "id" }`. سؤال غير موجود يُعيد `404` |
| PATCH | `/library/courses/:courseId/modules/reorder` | `{ "orderedIds": ["uuid", ...] }` — القائمة الكاملة للوحدات بترتيبها الجديد |
| PATCH | `/library/modules/:moduleId/lessons/reorder` | `{ "orderedIds": ["uuid", ...] }` — القائمة الكاملة لعناصر المحتوى داخل الوحدة |

ترتيب الوحدات وعناصر المحتوى يُضبط بالسحب في لوحة الإدارة ويُحفظ عبر نقطتي reorder؛ تشمل القائمة الدروس والاختبارات والتكليفات معاً، ويجب أن تحتوي `orderedIds` على كل معرّفات الأبناء مرة واحدة بالضبط، وإلا تُرفض بـ `400`. تُعيد النقطة قائمة `{ id, order }` بعد التحديث.

---

## الفوترة والتراخيص — `/billing`

من PR-9 تُمنح صلاحية `FINANCE_MANAGE` بمصفوفة ثابتة في الكود حصراً لـ `PLATFORM_OWNER` و`PLATFORM_FINANCE`؛ لا جداول صلاحيات ولا محرك RBAC ديناميكي. جميع مسارات الكتابة المالية الجديدة تتطلب `requireAuth` ثم `requirePlatformPermission('FINANCE_MANAGE')`، بينما تبقى كتابات دورة حياة العقد (`POST /contracts` و`PATCH /contracts/:id/status` و`POST /contracts/:id/renew`) للمالك وحده. على القراءات المالية (الفواتير وتفاصيلها وPDF والعقود والمقاعد والتراخيص والكشوفات) يجب على دور المالية تمرير `schoolId` صريح وإلا أُعيد `400`؛ المالك يحتفظ بنطاقه الكامل، وأدمن المدرسة وطاقمها يبقون ضمن مدرستهم عبر RLS. معرّف المدرسة عند رفع إثبات الدفع يُشتق من الفاتورة ولا يُقبل من العميل.

### `GET /billing/school-options` (مالية فقط)

قائمة مصغّرة بالمدارس `{ id, name }` لتمكين اختيار المستأجر قبل القراءات المالية المقيدة؛ تُرفض بـ `403` لصلاحيات المنصة الأخرى لأن المالية لا تملك `SCHOOL_MANAGE` ولا تحتاجها. لا تعرض هذه النقطة بيانات مالية، ولا تمنح أي وصول خارج نطاق `schoolId` الذي يمرّره العميل لاحقاً إلى قراءات `/billing`.

### `POST /billing/offers` (مالية أو مالك)

```json
{
  "schoolId": "uuid",
  "validUntil": "2026-12-31T00:00:00.000Z",
  "items": [
    { "courseId": "uuid", "seats": 20, "periodMonths": 12, "unitPriceHalalas": 50000 }
  ],
  "discountHalalas": 1500,
  "discountReason": "خصم تدريب صيفي"
}
```

يُقبل بدلاً من `discountHalalas` حقل `discountBasisPoints` من 0 إلى 10000، ولا يجوز إرسالهما معاً؛ كما لا يجوز أن يتجاوز مبلغ الخصم مجموع العرض. تُنسب النسبة إلى هللات صحيحة، ويُحسب ضريبة القيمة المضافة على المجموع بعد الخصم بالدوال الصحيحة نفسها، ثم تُنقل قيم الخصم وسببُه إلى الفاتورة ليظل PDF والكشف مكتفِيَين ذاتياً. يُسجَّل `OFFER_CREATED` و`INVOICE_ISSUED`/`INVOICE_DRAFT_CREATED` مع بيانات الخصم، وينقل التجديد خصم العرض الأصلي وسببَه إلى العرض الجديد.

### `POST /billing/contracts` (مدير المنصة)

```json
{
  "schoolId": "uuid",
  "offerId": "uuid",
  "serviceScope": "تراخيص الدورة كاملة",
  "deliveryMode": "ONLINE",
  "startDate": "2026-12-01T00:00:00.000Z",
  "endDate": "2027-11-30T00:00:00.000Z",
  "signedAt": "2026-11-28T00:00:00.000Z",
  "attachmentDocumentId": "uuid"
}
```

`deliveryMode` يقبل `ONLINE` أو `ONSITE` أو `HYBRID`. يجب أن يكون العرض `ISSUED` وله فاتورة، وألا يوجد عقد مرتبط به، وأن يكون تاريخ النهاية بعد البداية، وأن ينتمي المرفق إلى المدرسة نفسها. تُرفض العقود التي تقل مقاعدها عن الطلاب المسندين فعلياً. عند الإنشاء تُنسب تراخيص العرض إلى العقد ويُضبط تاريخ انتهائها إلى `endDate` العقد، حتى لو كانت الفاتورة مدفوعة قبل إنشاء العقد؛ وبهذا لا تفقد التراخيص الوصول قبل نهاية مدة العقد. تُعاد حالة `DRAFT` مع رقم العقد (`CNT-<سنة>-<رقم>`) واسم المدرسة واسم المرفق فقط، دون مفتاح التخزين.

### `GET /billing/contracts?schoolId=<uuid>&status=<ContractStatus>&page=1&pageSize=20`

قائمة مُرقّمة بالعقود; تقيد تلقائياً بمدرسة المستخدم غير المالك. `status` يقبل `DRAFT` أو `APPROVED` أو `ACTIVE` أو `EXPIRED` أو `TERMINATED`.

### `GET /billing/contracts/:id`

تفاصيل العقد: المدرسة، العرض، الحالة، المدة، المرفق، الرابط بالعقد السابق وقائمة التجديدات، عدد التراخيص، وتاريخ التفعيل/الإنهاء.

### `PATCH /billing/contracts/:id/status` (مدير المنصة)

```json
{ "status": "APPROVED", "signedAt": "2026-11-28T00:00:00.000Z" }
{ "status": "ACTIVE" }
{ "status": "TERMINATED", "reason": "طلب إدارة المدرسة" }
```

الانتقالات المسموحة: `DRAFT` → `APPROVED` → `ACTIVE` → `TERMINATED`. يتطلب التفعيل فاتورة مدفوعة وتراخيص `ACTIVE`، ويتطلب الإنهاء سبباً. حالة `EXPIRED` لا تُقبل عبر هذه النقطة؛ يضبطها المجدول فقط عند بلوغ تاريخ النهاية. كل انتقال موثّق بـ `CONTRACT_STATUS_CHANGED` مع `from`/`to`.

### `POST /billing/contracts/:id/renew` (مدير المنصة)

```json
{
  "startDate": "2027-12-01T00:00:00.000Z",
  "endDate": "2028-11-30T00:00:00.000Z",
  "signedAt": "2027-11-28T00:00:00.000Z",
  "attachmentDocumentId": "uuid",
  "items": [{ "courseId": "uuid", "seats": 25 }]
}
```

لا يمكن التجديد إلا من عقد `ACTIVE` أو `EXPIRED`، ويجب أن يبدأ التجديد بعد نهاية العقد السابق وأن تبقى المقاعد كافية للطلاب المسندين. `items` اختيارية وتغيّر عدد المقاعد لدورات العقد الأصلية فقط. يُنشأ عرض وفاتورة وتراخيص جديدة مرتبطة بعقد جديد `DRAFT`، وتبقى صفوف العقد والفاتورة والتراخيص السابقة دون تعديل. يُرسل إشعار `CONTRACT_RENEWED` لأدمن المدرسة ومديري المنصة، ويُوثّق `CONTRACT_RENEWED`. عقد واحد فقط لكل عرض، وتجديد واحد لكل عقد.

### `GET /billing/seats?schoolId=<uuid>&courseId=<uuid>&page=1&pageSize=20`

عرض مُرقّم للمقاعد من التراخيص `ACTIVE` غير المنتهية والإسنادات الفعّالة. كل صف يحوي `licenseId` و`schoolId`/`schoolName` و`courseId`/`courseTitle` و`contractId`/`contractNumber` و`seats` و`used` و`remaining` و`expiresAt`. لا توجد نقطة لإنشاء مقاعد؛ تُضاف السعة عبر العروض والفواتير، وتبقى بوابات الإسناد تمنع تجاوزها. إشعار `CONTRACT_EXPIRED` يُرسل لأدمن المدرسة عبر طابور الإشعارات عند انتهاء العقد، دون تاريخ انتهاء للإشعار نفسه، فيبقى قابلاً للاسترجاع عبر `/notifications` و`/notifications/since` و`/notifications/unread-count`.

### `POST /billing/invoices` (مالية أو مالك)

```json
{ "offerId": "uuid", "status": "DRAFT" }
```

`status` يقبل `DRAFT` أو `AWAITING_TRANSFER` والافتراضي `AWAITING_TRANSFER`. تُعيد الفاتورة مع التراخيص `PENDING`، برقم تسلسلي ومرجع `TR-XXXXXXXXXX`. المسودة تبقى بلا `issuedAt` ولا ترسل إشعار إصدار، وتُرفض إضافة دفعات إليها؛ تُسجَّل بـ `INVOICE_DRAFT_CREATED` أو `INVOICE_ISSUED` مع بيانات الخصم.

### `GET /billing/invoices?schoolId=<uuid>`

قائمة مُرقّمة للفواتير مع الدفعات والمدرسة؛ `schoolId` إلزامي لدور المالية، وتُقيَّد تلقائياً بمدرسة المستخدم غير المنصة.

### `GET /billing/invoices/:id?schoolId=<uuid>`

تفاصيل الفاتورة: المدرسة، الدفعات (بما فيها `approvalStatus` و`dueAt` وبيانات المرفق)، التراخيص، حقول الخصم والإلغاء، وبنود العرض عبر `offer.items` (الدورة والمقاعد والأشهر وسعر المقعد) لعرض تفصيل بنود الاشتراك. `schoolId` إلزامي لدور المالية، ومعرّف مدرسة مختلف يُعيد `404`.

### `GET /billing/invoices/:id/pdf?schoolId=<uuid>`

ملف PDF عربي RTL (`application/pdf`): ترويسة بيضاء بلا خلفية ملونة — شعار المنصة واسمها «منصة ألف المستقبل» وعنوان الفاتورة على اليمين وشارة حالة ملونة (مسودة/بانتظار التحويل/مدفوعة جزئياً/مدفوعة/ملغاة) على اليسار، بيانات المدرسة (الرقم الضريبي والعنوان وجهة الاتصال) ومعلومات الفاتورة (رقمها والإصدار والاستحقاق والعملة)، جدول البنود (الدورة والمقاعد والأشهر وسعر المقعد وإجمالي البند) بفواصل صفحات آمنة، الملخص المالي بالخصم وسببه (بعدد أسطر مُلفَّفة عند الحاجة) والضريبة، سجل الدفعات المسجلة بملاحظاتها المُلفَّفة، تعليمات الدفع مع رمز QR، وترقيم صفحات. النص يُرسم بخط Tajarib نفسه المستخدم في لوحة الإدارة (نسختا Regular وBold مأخوذتان من أصول التطبيق): `tokenizeLogical` ترتّب الكلمات بصرياً يميناً-يساراً مع الحفاظ على المراجع والأرقام لاتينية-يسارية ومرايا الأقواس، ويتكفل محرك fontkit بالتشكيل العربي المتصل واللام-ألف داخل كل رمز، وتبقى `ToUnicode` للنص قابل للاستخراج. `schoolId` إلزامي لدور المالية ويطابق مدرسة الفاتورة.

### `POST /billing/invoices/:id/publish` (مالية أو مالك)

ينقل المسودة فقط من `DRAFT` إلى `AWAITING_TRANSFER` ويضبط `issuedAt`، ويرفض أي حالة أخرى بـ `409`. يُعيد الفاتورة بالشكل المكتمل نفسه الذي تعيده `GET /billing/invoices/:id` (بما فيها `installments` و`school`) حتى يمكن لواجهة الإدارة استبدال الصف المحدد مباشرة. يُسجَّل `INVOICE_PUBLISHED` بـ `from`/`to` ويُرسل إشعار الإصدار بعد الالتزام.

### `POST /billing/invoices/:id/void` (مالية أو مالك)

```json
{ "reason": "طلب إدارة المدرسة" }
```

السبب مطلوب من 1 إلى 500 حرف. يضبط الحالة `VOID` مع `voidedAt`/`voidedById`/`voidReason` ويسجّل `INVOICE_VOIDED`؛ يُرفض الإلغاء مرتين أو إذا كان `paidAmountHalalas > 0` (`409`).

### `POST /billing/invoices/:id/evidence` (مالية أو مالك)

رفع `multipart/form-data` بالحقل `file` عبر مسار رفع مستندات المدرسة نفسه (الصيغ والحدود ذاتها). تُرَفَض المسودة والفاتورة المدفوعة أو الملغية، وتُشتق مدرسة المستند من الفاتورة لا من الطلب، مع التحقق من أن المدرسة نشطة. الاستجابة بيانات وصفية فقط للمستند (`id` واسم الملف ونوعه وحجمه) بلا مفتاح تخزين.

### `GET /billing/invoices/:id/evidence/:documentId/file` (مالية أو مالك)

ينزّل إثبات الدفع المرتبط بدفعة من هذه الفاتورة، ليتمكّن المراجع المالي من فحصه قبل الاعتماد أو الرفض. يُشتق المستأجر من الفاتورة ولا يُقبل `schoolId` من العميل؛ مستند مدرسة أخرى أو مستند غير مرتبط بدفعة الفاتورة يُعيد `404`. الاستجابة مرفق باسم ملف آمن و`Cache-Control: private, no-store`، من دون كشف مفتاح التخزين.

### `POST /billing/invoices/:id/installments` (مالية أو مالك)

```json
{
  "amountHalalas": 250000,
  "bankReference": "TR-XXXXXXXXXX",
  "receivedAt": "2026-11-22T12:00:00.000Z",
  "note": "تحويل جزئي",
  "dueAt": "2026-11-30T12:00:00.000Z",
  "evidenceDocumentId": "uuid"
}
```

`dueAt` و`evidenceDocumentId` اختياريان؛ يجب أن ينتمي المرفق إلى مدرسة الفاتورة وإلا أُعيد `400`. أي دفعة بمرفق تبدأ بالحالة `PENDING` ولا تُحصى ضمن المدفوع ولا تفعّل التراخيص حتى تُعتمد؛ أما الدفعة بلا مرفق فتُحصى كما كانت (`NONE`). عند اكتمال المبلغ المُحتسَب تتحوّل التراخيص إلى `ACTIVE` تلقائياً مع احترام مدة العقد. الدفعات `PENDING` التي لها `dueAt` تُولّد تنبيهات استحقاق/تأخر من المجدول.

### `POST /billing/installments/:id/approve` (مالية أو مالك)

بلا جسم. يقبل الدفعات `PENDING` فقط؛ يضبط `APPROVED` مع `approvedById`/`approvedAt`، يعيد حساب حالة الفاتورة ويفعّل التراخيص عند الاكتمال، ويسجّل `PAYMENT_APPROVED`. أي قرار لاحق على الدفعة نفسها يُرفض بـ `409`.

### `POST /billing/installments/:id/reject` (مالية أو مالك)

```json
{ "reason": "المرفق غير واضح" }
```

يضبط `REJECTED` مع `rejectionReason` دون تغيير الرصيد، ويمنع اعتماد الدفعة لاحقاً، ويسجّل `PAYMENT_REJECTED`. تبقى دفعة يدوية جديدة بلا مرفق مقبولة لتسوية الفاتورة.

### `GET /billing/statements?schoolId=<uuid>&from=<iso>&to=<iso>` (و`.../export.csv`)

`schoolId` إلزامي لدور المالية؛ `from`/`to` اختياريان ويجب أن يكون `to` بعد `from`. يُعيد كشفاً زمنياً مملوكاً للمدرسة:

```json
{
  "schoolId": "uuid",
  "schoolName": "مدرسة النور",
  "currency": "SAR",
  "generatedAt": "2026-11-29T10:00:00.000Z",
  "from": null,
  "to": null,
  "openingBalanceHalalas": 0,
  "openingBalanceSar": "0.00 ر.س",
  "entries": [
    {
      "id": "uuid:invoice",
      "occurredAt": "2026-11-29T09:00:00.000Z",
      "type": "INVOICE",
      "reference": "INV-2026-1",
      "descriptionAr": "فاتورة اشتراك",
      "amountHalalas": 11500,
      "amountSar": "115.00 ر.س",
      "balanceHalalas": 11500,
      "balanceSar": "115.00 ر.س",
      "effective": true,
      "status": "AWAITING_TRANSFER"
    }
  ],
  "totalInvoicedHalalas": 11500,
  "totalDiscountHalalas": 0,
  "totalPaidHalalas": 0,
  "outstandingHalalas": 11500,
  "outstandingSar": "115.00 ر.س"
}
```

الأنواع `INVOICE` | `DISCOUNT` | `PAYMENT` | `VOID`؛ تُرتَّب حسب وقت الحدث ثم نوعه ومعرّفه، وتحمل قيم المبالغ بالهللات وصيغة ر.س ورصيداً متحركاً. إذا استُخدم `from` تُجمع الحركات المؤثّرة السابقة في `openingBalanceHalalas`/`openingBalanceSar`، وتُعرض الحركات داخل النافذة فقط بأرصدة تبدأ من هذا الرصيد الافتتاحي؛ لذلك يعكس `outstandingHalalas` الرصيد الحقيقي حتى لو لم تكن الفاتورة القديمة ضمن الصفوف المعروضة، بينما تحسب مجاميع الفترة من الصفوف الظاهرة. تبقى المسودات والإلغاء والدفعات المعلّقة أو المرفوضة ظاهرة بقيمة مؤثّرة صفرية (`effective: false`) باستثناء الإلغاء الذي يظهر كسجل `VOID`. نسخة `GET /billing/statements/export.csv` تُعيد الأعمدة نفسها برؤوس عربية وملف UTF-8 بـ BOM وفواصل CRLF، مع حماية من صيغ الجداول الضارة، ولا تتجاوز المدرسة المطلوبة.

### `GET /billing/licenses?schoolId=<uuid>`

التراخيص النشطة فقط، مع عنوان الدورة وتاريخ الانتهاء.

### `GET /billing/access/:courseId`

```json
{
  "allowed": true,
  "license": { "...": "..." },
  "seats": 20,
  "used": 7,
  "remaining": 13,
  "assigned": true
}
```

عند المنع يُعاد `allowed: false` مع `reason` أحد `NO_LICENSE` | `OVER_CAPACITY` | `NOT_ASSIGNED` وتبقى حقول المقاعد ظاهرة. يتطلب سياق مدرسة في التوكن؛ يُستخدم قبل عرض محتوى الدورة في تطبيق الموبايل.

---

## اللقاءات — `/live`

### `GET /live/instructors`

خيارات المحاضرين من طاقم المنصة (`globalRole` يساوي `PLATFORM_INSTRUCTOR` أو `PLATFORM_OWNER`) لعرضها في قائمة الاختيار بنموذج إنشاء اللقاء:

```json
[{ "id": "uuid", "name": "اسم المدرس", "email": "instructor@example.com", "globalRole": "PLATFORM_INSTRUCTOR" }]
```

يتطلب مصادقة، ولا يُعيد كلمات مرور أو أي بيانات حساسة. معلمو المدرسة يأتون من `GET /schools/:schoolId/members`؛ لا يُدخل أي معرّف محاضر يدوياً في الواجهات. استجابات اللقاءات (القائمة والتفاصيل) تُرفق تخصصات المحاضر في `instructor.specializations` لعرضها في الواجهات، بلا أعمدة خام أو أسرار.

### `GET /live/sessions?schoolId=&courseId=&courseRunId=&status=`

قائمة اللقاءات المرئية للمستخدم، مرتّبة حسب `scheduledAt` تنازلياً. التصفية اختيارية. `status` أحد `SCHEDULED` | `LIVE` | `ENDED` | `CANCELLED`. كل لقاء يحمل موعده الكامل `scheduledAt` بصيغة ISO ومدته المحجوزة `durationMinutes` بالدقائق (الافتراضي 60 للصفوف القديمة) وحقل حالة `hasRecording` (boolean) للدلالة على وجود تسجيل مكتمل؛ تبني الواجهات جدول اللقاءات من هذا الحقل: تقويم شهري في لوحة الإدارة، وأسبوعي في الموبايل، مع جدول أعمال لليوم المختار وقوائم لللقاءات القادمة والسابقة. لا يُرسَل `roomName` أو مفتاح تسجيل خام أو توكن غرفة في بيانات القائمة. الموبايل يعرض عدّاداً تنازلياً لللقاء القادم، وسجل التسجيلات المنتهية مع التاريخ وزر التشغيل.

### `POST /live/sessions`

```json
{
  "schoolId": "uuid (مدير المنصة فقط، اختياري)",
  "courseId": "uuid",
  "instructorId": "uuid",
  "scheduledAt": "2026-11-25T18:00:00.000Z",
  "durationMinutes": 60,
  "deliverySource": "PLATFORM",
  "deliveryException": false,
  "visibleSchoolIds": []
}
```

- `deliverySource` يُشتق من نمط المدرسة إن لم يُرسل، ويُطلب صراحةً عندما يكون النمط `BOTH`.
- `deliveryException = true` يسمح بكسر نمط المدرسة، ويقتصر على `PLATFORM_OWNER` أو `SCHOOL_ADMIN`.
- يُشترط ترخيص فعّال للدورة في المدرسة، ومحاضر مطابق لمصدر اللقاء. مدير المنصة يتجاوز شرط الترخيص عند الإنشاء.
- يُرفض الموعد بـ `409` إذا كان في تاريخ إجازة للمحاضر أو خارج نوافذ متاحه الأسبوعية؛ الغياب الكامل للنوافذ يعني بلا قيود. التفاصيل في قسم `/instructors`.
- يجب أن يكون `instructorId` مختاراً من `GET /live/instructors` عندما يكون المصدر `PLATFORM`، أو من أعضاء المدرسة النشطين ذوي الدور `SCHOOL_TEACHER` / `SCHOOL_ADMIN` عندما يكون المصدر `SCHOOL`؛ الواجهة تعرض قائمة مناسبة لكل حالة ولا تسمح بإدخال المعرّف يدوياً.
- `durationMinutes` اختياري (5–480، الافتراضي 60). يُحجز الفاصل `[scheduledAt, scheduledAt + durationMinutes)` بالكامل: يُرفض أي لقاء `SCHEDULED` أو `LIVE` يتداخل معه للمحاضر نفسه أو للمدرسة نفسها بـ `409`، بينما يُسمح بالتجاور تماماً. تُفحص نوافذ متاحة المحاضر وأيام إجازته على الفاصل كاملًا، لا على وقت البدء وحده. قيود التسليم والترخيص وأهلية المحاضر تُطبَّق دائماً؛ متغيرات التطوير المحلية لا تُعطي استثناءً لقواعد الجدولة.

### `POST /live/sessions/bulk`

جدولة دفعات ذرّية: `{ "sessions": [<POST /live/sessions body>, ...] }` من صف واحد إلى 50 صفاً. يُجرَّب كل صف داخل savepoint، فتُجمَع أخطاء `409`/`400`/`403` لكل صف في `results`، لكن أي فشل يُلغي الدفعة بأكملها ولا تُحفظ أي جلسة. الاستجابة دائماً HTTP 200 مع:

```json
{
  "committed": false,
  "total": 3,
  "succeeded": 0,
  "failed": 1,
  "results": [
    { "index": 0, "ok": true, "id": "uuid" },
    { "index": 1, "ok": false, "error": { "code": "CONFLICT", "message": "..." } },
    { "index": 2, "ok": true, "id": "uuid" }
  ]
}
```

عند النجاح تكون `committed: true` و`succeeded: total`، ويُسجَّل تدقيق واحد `LIVE_SESSION_BULK_CREATED` يحمل `metadata: { batchId, count, sessionIds }` يربط صفوف الدفعة، وتُرسَل إشعارات `LIVE_SCHEDULED` بعد الالتزام فقط. عند الفشل لا يُنشأ تدقيق دفعة ولا إشعارات.

### `PATCH /live/sessions/:id`

تعديل موعد لقاء `SCHEDULED` أو `LIVE` قبل بدئه. يقبل واحداً أو أكثر من `scheduledAt` و`durationMinutes` و`instructorId` و`deliverySource` و`deliveryException` و`visibleSchoolIds`، ويعيد اللقاء المحدَّث. يُعاد التحقق من أهلية المحاضر ونوافذ متاحه وتعارض الفاصل كاملاً (باستثناء اللقاء نفسه) داخل قفل الجدولة، ويُسجَّل `LIVE_SESSION_UPDATED` مع `from`/`to`، ثم يُرسَل `LIVE_UPDATED`. اللقاءات `ENDED` و`CANCELLED` غير قابلة للتعديل (`409`). الحقول غير المُرسَلة تُحافظ على قيمها المخزّنة، بما في ذلك `visibleSchoolIds` التي يضبطها مدير المنصة؛ لذلك يستطيع المحاضر المُسند أو أدمن المدرسة تعديل موعد لقاء مشترك دون رفض `403`، بينما يبقى تغيير `visibleSchoolIds` نفسه حكراً على مدير المنصة. يُؤخذ قفل على معرّف الجلسة قبل قراءة الصف، فتُسلسَل التعديلات المتزامنة ولا تُكتب قيم من نسخة قديمة؛ والقفل نفسه مع انتقالات الحالة المشروطة يمنع نجاح الإلغاء والبدء معاً.

### `POST /live/sessions/:id/cancel`

يلغي لقاءً `SCHEDULED` فقط بجسم اختياري `{ "reason": "نص قصير" }`، ويُعيد اللقاء بحالة `CANCELLED`. يُسجَّل `LIVE_SESSION_CANCELLED` مع السبب إن وُجد، ويُرسَل `LIVE_CANCELLED` بعد الالتزام. لا يمكن بدء لقاء ملغي (`409`).

### `GET /live/sessions/:id`

تفاصيل اللقاء (الدورة، المحاضر مع `specializations`، المدرسة) بالحقول الآمنة نفسها: لا `roomName` ولا `recordingKey`، مع `hasRecording`.

### `GET /live/sessions/:id/playback`

يُعيد مصدراً آمناً للمشغّل بحسب حالة اللقاء، بعد التحقق من صلاحية المستخدم نفسها التي تسمح بقراءة اللقاء (عبر `withDb` وRLS). لا يُعيد أي توكن أو `roomName` أو مفتاح تسجيل خام؛ السيرفر وحده يستبدل العناصر النائبة في قوالب الـ CDN ويُخرج رابط تشغيلاً مطلقاً:

```json
{
  "url": "https://cdn.example.invalid/live/alif-.../index.m3u8",
  "kind": "LIVE",
  "mimeType": "application/x-mpegURL"
}
```

- `kind` يساوي `LIVE` لللقاءات الجارية، أو `RECORDING` عند وجود تسجيل مكتمل ضمن مدة الحفظ، أو `null` عندما لا يوجد مصدر.
- `mimeType` يُشتق من امتداد الرابط، ويدعم HLS وDASH وMP4 وWebM وMOV.
- روابط `LIVE` تُوقَّع بـ HMAC قصير الأجل عبر `expires` و`signature`؛ يجب على الـ CDN/الحد التحقق من المعاملين بنفس `LIVE_PLAYBACK_SIGNING_SECRET` (أو `JWT_ACCESS_SECRET` إن لم يُضبط) قبل خدمة الملف. المدخل الموقّع هو `alif-playback-v1|<origin><path><بقية الاستعلام>|expires=<epoch seconds>`، أي أن الـ edge يستطيع إعادة حسابه من الرابط نفسه دون استعلام قاعدة بيانات.
- روابط `RECORDING` تُفضَّل بصيغة **S3 Presigned GET** عند ضبط `EGRESS_S3_ACCESS_KEY` / `EGRESS_S3_SECRET_ACCESS_KEY` على السيرفر؛ السيرفر يفحص الصلاحية أولاً ثم يُصدر رابطاً موقعاً بـ SigV4 ينتهي بعد `LIVE_PLAYBACK_URL_TTL_SECONDS` (افتراضي 3600). إن لم تتوفر بيانات S3، يُستخدم قالب `LIVE_RECORDING_PLAYBACK_URL_TEMPLATE` مع توقيع HMAC نفسه. يُشتق `recordingKey` من مسار الكائن الفعلي في webhook Egress (`location`/`uri`) لا من `filename`؛ لذلك تُحفظ بادئة S3 التي يضيفها `egress.yaml` ويعمل الرابط الموقّع دون تكرار البادئة أو فقدانها.
- التسجيلات الأقدم من `LIVE_RECORDING_RETENTION_DAYS` (افتراضي 30) تُخفى حتى لو بقي مفتاحها في قاعدة البيانات؛ تنظيف يومي يمسح المراجع القديمة، وتُحذف الملفات فعلياً عبر سياسة دورة حياة S3.
- إذا لم تُضبط بيانات S3 ولا قوالب `LIVE_PLAYBACK_URL_TEMPLATE` / `LIVE_RECORDING_PLAYBACK_URL_TEMPLATE` على السيرفر، يعيد Endpoint القيم `null` وتعرض الواجهة تنبيهاً بدلاً من رابط فارغ.
- قوالب التشغيل تُضبط في `server/.env` ويجب أن تكون روابط `https` في الإنتاج؛ `{roomName}` و`{recordingKey}` عناصر نائبة يُستبدلها السيرفر فقط.

### `POST /live/sessions/:id/start` و `POST /live/sessions/:id/end`

تغيير الحالة إلى `LIVE` / `ENDED` (للمحاضر المُسند أو أدمن المدرسة أو مدير المنصة فقط). في وضع التطوير المحلي (`NODE_ENV=development`) يمكن إعادة بدء لقاء منتهٍ؛ القاعدة نفسها مطبّقة في `production` و`test`.

التسجيل تلقائي لكل اللقاءات: عند `start` يُبدأ Egress للغرفة، وعند `end` يُوقف أي تسجيل نشط ويُبدأ دمج المقاطع؛ بعد وصول webhooks Egress النهائية واكتمال الدمج يُنشأ درس `LIVE_RECORDING` واحد. الاستجابة تُعيد اللقاء مع حقل `recording`:

```json
{
  "status": "LIVE",
  "recording": {
    "status": "failed",
    "reason": "EGRESS_LIMIT_REACHED: Egress capacity is unavailable; retry shortly",
    "requestId": "uuid",
    "error": { "code": "EGRESS_LIMIT_REACHED", "retryable": true }
  }
}
```

الحالات الممكنة: `started` | `already_active` | `stopped` | `already_stopped` | `no_recording` | `skipped` | `failed`. عند `skipped` أو `failed` يظهر `reason` (مثل `LIVEKIT_CREDENTIALS_NOT_CONFIGURED`)، وعند فشل قابل لإعادة المحاولة يظهر `recording.error` مثل `{"code":"EGRESS_LIMIT_REACHED","retryable":true}`. التسجيل هنا **best-effort**: اللقاء يبدأ بنجاح ويُعاد HTTP 200 حتى لو تعذّر بدء Egress، لأن التسجيل ميزة مستقلة عن بدء الحصة. أما `POST /live/sessions/:id/recording/start` اليدوي فالتسجيل هو هدف العملية نفسها؛ لذلك يعيد HTTP 503 مع `Retry-After` و`error.code = EGRESS_LIMIT_REACHED` عند امتلاء سعة العمال، وHTTP 504 مع `EGRESS_REQUEST_TIMEOUT` عند انتهاء مهلة الانتظار، وHTTP 502 مع `EGRESS_UNAVAILABLE` للأخطاء العامة. لا يُفشل إنهاء اللقاء بسبب Egress. يحتاج التسجيل إلى عنوان webhook عام HTTPS مسجّل في LiveKit؛ غياب بيانات LiveKit يُنتج `skipped` بدلاً من تعطيل اللقاء.

التسجيل يستخدم `RoomCompositeEgress` واحداً لكل مقطع، فيلتقط الصوت والصورة ومشاركة الشاشة معاً (بلا `audioOnly` أو `videoOnly`)، بتخطيط `speaker` افتراضياً. بروفايل الاستوديو الافتراضي `1920x1080` و15 إطاراً و2500 kbps فيديو و128 kbps صوت وMP4، وكلها قابلة للتعديل عبر `LIVE_EGRESS_RESOLUTION` و`LIVE_EGRESS_FPS` و`LIVE_EGRESS_VIDEO_BITRATE_KBPS` و`LIVE_EGRESS_AUDIO_BITRATE_KBPS` و`LIVE_EGRESS_FORMAT` و`LIVE_EGRESS_LAYOUT`.

الإيقاف المؤقت يُنهي مقطع Egress الحالي ويحفظ مفتاحه في سجل التحكم دون إنشاء درس؛ الاستئناف يُطلق مقطعاً جديداً يُضاف إليها في الترتيب نفسه. الإيقاف النهائي يُختم `stoppedAt` ويضع المرحلة `FINALIZING`؛ وبمجرد وصول webhooks نهائية لكل المقاطع يدمج السيرفر المقاطع بـ ffmpeg (نسخ تياري إن أمكن، وإلا إعادة ترميز مرة واحدة) في ملف `final-<generation>-<uuid>.mp4` واحد على S3، ثم يُنشئ أو يُحدّث درس `LIVE_RECORDING` واحداً ويضبط `LiveSession.recordingKey`. تبقى العملية idempotent: webhook متأخر أو نداء دمج مكرر لا يُنشئ درساً ثانياً. حالة التحكم تحمل `phase` (`IDLE`/`RECORDING`/`PAUSED`/`FINALIZING`/`FINALIZED`/`FAILED`) و`generation` و`segments` و`finalKey`؛ الصفوف القديمة من الإصدار السابق تُقرأ كحالة نهائية بمقطع واحد. يحتاج الدمج إلى `LIVE_RECORDING_FFMPEG_PATH` و`LIVE_RECORDING_FFPROBE_PATH` و`LIVE_RECORDING_MERGE_TIMEOUT_MS` و`LIVE_RECORDING_MERGE_DIR` الاختياري، وإلى بيانات S3 بصلاحية قراءة المقاطع وكتابة الملف النهائي على الخادم نفسه (لا على عامل Egress فقط). فشل الدمج يُسجَّل كـ `LIVE_RECORDING_MERGE_FAILED` ويضع المرحلة `FAILED` بلا درس.

### `POST /live/sessions/:id/token`

يُعيد بيانات انضمام LiveKit آمنة؛ لا مفاتيح API ولا أسرار:

```json
{
  "serverUrl": "wss://livekit.example.invalid",
  "token": "<short-lived JWT>",
  "expiresAt": "2026-11-22T13:00:00.000Z",
  "role": "publisher",
  "participantRole": "HOST",
  "canPublish": true,
  "canSubscribe": true,
  "credentialsConfigured": false
}
```

الحقول الآمنة هي `serverUrl` و`token` و`expiresAt` و`role` و`participantRole` و`canPublish` و`canSubscribe` و`credentialsConfigured` فقط. `serverUrl` هو عنوان LiveKit العام (`wss` في الإنتاج)؛ `credentialsConfigured = false` يعني أن بيانات الخادم لا تزال placeholders ويجب تحديثها في `.env`. التوكن مُوقَّع على السيرفر بصلاحية قصيرة (`LIVEKIT_TOKEN_TTL`، افتراضي 600 ثانية)؛ على العميل تجديده وإعادة الاتصال قبل `expiresAt`. لا توجد حقول لإدخال أو لصق أي توكن أو معرّف يدوياً.

هوية المشارك `alif:<sessionId>:<userId>:<deviceId>` (حيث `deviceId` قيمة ثابتة للجهاز يرسلها العميل)، لكل جهاز مشارك مستقل. صلاحيات التوكن صريحة: `roomName` و`roomJoin: true` و`canPublish` و`canSubscribe: true` و`canPublishData: false` و`canUpdateOwnMetadata: false`؛ أي أن الأسئلة/المراسلة تمر عبر REST وقاعدة البيانات، **لا عبر قنوات بيانات LiveKit**. المضيف/المحاضر المُسند (ومدير المنصة إذا كان هو المحاضر المُسند) يحصل على `publisher` وينشر المايك والكاميرا، ويستبدل مصدر `ScreenShare` بين السبورة ومشاركة الشاشة عند الحاجة؛ طاقم المدرسة (`COHOST`) والطلاب (`LEARNER`) يحصلون على `subscriber` ويشتركون فقط. فقط عندما يعمل السيرفر بـ `NODE_ENV=development` مع `ALIF_DEV_OPEN_LIVE=true` يُسمح بإصدار التوكن للقاءات `SCHEDULED` أو `ENDED` وللمستخدمين خارج نطاق ظهور اللقاء لتسهيل الاختبار؛ بوابة الترخيص/المقاعد/التعيين لا تُخفَّف، ولا يمنح هذا الخيار أي مستخدم غير مدير المنصة سياق قاعدة بيانات أوسع (RLS يبقى سارياً).

إصدار الرمز يخضع لنفس بوابة الترخيص والمقاعد والتعيين المستخدمة في محتوى الدورة:

- المحاضر المُسند يحصل دائماً على `publisher`، ولا يحتاج تعييناً شخصياً، لكنه يخضع لترخيص نشط وسعة متاحة.
- مدير المدرسة والمعلم لا يحتاجان تعييناً، ويخضعان لترخيص نشط وسعة متاحة.
- الطالب يحتاج تعييناً صالحاً ضمن المقاعد؛ يُمنع برسالة `لم يتم تعيينك لهذه الدورة` أو `تم تجاوز عدد المقاعد المرخصة لهذه الدورة`.
- مدير المنصة يتجاوز البوابة بالكامل.

طلب التوكن للطالب يسجّل أيضاً حضوره الفعلي في `LiveAttendance` (صف واحد لكل `(sessionId, studentId)` يُحدَّث عند كل تجديد). عند مغادرة الغرفة يُختم وقت الانضمام:

### `POST /live/sessions/:id/attendance/leave`

يختم `leftAt` لحضور الطالب الحالي، ويمكن تكراره بلا تأثير مزدوج (idempotent). يُعيد `{ "count": 1 }` للطالب و`{ "count": 0 }` للموظفين. يتطلب مصادقة؛ لا توجد حقول لإدخال الحضور يدوياً، ويظهر الحضور لاحقاً في ملف الطالب وصفحة المدرسة.

### `POST /live/recordings/webhook` (عام، موقّع)

يستدعيه خادم LiveKit عند أحداث الغرفة و Egress. يجب تسجيل عنوان HTTPS عام يشير إلى `/api/v1/live/recordings/webhook` في نشر LiveKit؛ التوقيع يُتحقق عليه من **البايتات الخام** للجسم عبر ترويسة `Authorization` (JWT موقّع بـ SHA-256؛ تُقبل بادئة `Bearer`) باستخدام `LIVEKIT_WEBHOOK_SECRET` أو `LIVEKIT_API_SECRET` إن لم يُضبط الأول. إعادة تسلسل JSON قبل التحقق تُبطل التوقيع؛ الجسم غير الموقّع يُرفض بـ `401`. الأسرار تبقى على السيرفر ولا تظهر في الاستجابة أو السجلات.

مثال حدث egress مكتمل:

```json
{
  "event": "egress_ended",
  "egressInfo": {
    "egressId": "...",
    "roomName": "alif-...",
    "status": "EGRESS_COMPLETE",
    "fileResults": [{ "filename": "live-recordings/<sessionId>/<uuid>.mp4" }]
  }
}
```

الاستجابة:

```json
{ "status": "processed" | "duplicate" | "ignored", "event": "...", "egressId": "...", "eventId": "uuid" }
```

- أحداث `egressInfo` تُطابق الجلسة عبر `roomName`، وتُخزَّن في `LiveRecordingEvent` بمفتاح تجزئة `sha256` من `egressId` و`status` و`event` لمنع التكرار (idempotency). حالة التحكم في `recording:control:<sessionId>` تحمل `phase` و`generation` و`segments` و`finalKey` وسلسلة الربط `sessionId` و`schoolId` و`courseId` و`retentionUntil` للتدقيق والتنظيف. في الصفوف القديمة بلا `schemaVersion: 2` يبقى السلوك السابق: `EGRESS_COMPLETE` ينشئ درس `LIVE_RECORDING` مرتبطاً بـ `liveSessionId` ويحدّث `recordingKey`. أما المقاطع الجديدة فتُسجَّل مفاتيحها على `segments` دون إنشاء درس؛ الدرس الواحد يُنشأ بعد الإيقاف النهائي واكتمال الدمج. اسم ملف Egress يبقى داخلياً وتشغيله عبر `/playback`.
- أحداث `participant_joined` / `participant_left` تُحدّث `LiveAttendance` من سمات التوكن (`userId` و`sessionId` و`deviceId` و`participantRole`)؛ لا تُستخدم أحداث وهمية لمنح صلاحية.
- الأحداث غير المدعومة تعود بـ `ignored` دون إنشاء درس. لا توجد نقطة `GET` للتحقق من هذا الـ webhook.

### التحكم بالتسجيل (مدير المنصة / المحاضر المُسند / أدمن المدرسة)

تتطلب مصادقة وصلاحية إدارة على اللقاء، مع قراءة الجلسة داخل معاملة `withDb` محكومة بـ RLS قبل أي استدعاء Egress. حالة التحكم تُحفظ في `LiveRecordingEvent` بالمفتاح `recording:control:<sessionId>`؛ البدء/الإيقاف المؤقت/الاستئناف/الإيقاف النهائي متكررة دون تأثير مزدوج (idempotent). `state` يُعيد `phase` و`generation` و`segmentCount` و`status` و`startedAt` و`stoppedAt` و`finalKey` عند توفره.

| الطريقة | المسار | الوصف |
| --- | --- | --- |
| POST | `/live/sessions/:id/recording/start` | بدء Egress؛ إن كانت المرحلة `PAUSED` يستأنف بمقطع جديد ويُعيد `status: resumed`. وإلا يُعيد `started \| already_active` مع `state` و`requestId`. عند امتلاء السعة `503` مع `Retry-After` و`EGRESS_LIMIT_REACHED`، وعند انتهاء المهلة `504` و`EGRESS_REQUEST_TIMEOUT` |
| POST | `/live/sessions/:id/recording/pause` | إيقاف المقطع الحالي مؤقتاً؛ يُعيد `status: paused \| already_paused` مع `state`، وتبقى المرحلة `PAUSED` بانتظار الاستئناف |
| POST | `/live/sessions/:id/recording/resume` | استئناف صريح بمقطع جديد؛ يُعيد `status: resumed` أو `409` إن لم تكن المرحلة `PAUSED` |
| POST | `/live/sessions/:id/recording/stop` | إيقاف نهائي؛ يُعيد `status: stopped \| finalizing \| already_stopped`. يُحفظ الملف النهائي بعد دمج المقاطع، لا عند نداء الإيقاف نفسه |
| GET | `/live/sessions/:id/recording/status` | الحالة من Egress للمقطع النشط فقط، مع بقاء مراحل الإيقاف/الدمج محلية؛ يُعيد `credentialsConfigured` |

تحتاج هذه المسارات إلى `LIVEKIT_URL` و`LIVEKIT_API_KEY` و`LIVEKIT_API_SECRET` (تبقى على السيرفر)، وعامل Egress منفصل مع Redis مشترك، و`EGRESS_S3_BUCKET` و`EGRESS_S3_REGION` للملفات؛ يُفضَّل دور IAM على العامل، أما `EGRESS_S3_ACCESS_KEY` / `EGRESS_S3_SECRET_ACCESS_KEY` فللتطوير المحلي فقط. دمج المقاطع يحتاج ffmpeg/ffprobe على الخادم وصلاحية S3 للقراءة والكتابة؛ الضبط عبر `LIVE_RECORDING_FFMPEG_PATH` و`LIVE_RECORDING_FFPROBE_PATH` و`LIVE_RECORDING_MERGE_TIMEOUT_MS` و`LIVE_RECORDING_MERGE_DIR`. لا تُعرض مفاتيح أو مسارات التخزين في الاستجابة أو السجلات. تفاصيل النشر والاختبار في `docs/LIVEKIT_TESTING.md`.

### التفاعل داخل اللقاء (REST/DB، بلا قنوات بيانات)

الأسئلة والأيدي المرفوعة والإشراف والملخص محفوظة في قاعدة البيانات ويُقرأ منها عبر REST (استطلاع دوري في العميل)؛ صلاحيات التوكن تمنع نشر بيانات عبر LiveKit (`canPublishData: false`). قراءة الجلسة تمر عبر `withDb` وRLS، بينما الكتابة الموثوقة بعد التحقق تمر عبر `withSystem`.

| الطريقة | المسار | الوصف |
| --- | --- | --- |
| POST / GET | `/live/sessions/:id/questions` | طرح سؤال / قائمة الأسئلة مع `after` و`limit` (حد أقصى 50) |
| PATCH | `/live/sessions/:id/questions/:questionId` | إشراف: `ANSWER` أو `HIDE` أو `REMOVE` مع تدقيق |
| POST / DELETE / GET | `/live/sessions/:id/hands` | رفع اليد / إنزالها / قائمة الأيدي المفتوحة |
| DELETE | `/live/sessions/:id/hands/:userId` | إنزال يد مشارك بواسطة المحاضر أو إدارة المدرسة |
| POST | `/live/sessions/:id/participants/:userId/remove` | إزالة مشارك مع سبب اختياري |
| GET | `/live/sessions/:id/summary` | ملخص محدود بعدد المشاركين والأسئلة والأيدي حسب الدور والحالة |
| POST | `/live/sessions/:id/attendance/leave` | ختم وقت المغادرة (والمسار القديم `/live/sessions/:id/leave` يعمل كبديل) |

إزالة المشارك تضبط `removedAt` و`leftAt`، فتمنع تجديد التوكن وكل تفاعلات REST اللاحقة (استجابة `403`)، وتفصل **كل** الأجهزة المطابقة للهوية `alif:<sessionId>:<userId>:` أو سمة `userId` في الغرفة، وليس الجهاز الذي أرسل الطلب فقط. لا يمكن إزالة المحاضر المُسند. السبورة في البث هي مصدر فيديو محلي من Excalidraw يُنشر على الغرفة كمسار `ScreenShare`؛ لا توجد نقطة API منفصلة لها ولا حالة تعاونية مشتركة.

---

## البحث العام — `/search`

### `GET /search?q=<text>`

بحث عام واحد للوحة الإدارة فقط، يبحث في الدورات والطلاب ومدربي المدرسة والفواتير والمدارس. يتطلب مصادقة؛ `q` إلزامي بعد قصّ المسافات، طوله من 2 إلى 80 حرفاً، والمطابقة غير حساسة للحالة. كل مجموعة محدودة بـ 8 نتائج، وترتيبها حسب الأحدث.

| الدور | المجموعات المتاحة |
| --- | --- |
| `PLATFORM_OWNER` | الدورات (بما فيها المسودات)، الطلاب، المدربون، الفواتير، المدارس — كل المدارس |
| `SCHOOL_ADMIN` | كل المجموعات، مقصورة على مدرسته؛ الدورات المنشورة فقط |
| `SCHOOL_TEACHER` | الدورات والطلاب والمدربون؛ لا فواتير ولا مدارس |
| `PLATFORM_INSTRUCTOR` | الدورات المنشورة فقط |
| `STUDENT` | لا يستخدم لوحة الإدارة؛ الاستعلام يُعيد مجموعات فارغة إن حمل توكن طالب |

«المدربون» هنا هم أعضاء الفريق المدرسي (`SCHOOL_ADMIN` / `SCHOOL_TEACHER`)، وليسوا مدرسي المنصة في `/live/instructors`؛ الغرض إيجاد موظف المدرسة لتعديل ملفه أو الوصول إلى لقاءات مدرسته. كل البيانات محكومة بـ RLS، ولا تُعاد كلمات مرور أو توكنات أو مفاتيح وسائط خام أو أسماء غرف `roomName`؛ أغلفة الدورات تمر عبر `/media/:key` الآمن.

```json
{
  "query": "ألف",
  "groups": {
    "courses": [
      { "id": "uuid", "title": "أساسيات البرمجة", "status": "PUBLISHED", "targetAudience": "المبتدئون", "coverUrl": "/media/<key>" }
    ],
    "students": [
      { "membershipId": "uuid", "schoolId": "uuid", "name": "طالب", "email": "student@example.com", "studentCode": "ALF-XXXX-XXXX", "className": "الأول أ", "schoolName": "مدرسة ألف" }
    ],
    "trainers": [
      { "membershipId": "uuid", "schoolId": "uuid", "userId": "uuid", "name": "معلم", "email": "teacher@example.com", "role": "SCHOOL_TEACHER", "status": "ACTIVE", "createdAt": "2026-11-25T00:00:00.000Z", "schoolName": "مدرسة ألف" }
    ],
    "invoices": [
      { "id": "uuid", "number": "INV-1001", "status": "PAID", "totalHalalas": 115000, "schoolName": "مدرسة ألف" }
    ],
    "schools": [
      { "id": "uuid", "name": "مدرسة ألف", "code": "ALF", "status": "ACTIVE" }
    ]
  }
}
```

البحث مدعوم بفهارس `pg_trgm` GIN على الأعمدة النصية المستخدمة في `ILIKE '%q%'`. النقرة على نتيجة تفتح التفاصيل المناسبة في لوحة الإدارة: الدورة صفحة التفاصيل، الطالب ملف الطالب، المدرسة ملف المدرسة، الفاتورة نافذة الفاتورة في «الفوترة والتراخيص»، والمدرب تبويب «الفريق المدرسي» مع نافذة تعديله أو إجراء ثانوي «لقاءات المدرسة».

---

## الإشعارات — `/notifications` و`/ws`

كل الإشعارات مملوكة للمستخدم (`userId`) ومحمية بـ RLS؛ لا يمكن للمستخدم قراءة إشعارات غيره أو حذفها. الحمولة تحتوي على معرّفات وتلميح توجيه فقط، ولا تحمل كلمات مرور أو رموز طلاب أو توكنات أو مفاتيح وسائط أو أسماء غرف `roomName`.

### نقاط REST (تتطلب المصادقة)

| الطريقة | المسار | الوصف |
| --- | --- | --- |
| `GET` | `/notifications?cursor=<uuid>&limit=20&unreadOnly=true` | صفحة إشعارات الأحدث أولاً؛ `limit` من 1 إلى 100، و`nextCursor` للصفحة التالية |
| `GET` | `/notifications/unread-count` | عدد غير المقروءة `{ "count": n }` |
| `GET` | `/notifications/since?after=<ISO>` | إشعارات بعد وقت معروف (لتعويض انقطاع WebSocket) |
| `PATCH` | `/notifications/:id/read` | تعليم إشعار كمقروء |
| `POST` | `/notifications/read-all` | تعليم كل الإشعارات كمقروءة `{ "updated": n }` |
| `DELETE` | `/notifications/:id` | حذف إشعار واحد `{ "deleted": true }` |
| `GET` | `/notifications/push/web-config` | `{ "enabled": bool, "publicKey": string\|null }`؛ `enabled=false` إن لم يُضبط مفتاحا VAPID |
| `POST` | `/notifications/push/subscribe` | تسجيل اشتراك دفع: `{ "platform":"WEB", "token":"<endpoint>", "endpoint":"...", "keys":{"p256dh":"...","auth":"..."} }` أو `{ "platform":"EXPO", "token":"ExpoPushToken[...]" }`. الرمز مملوك للمستخدم الذي سجّله؛ محاولة تسجيل رمز يعود لمستخدم آخر تُعيد `403 FORBIDDEN` ولا تنقل الملكية، بينما يستطيع صاحبه إعادة تسجيله وتحديث بياناته |
| `DELETE` | `/notifications/push/subscribe` | إلغاء الاشتراك `{ "token": "..." }`؛ يحذف التسجيل المملوك للمستخدم فقط، فيصبح الرمز متاحاً لحساب لاحق على الجهاز نفسه. تسجيل الخروج في لوحة الإدارة يستدعي هذا الحذف بصلاحية المالك قبل إلغاء جلسة التحديث، فلا يبقى اشتراك المتصفح محجوزاً للحساب السابق |

شكل الإشعار:

```json
{
  "id": "uuid",
  "type": "LIVE_STARTING",
  "category": "LIVE",
  "title": "اللقاء يبدأ قريباً",
  "body": "لقاء «أساسيات البرمجة» يبدأ خلال دقائق.",
  "payload": { "route": { "tab": "live", "sessionId": "uuid", "schoolId": "uuid" }, "sessionId": "uuid" },
  "readAt": null,
  "createdAt": "2026-11-26T10:00:00.000Z",
  "schoolId": "uuid",
  "announcementId": "uuid"
}
```

`announcementId` يظهر فقط على الإشعارات الناتجة عن إعلان، ويبقى `null` لبقية الأنواع؛ به تُحسب إحصاءات التسليم والقراءة دون جدول سجل تسليم منفصل.

تلميح التوجيه `payload.route.sessionId` يفتح تفاصيل اللقاء مباشرة في لوحة الإدارة؛ التلميحات غير المعروفة تُهمَل بأمان وتبقى الواجهة على حالتها الحالية.

### WebSocket مشترك

الاتصال على `ws(s)://<API_HOST>/ws` (في نفس أصل API، وليس تحت `/api/v1`). أول رسالة من العميل يجب أن تكون:

```json
{ "type": "auth", "token": "<accessToken>" }
```

ثم تُرسل الأحداث بالشكل `{ "id": "uuid", "type": "...", "data": {...}, "createdAt": "ISO" }`. لا تُرسل أي بيانات حساسة في القناة. أحداث الإشعارات:

- `notification:new` — بيانات `NotificationDto` كاملة؛ الواجهة تضيفها للقائمة وتزيد العدّاد.
- `notification:read` — `{ "id", "readAt" }`.
- `notification:unread-count` — `{ "count" }`.

القناة عامة ومصمَّمة لإعادة استخدامها في المراسلة لاحقاً: غرف `user:<userId>` و`session:<refreshSessionId>`، ونبض `ping/pong` كل `WS_HEARTBEAT_MS`. عند إلغاء جلسة (خروج، تغيير إيميل/كلمة مرور، إنهاء جلسة) تُغلق كل مقابس تلك الجلسة برمز `4001`.

### الأحداث والمجدول

تُنشأ إشعارات فورية بعد نجاح العمليات المؤثرة: جدولة لقاء وبدءه وتوفر تسجيله، إنشاء/حذف تكليف، تسليم/تقييم واجب، طلب وصول وقراره، إصدار فاتورة وتسجيل دفعة وتفعيل ترخيص، إنشاء/تعديل موظف، إعادة توليد رمز طالب، استيراد طلاب، تحديث ملف المدرسة، والتغييرات الأمنية للحساب. وتُرسَل الآن `LIVE_UPDATED` و`LIVE_CANCELLED` فعلياً عند تعديل موعد لقاء أو إلغائه؛ تُرسَل الإشعارات بعد التزام المعاملة فقط، ولكل لقاء في دفعة ناجحة إشعار `LIVE_SCHEDULED` خاص به.

فاصل [`NOTIFICATION_SCAN_MS`] افتراضي 60 ثانية يرسل تنبيهات مبنية على الوقت: لقاء يبدأ خلال 10 دقائق، تكليف مستحق خلال يوم أو متأخر خلال يوم، فاتورة مستحقة خلال يوم، دفعة `PENDING` بسبب `dueAt` خلال اليوم التالي أو متأخرة بيوم واحد (`INSTALLMENT_DUE` بعنواني «دفعة مستحقة قريباً» و«دفعة متأخرة بانتظار الاعتماد»، و`dedupeKey` مقيد بـ `dueAt` لا `receivedAt`)، ترخيص ينتهي خلال 7 أيام أو انتهى فعلاً، مع تنظيف الإشعارات المنتهية والأقدم من `NOTIFICATION_RETENTION_DAYS`. كل إشعار لديه `dedupeKey` ثابت لمنع التكرار عند إعادة التشغيل أو تداخل الفحوصات. عند انتهاء ترخيص تُحفظ حالته في قاعدة البيانات كـ `EXPIRED` مع عنصر عمل في `NotificationOutbox` داخل المعاملة نفسها، ثم تُدرج صفوف `Notification` في فحص لاحق قبل حذف عنصر الطابور؛ إن توقف الخادم أو فشل الإدراج تبقى المهمة قابلة لإعادة المحاولة بفضل `dedupeKey` الثابت دون تكرار. هذا الطابور لإعادة المحاولة فقط لا سجل تسليم، وصندوق المستخدم هو `Notification`. منع الوصول في `evaluateCourseAccess` يعتمد على تاريخ الانتهاء ولا يتغير.

Web Push يحتاج `VAPID_PUBLIC_KEY` و`VAPID_PRIVATE_KEY` معاً، وإلا يبقى معطلاً. إشعارات Expo تُرسل عند تسجيل توكن صالح من التطبيق؛ بيانات الدفع تحتوي `notificationId` و`type` و`category` و`route` فقط. يفحص المجدول أيضاً الإعلانات المستحقة: يضع علامة `SENDING` على الصفوف المستحقة بتحديث مشروط، ثم يستخدم `notifyUsers` نفسه؛ أي `SENDING` باقٍ لأكثر من 5 دقائق يُعاد محاولته، و`dedupeKey` بالصيغة `announcement:<uuid>` يمنع تكرار الإشعارات.

---

## الإعلانات الموجهة — `/announcements`

مدير المنصة أو أدمن المدرسة فقط (بلا صلاحية ثابتة جديدة). لا يستطيع أدمن المدرسة استهداف جمهور عام للمنصة ولا مدرسة أخرى؛ يرفض الخادم ذلك بـ `403` قبل أي كتابة.

| الطريقة | المسار | الوصف |
| --- | --- | --- |
| `POST` | `/announcements/preview` | معاينة `{ "count", "sample", "audienceLabel" }` دون إنشاء إعلان؛ `{ "id", "name" }` في العينة حتى 5 مستلمين |
| `POST` | `/announcements` | إنشاء وإرسال فوري إن لم يُعطَ `scheduledAt`، أو جدولته إن كان تاريخاً مستقبلياً |
| `GET` | `/announcements?schoolId=<uuid>&status=SENT&page=1&pageSize=10` | سجل مُرقّم؛ أدمن المدرسة مقيد بمدرسته حتى لو أرسل `schoolId` آخر |
| `GET` | `/announcements/:id` | تفاصيل الإعلان مع `{ "delivered", "read", "unread", "readRate" }` |
| `GET` | `/announcements/:id/message` | النص الكامل `{ "id", "title", "body", "sentAt" }` لمن يملك إيصال إشعار بهذا الإعلان؛ متاح لكل الأدوار بلا صلاحية إدارة، ويُرفض بـ `404` لمن لا إيصال لديه |
| `PATCH` | `/announcements/:id` | تعديل كامل للإعلان `SCHEDULED` فقط، مع موعد مستقبلي إلزامي |
| `POST` | `/announcements/:id/cancel` | إلغاء `SCHEDULED` فقط؛ يمنع المجدول لاحقاً من إرساله |
| `DELETE` | `/announcements/:id` | حذف `SCHEDULED` أو `CANCELLED` فقط؛ يُرفض حذف إعلان أُرسل أو قيد الإرسال |

شكل الإنشاء/المعاينة:

```json
{
  "title": "عنوان الإعلان",
  "body": "نص الإعلان",
  "audience": "SCHOOL_ROLE",
  "schoolId": "uuid",
  "schoolRole": "STUDENT",
  "scheduledAt": "2026-12-01T10:00:00.000Z"
}
```

القيم المقبولة لـ `audience`: `PLATFORM_ALL` و`PLATFORM_ROLE` و`SCHOOL_ALL` و`SCHOOL_ROLE` و`CLASS_GROUP` و`COURSE_RUN`. يلزم `platformRole` للحالة الثانية، و`schoolId` لجمهور المدرسة، و`classGroupId`/`courseRunId` للصف/المجموعة التدريبية. تُحفظ لقطة المحتوى والجمهور في صف `Announcement`، بينما تبقى الإيصالات صفوف `Notification` تحمل `announcementId`؛ لا يوجد جدول تسليم منفصل، ولا يمكن تعديل إعلان أُرسل. تُكتب حقول الجمهور غير المُرسَلة في `PATCH` صراحةً كـ `null`، فلا يرث البث العام مدرسةً أو صفاً سابقاً؛ والتعديل والحذف مشروطان بالحالة وقت الكتابة، وإن سرق المجدول الصف بعد فحص الصلاحية قبل التنفيذ يُعاد `409`. تحمل إشعارات الإعلان `announcementId` في مسارها، وتفتح اللوحة النص الكامل عبر `GET /:id/message` بشرط إيصال باسم المستخدم، دون حاجة إلى صلاحية إدارة.

---

## سجل التدقيق — `/audit`

### `GET /audit?from=<iso>&to=<iso>&actorId=<uuid>&action=<نص>&targetType=<نص>&targetId=<نص>&schoolId=<uuid>&page=1&pageSize=20`

قراءة مُرقّمة لأحداث `AuditLog` مرتبة تنازلياً بالتاريخ. الفلاتر اختيارية وتُجمع بـ `AND`: نطاق زمني ISO (`from` قبل `to`)، معرّف الفاعل، اسم الإجراء (`action` بحث جزء غير حساس لحالة الحروف)، نوع الهدف ومعرّفه، والمدرسة. الاستجابة `{ items, total, page, pageSize, totalPages }`، وكل عنصر `{ id, action, targetType, targetId, actorId, actorName, schoolId, createdAt, metadata }`.

لا توجد صلاحية ثابتة جديدة: مدير المنصة يرى كل المدارس ويمكنه التصفية بـ `schoolId`، وأدمن المدرسة يرى سجل مدرسته فقط ويُرفض عند إرسال `schoolId` لمدرسة أخرى (`403`)؛ المعلمون والطلاب وموظفو المنصة غير المالكين يُرفضون (`403`)، وغير المصادَّق عليهم (`401`). تُعرض من `metadata` مفاتيح رقمية/نصية/منطقية غير حساسة عبر قائمة سماح ثابتة (`from`، `to`، `reason`، `role`، `status`، `count`، وغيرها)؛ كل ما عداها — بما فيه التوكنات وتجزئات كلمات المرور والكائنات المتداخلة — يُحذف قبل الإرسال. التاريخ والتفاصيل للعرض فقط، ولا تُعدَّل السجلات.

## المراقبة التشغيلية — `/health` و `/monitoring`

### `GET /health` (عام)

فحص حيوية مع فحص جاهزية فعلي لقاعدة البيانات عبر `SELECT 1`. الاستجابة عند النجاح `{ "status": "ok", "db": "ok", "timestamp": "..." }` مع HTTP 200، وعند تعذّر الاتصال `{ "status": "degraded", "db": "unavailable", "timestamp": "..." }` مع HTTP 503. لا تُعاد رسالة الخطأ أو أي تفصيل اتصال/سر.

### `GET /monitoring` (مدير المنصة فقط)

تشخيصات قراءة فقط بلا حمولات أو أسرار، وتُحدَّث في لوحة Overview كل دقيقة:

```json
{
  "timestamp": "2026-11-29T06:00:00.000Z",
  "scheduler": {
    "intervalMs": 60000,
    "announcements": { "SCHEDULED": 2, "SENDING": 0, "SENT": 5, "CANCELLED": 1 },
    "staleSending": 0,
    "outboxPending": 3,
    "outboxRetries": 0
  },
  "recovery": { "expiredLicenses": 1, "expiredContracts": 0 }
}
```

`intervalMs` هو `NOTIFICATION_SCAN_MS` المضبوط؛ `staleSending` يحسب إعلانات `SENDING` الأقدم من خمس دقائق، و`outboxRetries` عدد عناصر طابور الإعادة التي جرّبت أكثر من محاولة. التراخيص/العقود المنتهية تُحسب من صفوف `ACTIVE` التي مضى `expiresAt`/`endDate` لها. لا تُكشف رسائل الأخطاء ولا مفاتيح التخزين ولا بيانات الإشعارات نفسها؛ الأدمن المدرسي والموظفون يُرفضون بـ `403`.

## التصدير الإداري — `/exports`

أربعة ملفات CSV بترويسة عربية وأرقام لاتينية، وUTF-8 BOM مع فواصل CRLF وخلايا مقتبسة لمقاومة حقن الصيغ في جداول البيانات. كل تصدير يُعاد بـ `Content-Type: text/csv; charset=utf-8` و`Cache-Control: private, no-store`، ويُسجَّل حدث `ADMIN_EXPORTED` في `AuditLog` بـ `metadata: { kind, rows }` فقط (لا تُسجَّل بيانات الصفوف). جميع التصديرات تعيد استخدام خدمات القوائم نفسها بكل فلاترها وحراسها، وتجمع كل الصفحات دفعاتٍ من 100 صف لكل طلب، فلا يقتصر التصدير على صفحة واحدة.

| الطريقة | المسار | الصلاحية | الفلاتر | الترويسة |
|---|---|---|---|---|
| GET | `/exports/staff.csv` | `STAFF_READ` | `q`، `role`، `status` (كما في `GET /staff`) | الاسم، البريد الإلكتروني، الدور، الحالة، تاريخ الإنشاء |
| GET | `/exports/schools.csv` | `SCHOOL_MANAGE` | لا فلاتر (كما في `GET /schools`) | الاسم، الكود، الحالة، رقم الضريبة، العنوان، عدد الأعضاء/التراخيص/الفواتير، تاريخ الإنشاء |
| GET | `/exports/schools/:schoolId/members.csv` | نطاق المدرسة نفسها | `role`، `classGroupId` (كما في `GET .../members`) | الاسم، البريد الإلكتروني، الدور، الحالة، الصف، تاريخ الانضمام |
| GET | `/exports/schools/:schoolId/classes.csv` | نطاق المدرسة نفسها | `q` (كما في `GET .../classes`) | الاسم، المرحلة، عدد الطلاب، عدد التكليفات، تاريخ الإنشاء |

لا يتضمن تصدير الأعضاء رمز دخول الطالب (`studentCode`) ولا أي حقل بيانات اعتماد. أدمن مدرسة أخرى أو طالب/معلم يحصل على `403`، وغير المصادَّق عليه `401`. تستخدم الواجهة `apiDownload` مع نفس معاملات البحث المعروضة، وتزر «تصدير CSV» في صفحات الفريق والمدارس والأعضاء/الصفوف.

---

## التقارير — `/reports`

وحدة قراءة فقط مبنية على السجلات غير القابلة للتعديل الموجودة؛ لا جداول أو ترحيلات أو صلاحيات ثابتة جديدة. تُحدد الأعمدة وترتيبها في الخادم، وتُعاد ترويساتها عربية مع أرقام لاتينية.

| `:kind` | السؤال الذي يجيب عنه التقرير |
| --- | --- |
| `students` | من أكمل ماذا، وما درجاته وحضوره لكل طالب؟ |
| `schools` | ما حجم المدرسة ووضعها التشغيلي والمالي والترخيصي؟ |
| `classes` | كيف أداء الصف وتاريخ ترقيته، مع احترام عضوية المجموعات المجمدة؟ |
| `courses` | كيف الإنجاز والنتائج عبر المجموعات؟ |
| `instructors` | ما حجم لقاءات المحاضر وحضوره ونتائج مجموعاته؟ |
| `sessions` | من حضر، كم نشاطاً أُطلق، وهل يوجد تسجيل؟ |
| `activities` | ما نتائج الأنشطة من اللقطة المجمدة دون كشف الإجابات؟ |
| `groups` | كيف أداء المجموعة التدريبية وأعضاؤها المجمدون؟ |
| `financial` | ما الفواتير والمدفوعات والأرصدة بالهللات؟ |
| `licensing` | ما التراخيص والمقاعد والعقود والتجديدات؟ |

### `GET /reports/:kind` و `GET /reports/:kind.csv`

الفلاتر الاختيارية المشتركة: `schoolId` و`classGroupId` و`courseRunId` و`courseId` و`instructorId` و`studentId` و`from` و`to` (ISO) و`page` و`pageSize`. القيمة `YYYY-MM-DD` في `from` تعني بداية ذلك اليوم (UTC)، وفي `to` تغطي اليوم كاملاً عبر حد حصري هو بداية اليوم التالي؛ أما الطابع الزمني الصريح فيبقى مقارنةً شاملة عند اللحظة نفسها (`lte`). تُطبَّق القاعدة نفسها على فلاتر `completedAt` المستقلة، فاختيار اليوم نفسه في الحقلين لا يُفرغ التقرير. يطبّق كل تقرير ما يناسبه من هذه الفلاتر، وتُرفض مفاتيح الاستعلام غير المعروفة بـ `400`. الاستجابة JSON: `{ kind, columns, items, total, page, pageSize, totalPages }`، حيث `columns` قائمة `{ key, label, numeric? }` وكل صف يحتوي على مفاتيحها فقط. مسار CSV مُسجَّل قبل `/:kind` ويستخدم `utils/csv.ts` نفسه (BOM وCRLF وخلايا مقتبسة وحماية من حقن الصيغ)، ويكتب `ADMIN_EXPORTED` بـ `{ kind, rows }` و`targetType: "Report"` فقط.

النطاق ثابت في `resolveReportScope` قبل أي قراءة عبر `withSystem`: مدير المنصة يرى كل المدارس أو مدرسة واحدة بـ `schoolId`؛ موظفو `SCHOOL_MANAGE`/`FINANCE_MANAGE` يجب أن يرسلوا `schoolId` وإلا `400`؛ أدمن المدرسة ومعلمها محصوران بمدرستهما ويُرفض إرسال `schoolId` لمدرسة أخرى بـ `403`؛ المعلم يرى التقارير التعليمية فقط وتُرفض تقارير `schools` و`financial` و`licensing` بـ `403`. غير المصادَّق عليه `401`.

لا تُعاد أبداً مواصفات الإجابات أو إجابات الطلاب أو `groupContext` أو أسماء غرف اللقاءات أو مفاتيح التسجيل أو رموز دخول الطلاب أو مفاتيح التخزين الخام. يقرأ تقرير الأنشطة من `definitionSnapshot` العنوان والنوع وعدد الأسئلة فقط، ويُجمَّع حسب `lessonId` المجمد مع النوع ووضع التنفيذ حتى لا تندمج دروس مختلفة تحمل عنواناً احتياطياً متطابقاً. ويحوّل `LiveSession.recordingKey` إلى `hasRecording` منطقية. يحسب تقرير التراخيص `assignedSeats` من `listEffectiveStudentIds` نفسها المستخدمة في فحص السعة: اتحاد الطلاب النشطين المُسنَدين مباشرةً أو عبر صفوف مُسنَدة، دون عضوية المجموعات التدريبية المجمدة، وبمفتاح `(schoolId, courseId)` فلا تُخلط مقاعد مدرستين تشتركان في الدورة نفسها. تجمع الواجهة هذه النقاط في تبويب «التقارير» باتجاه RTL وجدول تبني أعمدته من الاستجابة.

---

## أمثلة سريعة

```bash
TOKEN=$(curl -s -X POST http://localhost:4000/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"owner@alif.local","password":"ChangeMe123!"}' | jq -r .accessToken)

curl -s http://localhost:4000/api/v1/schools -H "Authorization: Bearer $TOKEN"
curl -s http://localhost:4000/api/v1/library/courses -H "Authorization: Bearer $TOKEN"
curl -s http://localhost:4000/api/v1/live/sessions -H "Authorization: Bearer $TOKEN"
```

---

## الأفراد — الهوية والحسابات `/storefront` و`/auth/individual` (قناة «ألف للأفراد»)

قناة الشراء الفردي (الخطة الموحدة PR-1): حساب مشترٍ منفصل تماماً عن مستخدمي المدارس (`DirectCustomer`) يُصدَّق بالبريد وكلمة المرور، وملفات تعلّم مملوكة له (`LearnerProfile`)، وجلسة متعلّم مستقلة عبر التوكن نفسه الذي يستخدمه طلاب المدارس بعد اختيار الملف. **الطلاب الفرديون لا يستخدمون رمز الدخول إطلاقاً.**

- توكن المشتري (`scope: 'customer'`) سطح مصادقة مستقل: يرفضه `requireAuth` ويرفض توكن الموظفَ `requireCustomer`، وتُعاد قراءة الجلسة من قاعدة البيانات في كل طلب.
- إيقاف القناة كلياً: `INDIVIDUALS_ENABLED=false` فيعود كل مسارات القناة `403` «الخدمة غير متاحة مؤقتاً» دون المساس بأي بيانات.
- حماية التخمين: حد معدل أضيق على مسارات المصادقة (30 طلباً/15 دقيقة لكل IP خارج الاختبارات) مع إقفال تدريجي داخل الذاكرة لكل بريد مشترٍ ولكل رمز طالب مدرسي بعد 5 محاولات فاشلة (`429 TOO_MANY_ATTEMPTS`)، ورسائل خطأ موحدة لا تكشف وجود البريد.
- كل حدث هوية يُسجَّل في `AuditLog` بعمود الفاعل الجديد `actorCustomerId` (الفاعل الموظف أصبح يقبل `null`).

### `POST /storefront/auth/signup` (عام)

```json
{ "email": "buyer@example.com", "password": "••••••••", "name": "اسم المشتري", "phone": "05...", "policyVersion": "2026-12-11" }
```

ينشئ الحساب مع لقطة قبول الشروط وسياسة الخصوصية (`policyVersion` يجب أن يطابق النسخة الحالية وإلا `400`)، ويصدر جلسة مشترٍ، ويرسل رابط تأكيد البريد. الاستجابة `201`:

```json
{ "accessToken": "...", "refreshToken": "...", "needsVerification": true, "customer": { "id": "uuid", "email": "buyer@example.com", "name": "اسم المشتري", "phone": null, "emailVerifiedAt": null, "policyVersion": "2026-12-11", "createdAt": "..." } }
```

> التوكن الخام للتأكيد يظهر فقط داخل رابط البريد؛ لا يُعاد أبداً في أي استجابة API. البريد المكرر `409`.

### `POST /storefront/auth/verify-email` (عام)

```json
{ "token": "..." }
```

 يؤكد البريد (`204`)؛ الرابط أحادي الاستخدام وينتهي بعد 24 ساعة (`400` بعدها أو عند إعادة الاستخدام).

### `POST /storefront/auth/login` و`POST /auth/individual/login` (عام)

```json
{ "email": "buyer@example.com", "password": "••••••••" }
```

قبل تأكيد البريد يُعاد `403` «يجب تأكيد بريدك الإلكتروني أولاً». بعده يُعيد جلسة المشتري مع ملفاته:

```json
{ "session": { "accessToken": "...", "refreshToken": "...", "customer": { "...": "كما في signup" } }, "profiles": [ { "id": "uuid", "name": "ابني الأول", "grade": null, "userId": "uuid أو null", "createdAt": "..." } ] }
```

### `POST /auth/individual/select-profile` (توكن مشترٍ)

```json
{ "learnerProfileId": "uuid" }
```

يصدر جلسة المتعلّم الفردي: نفس شكل استجابة `/auth/student-login` تماماً (`schoolRole: "STUDENT"` مع عضوية مدرسة «التعلم الفردي — منصة ألف» التوافقية الداخلية — **بلا رمز دخول**) مع الحقلين الإضافيين `scope: "individual"` و`learnerProfileId`. تعمل هذه الجلسة على كل مسارات التعلم القائمة كما هي (الـ RLS وجلسة `requireAuth` لا يتغيران)، و`POST /auth/refresh` يعيد إصدار سياق الفردي بعد التحقق من ملكية الملف، وحذف الملف يُسقط جلساته فوراً. ملف غريب يُعاد `404` كأنه غير موجود.

### `GET /storefront/me` (توكن مشترٍ)

البيانات: `customer` كما في signup (مع `emailVerifiedAt`) و`profiles` كما في login.

### `GET|POST /storefront/me/learner-profiles` و `PATCH /storefront/me/learner-profiles/:id` (توكن مشترٍ)

إنشاء/تعديل ملفات التعلم (`name` و`grade` اختياري في التعديل)، بحد أقصى 10 ملفات لكل مشترٍ (`409` بعده). التعديل على ملف مشترٍ آخر `404`.

### `POST /storefront/auth/forgot-password` و`POST /storefront/auth/reset-password` (عام)

`forgot-password` يعيد `{ "sent": true }` دائماً — سواء وُجد البريد أم لا (لا يمكن تعداد الحسابات) — ويرسل رابط إعادة التعيين (ساعة واحدة، أحادي الاستخدام). `reset-password` يغيّر كلمة المرور (`204`) ويُنهي فوراً كل جلسات المشترٍ المفتوحة.

### `POST /storefront/auth/refresh` و`POST /storefront/auth/logout` (عام)

دوران توكن المشترٍ وإبطال الجلسة، بنفس دلالات `/auth/refresh` و`/auth/logout`.

> البنية: `DirectCustomer` و`CustomerRefreshToken` و`CustomerEmailToken` و`LearnerProfile` جداول جديدة بسياسات RLS حصرية بسياق المنصة، وعمود `RefreshToken.learnerProfileId` يحفظ انتماء جلسة المتعلّم لملفه. التجارة (الطلبات/الدفع النقدي/الفواتير) تُضاف في PR-3، والمسارات الإدارية في PR-6.

### الوصول للدورات عبر المستحقات (PR-2 من الخطة الموحدة)

جدول `CourseEntitlement` هو المصدر الوحيد لصلاحية الوصول لدى متعلمي «الأفراد»: صف واحد لكل منحة (شراء/تجديد/منح يدوي)، والقرار وقت التشغيل فقط: `startsAt <= now < expiresAt` و`revokedAt IS NULL` — لا مجدول يفتح أو يغلق الوصول، وانتهاء الصلاحية يخفي الدورة لكنه **لا يمس سجل التعلم إطلاقاً**. الإبطال موجّه دائماً إلى مصدره (عمود `sourceSeatId` يربط المنحة بمقعدها في الطلب) فلا تمس استعادةُ طلبٍ منحَ طلبٍ آخر.

- **المصرف الموحد**: `evaluateCourseAccess` يمرر أي طلب من مستأجر «التعلم الفردي» الداخلي إلى مستحقات المتعلم (سبب الرفض `NO_ENTITLEMENT` برسالة «لا توجد صلاحية فعّالة لهذه الدورة»)، بينما يبقى مسار المدارس (ترخيص + إسناد) كما هو حرفياً — اختبار `tests/access-golden.test.ts` يثبّت كل قرارات المدارس.
- **الاستكشاف**: قائمة دورات المتعلم الفردي تُبنى من مستحقاته (لا من تراخيص مدرسة)، وعدّاد المقاعد يظهر أصفاراً له لأنه مقياس تراخيص لا معنى له عنده.
- **تسجيلات اللقاءات**: تشغيل تسجيل لقاء لدورة مشتراة يجتاز فحص المستحق لا قواعد رؤية المدارس — فاللقاء قد يعود لأي مدرسة؛ وطالب المدرسة نفسها يبقى على مساره القديم دون تغيير.
- **عزل داخل المستأجر (D11)**: سياسات RLS قيدية (`AS RESTRICTIVE`) على `User` و`Attempt` و`AttemptRun` و`Submission` و`LessonCompletion` و`Progress` و`StudentAchievement` تجعل قاعدة البيانات نفسها تحصر كل متعلم فردي في صفوفه فقط — حتى لو أخطأ مسارٌ في الترشيح — مع سياسات قراءة مالك للمستحقات وملفات التعلم؛ سياقات المدارس ومنصة لا تتأثر إطلاقاً، والمقارنة نصية (`app_direct_user_ref()`) فلا يتحول أي سياق شاذ إلى أخطاء 500.

### التجارة — الكتالوج والطلبات والدفع النقدي `/storefront` (PR-3 من الخطة الموحدة)

الدفع النقدي هو طريقة الدفع الوحيدة في الإصدار الأولي: المشتري ينشئ طلباً معلقاً (`PENDING_PAYMENT`)، والمالية تؤكد الاستلام يدوياً من مساحة «الأفراد»، والتأكيد معاملة واحدة ذرّية تحت قفل استشاري للطلب تُعلّم الطلب `PAID` وتصدر مستحقاً واحداً لكل مقعد (idempotent بمفتاح `seat:<seatId>`) وترقّم فاتورة متسلسلة `DI-<سنة>-<تسلسل>` وتدوّن كل شيء في سجل التدقيق ثم ترسل بريد التأكيد بالفاتورة مرفقة. إعادة التأكيد تُرفض بـ 409 (حماية التكرار).

| المسار | الوصف |
| --- | --- |
| `GET /storefront/catalog/courses[/:id]` | كتالوج عام: الدورات المنشورة المفعّلة للشراء فقط، بـ DTO آمن (عنوان/وصف/غلاف/تصنيفات/عدد الوحدات والدروس/المدة/السعر مع تفصيل الضريبة) — لا مفاتيح محتوى ولا مواصفات إجابة أبداً |
| `POST /storefront/orders` | طلب شراء نقدي: `{courseId, seats:[{learnerProfileId? أو name/grade}]}` حتى 10 مقاعد؛ كل مقعد ملف موجود (بملكيته) أو ملف جديد (ضمن سقف 10)؛ حساب المجموع والضريبة 15% بالهللات؛ رقم متسلسل `DO-<سنة>-<تسلسل>` |
| `POST /storefront/orders/renewal` | طلب تجديد: مقاعد بملفات موجودة فقط؛ التأكيد يضيف مستحقاً جديداً مستقلاً يمتد من نهاية الصلاحية الحالية (لا من الآن) |
| `GET /storefront/orders[/:id]` | طلبات المشتري مع ملكية مدققة (طلب الغير = 404) |
| `GET /storefront/orders/:id/invoice.pdf` | تنزيل الفاتورة الضريبية المبسطة (للمدفوعة فقط، 400 لغير المدفوعة) — ترويسة RTL بخط Tajarib وشعار المنصة وبيانات المشتري وبنود الطلب والملخص المالي ورمز ZATCA QR (TLV بالبائع والرقم الضريبي والوقت والإجمالي؛ يُتخطى مع تحذير إن غاب `PLATFORM_VAT_NUMBER`) |
| `GET /storefront/admin/orders[/:id]` | للمالية/العمليات (`INDIVIDUALS_READ`): قائمة الطلبات بفلاتر الحالة والدورة والفترة مع هوية المشتري وبنود المقاعد |
| `POST /storefront/admin/orders/:id/confirm-payment` | للمالية (`INDIVIDUALS_MANAGE`): تأكيد الاستلام النقدي `{paymentNote?, receiptRef?}` — المعاملة الذرّية أعلاه |
| `POST /storefront/admin/orders/:id/cancel` | إلغاء طلب معلّق فقط (409 لغير المعلّق) |
| `POST /storefront/admin/orders/:id/refund` | استرجاع طلب مدفوع: يُعلّم `REFUNDED` ويبطل مستحقات هذا الطلب فقط (`sourceSeatId` موجّه) فلا يمس مستحقات طلبات أخرى أو منحاً يدوياً؛ المبلغ الافتراضي هو الإجمالي |
| `POST /storefront/admin/orders/:id/revoke-access` | إيقاف وصول طلب مدفوع بلا استرجاع (سياسة/إساءة) |
| `POST /storefront/admin/entitlements/manual-grant` | منح يدوي للمبيعات/الدعم: مستحق `MANUAL` يولد `ACTIVE` بمفتاح `manual:<uuid>` مع تدقيق كامل |

> بنية التجارة: جدولا `DirectOrder` و`DirectOrderSeat` (كل FK مالي `RESTRICT` فلا حذف متتالٍ يمس المال أبداً — يحاول الاختبار حذف مشترٍ له طلبات ويرفض)، تسلسلات `direct_order_number_seq` و`direct_invoice_number_seq`، وحقول تسعير البيع المباشر على `Course` (`directPurchaseEnabled` + `directPriceHalalas` + `directPeriodMonths`) تُدار من محرر الدورة بشرط اكتمال السعر والمدة عند التفعيل، وسجل التدقيق يغطي `ORDER_CREATED` (بفاعل المشتري) و`PAYMENT_CONFIRMED` و`ENTITLEMENT_GRANTED` و`ORDER_CANCELLED` و`REFUND_RECORDED` و`ACCESS_REVOKED` و`MANUAL_GRANT` (بفاعل الموظف). متغير البيئة الجديد الاختياري `PLATFORM_VAT_NUMBER` يغذي رمز ZATCA.


## الإعدادات العامة — `/settings` (أقسام الصفحات العامة)

تُحفظ أقسام الصفحة الرئيسية وصفحتي «للأفراد» و«للمدارس» في جدول `PlatformSetting` بالمفتاح `marketing` (قيمة JSON). تُقرأ عبر `withSystem`، ولا تُقيّد بمدرسة. تُرفع صور الأقسام وخلفية الواجهة الرئيسية (صورة أو فيديو `hero.videoUrl` مع `hero.imageUrl` كبديل/Poster) عبر نقطة الرفع أدناه، وتُعرض كما هي دون إضافة إطار جهاز.

| النقطة | الصلاحية | الوصف |
| --- | --- | --- |
| `GET /settings/marketing` | عامة | تُعيد `{ config, updatedAt }`؛ عند عدم وجود إعداد محفوظ تُعيد القيم الافتراضية المضمّنة (`updatedAt: null`) |
| `GET /settings/marketing` | `PLATFORM_OWNER` | نفس الشكل، تُستخدم في تبويب «الإعدادات العامة» بلوحة الإدارة |
| `POST /settings/marketing/upload` | `PLATFORM_OWNER` | رفع ملف واحد (`file`) بصيغة صورة أو فيديو (mp4/webm/mov...) إلى مجلد الوسائط، يُعيد `{ url: "/media/<uuid>.<ext>", type: "IMAGE" \| "VIDEO" }`؛ يُستخدم لخلفية الواجهة الرئيسية وصور الأقسام |
| `PUT /settings/marketing` | `PLATFORM_OWNER` | تحفظ إعدادات `hero` و`partners` و`showcaseSections` و`whyAlif` و`individualsSection` و`schoolsSection` و`footer` و`legal` و`about` و`faq` بعد التحقق بـ zod؛ تسجّل `MARKETING_SETTINGS_UPDATED` في سجل التدقيق |
| `POST /settings/marketing/reset` | `PLATFORM_OWNER` | تحذف الإعداد المحفوظ وتُعيد الافتراضي؛ تسجّل `MARKETING_SETTINGS_RESET` |

> يظهر تبويب «الإعدادات العامة» لمالك المنصة فقط (`PLATFORM_OWNER`)، وتُرفض كتابة أي دور آخر بـ `403`. الروابط غير المقبولة (مثل `javascript:`) تُرفض بـ `400`.
> تقبل حقول الوصف الطويلة والنبذة والإجابات والنصوص القانونية نصاً عادياً أو HTML من المحرر الغني. تُنقّى الوسوم والروابط على الحفظ والقراءة قبل عرضها في الصفحات العامة؛ تبقى النصوص القديمة غير المنسقة صالحة للقراءة.
> `partners` تضم عنواناً ومصفوفة `logos` (اسم الشريك، صورة، رابط اختياري؛ 30 كحد أقصى). تظهر الشعارات بعد Hero في صفين متعاكسين مع إيقاف الحركة عند التحويم أو التركيز وتعطيلها عند تفضيل تقليل الحركة. `showcaseSections` مصفوفة مرتبة من `{ title, body, imageUrl, imageSide: "left" | "right", ctaLabel, ctaHref }` (12 كحد أقصى)؛ لا تظهر المسودات دون عنوان وصورة. عند غياب هذه الحقول من إعدادات قديمة تُضاف قيم افتراضية فارغة دون حذف المحتوى القديم.

## طلبات التواصل — `/marketing/inquiries`

| النقطة | الصلاحية | الوصف |
| --- | --- | --- |
| `POST /marketing/inquiries` | عامة | طلب فرد أو مدرسة: `{ audience: "INDIVIDUAL" \| "SCHOOL", name, email, phone?, organization?, message, website? }`. خمسة طلبات لكل عنوان IP خلال 15 دقيقة، مع حقل تمويه `website` لمكافحة الروبوتات. يعيد `{ received: true }` ولا يكشف بيانات الطلب. |
| `GET /marketing/inquiries?page=1&pageSize=20` | `PLATFORM_OWNER` | صندوق الوارد مرتب حسب التاريخ؛ `pageSize` بحد أقصى 50 |
| `PATCH /marketing/inquiries/:id` | `PLATFORM_OWNER` | تحديث `{ status: "NEW" \| "REVIEWED" \| "CLOSED" }` مع تسجيل حدث تدقيق |

تُحفظ الطلبات في `MarketingInquiry`، ولا تُرسل رسائل بريدية آلية؛ يتابعها المالك من تبويب «طلبات التواصل». الصفحات العامة `/about` و`/faq` و`/contact` تقرأ محتواها من إعدادات التسويق.
