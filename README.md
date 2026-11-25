# منصة ألف — مكتبة دورات للمدارس

منصة تعليمية متعددة المستأجرين (Multi-tenant): مكتبة دورات مملوكة لمدير المنصة، مدارس تحصل على تراخيص، وطلاب يستهلكون المحتوى داخل نطاق مدرستهم.

## القرارات المعتمدة

- تطبيق موبايل (React Native / Expo) للطلاب والمدرسين + لوحة ويب خفيفة لمدير المنصة وأدمن المدرسة.
- Backend: Node + Express + TypeScript + PostgreSQL + Prisma + Row-Level Security.
- ترخيص لكل دورة على حدة (مدرسة + مقاعد + مدة).
- اللقاءات: LiveKit مستضاف ذاتياً مع تسجيل Egress إلى S3، ونمط تسليم محدد عند إنشاء المدرسة (`PLATFORM_ONLY` / `SCHOOL_ONLY` / `BOTH`) + استثناء لكل لقاء. الغرفة `roomName` وهوية المشارك `alif:<sessionId>:<userId>:<deviceId>` تُنشأ على السيرفر؛ توكن قصير (افتراضي 600 ثانية) يُجدَّد قبل `expiresAt`، ولا إدخال أو لصق يدوي لأي توكن أو معرّف. المضيف/المحاضر ينشر، وطاقم المدرسة والطلاب يشتركون فقط؛ الأسئلة через REST/قاعدة البيانات لا عبر قنوات LiveKit. الويب يستخدم عميل LiveKit web، والموبايل يحتاج EAS development build (لا Expo Go)، مع مشغّل Video.js كبديل للمشاهدة عبر قوالب CDN. المفاتيح وسر الـ webhook تبقى على السيرفر.
- فيديو الدروس: رفع بالسحب والإفلات أو رابط خارجي، بلا حقول يدوية للمفاتيح. التخزين محلي تحت `MEDIA_DIR` ويُقدَّم عبر `/media/:key` بمفاتيح UUID غير قابلة للتخمين.
- محتوى الدرس: محرّر نصوص منسَّقة عربي في لوحة الإدارة، يُنظَّف HTML على السيرفر ويُخزَّن في `Lesson.content` ويُعرض أصلياً في الموبايل.
- عناصر المحتوى: الدروس والاختبارات والتكليفات عناصر من نفس المستوى داخل الوحدة (`Lesson.kind`) وتُرتَّب معاً بالسحب. الاختبار مجموعة أسئلة تُصحَّح على السيرفر، والتكليف تعليمات ونوع تسليم (نص/ملف/كلاهما) ودرجة قصوى مع تسليم الطالب وتقييم المعلم. ملفات التسليم خاصة ولا تُكشف مفاتيح تخزينها.
- جدول اللقاءات: تقويم شهري في لوحة الإدارة وجدول أسبوعي في الموبايل، يجمّعان اللقاءات حسب اليوم والوقت من `LiveSession.scheduledAt` مع جدول أعمال اليوم المختار وقوائم اللقاءات القادمة والسابقة، كلها عربية RTL بأرقام لاتينية `0123456789`.
- فوترة يدوية: اشتراك يبنيه مدير المنصة، فاتورة PDF بالـ SAR + ضريبة 15٪، تحويل بنكي، وتأكيد يدوي من مدير المنصة. دفعات جزئية متتبعة، ومفيش فترة سماح عند الانتهاء.
- اللغة: عربي RTL.

## الإصدار

الإصدار الحالي: `0.1.0` — التفاصيل في `CHANGELOG.md`.

## الهيكل

```
mobile/       تطبيق الموبايل
admin-web/    لوحة الويب
server/       الـ API
infra/        docker-compose
docs/         التوثيق
```

## التشغيل السريع

```bash
# 1) قاعدة البيانات
docker compose -f infra/docker-compose.yml up -d

# 2) السيرفر
cd server
cp .env.example .env
npm install
npx prisma migrate deploy
npx prisma generate
npm run prisma:seed
npm run dev                 # http://localhost:4000/api/v1
```

> أنشئ مجلد `uploads/` (أو غيّر `MEDIA_DIR` في `.env`) واجعله قابلاً للكتابة؛ الدليل الافتراضي يُنشأ تلقائياً لكن يفضَّل مجلد مثبَّت في الإنتاج. راجع `server/.env.example` لإعدادات رفع الفيديو وقوالب مشاهدة اللقاءات.

```bash
# لوحة الويب (مدير المنصة / أدمن المدرسة)
cd admin-web
npm install
cp .env.example .env
npm run dev                 # http://localhost:5173

# تطبيق الموبايل (طالب / معلم)
cd mobile
npm install
npx expo start              # http://localhost:19006 (الويب يعمل بدون وحدة RTC أصلية)

# بالنسبة للقاءات الأصلية: بناء dev client عبر EAS ثم npx expo start --dev-client
npm run build:dev
```

> اللقاءات الأصلية لا تعمل داخل Expo Go؛ راجع `mobile/README.md` لإعداد EAS وبيانات التوقيع. بيانات RTC تُجلب من السيرفر تلقائياً ولا تُدخل يدوياً.

مدير المنصة الافتراضي: `owner@alif.local` / `ChangeMe123!` — غيّر كلمة المرور بعد أول دخول.

> تنبيه قاعدة البيانات: لا تشغّل migrations على قاعدة `alif` ولا على حجم `infra_postgres_data`. استخدم `alif_platform` (و`alif_platform_test` للاختبارات) في مثيل Postgres **منفصل بحجم مستقل**، وحدّد `DATABASE_URL` / `APP_DATABASE_URL` في بيئة أمر `migrate deploy` فقط. لا تستخدم `migrate reset` ولا `db push --force-reset`.

## الفحص

```bash
cd server && npm run typecheck && npm test
cd admin-web && npm run typecheck && npm run build
cd mobile && npm run typecheck && npx expo export --platform web
```

> الاختبار الفعلي مع LiveKit وEgress اختياري ولا يدخل `npm test`: من `server/` شغّل `npm run test:livekit:preflight` ثم `$env:ALIF_LIVEKIT_E2E='1'; npm run test:livekit`. لا network mocks فيه، ولا أسرار في الواجهة أو السجلات؛ التفاصيل في `docs/LIVEKIT_TESTING.md`.

راجع `docs/ARCHITECTURE.md` و`docs/API.md` للتفاصيل، وملفات `README.md` داخل `admin-web/` و`mobile/` لتعليمات كل واجهة، و`deploy/livekit/README.md` لنشر خادم LiveKit وRedis وعامل Egress وربطها بـ S3.
