# اختبار LiveKit والتسجيل الفعلي

يوفّر المستودع نمطين للفحص:

1. **اختبار آلي (`vitest`)** يشغّل ضمن `npm test` في `server/` ويستخدم mocks للشبكة؛ يختبر منطق التطبيق فقط ولا يتصل بـ LiveKit.
2. **اختبار تكاملي فعلي اختياري** يشغّل من `server/` ويستدعي خادم LiveKit المستضاف ذاتياً، وعامل Egress، والـ webhook الموقّع، وقاعدة البيانات الفعلية. هذا هو المقصود بـ «الاختبار الحقيقي».

> تحذير: الاختبار الفعلي يفتح غرفاً حقيقية وقد ينتج تكلفة تخزين/معالجة. **لا يشغّله `npm test` أبداً**؛ يحتاج تأكيداً صريحاً عبر `ALIF_LIVEKIT_E2E=1`. لا يستخدم هذا الاختبار أي network mocks، ولا يضع أسراراً في الواجهة أو السجلات أو استجابات API.

## المتطلبات قبل التشغيل

اضبط القيم محلياً في `server/.env` فقط؛ لا تُلتزم الأسرار في Git ولا تُرسل في رسائل أو تذاكر دعم.

| العنصر | المطلوب للاختبار الفعلي |
| --- | --- |
| `LIVEKIT_URL` | عنوان عام يمكن للعميل والسيرفر الوصول إليه؛ `wss://` في الإنتاج (`ws://` مقبول محلياً فقط) |
| `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` | بيانات خادم LiveKit حقيقية، تبقى على السيرفر ولا تصل إلى الواجهة |
| `LIVEKIT_WEBHOOK_SECRET` | اختياري؛ يُستخدم للتحقق من توقيع الـ webhook، وإلا يُستخدم `LIVEKIT_API_SECRET`. يبقى على السيرفر |
| Webhook عام | عنوان HTTPS عام مسجّل في LiveKit يشير إلى `/api/v1/live/recordings/webhook`؛ يتحقق السيرفر من التوقيع على **الجسم الخام** عبر ترويسة `Authorization` (SHA-256/JWT) |
| Redis مشترك | خدمة Redis مشتركة بين خادم LiveKit وعامل Egress لتنسيق الغرف والوظائف؛ ليست سراً في التطبيق ولا تُعرض في الواجهة |
| عامل Egress منفصل | نشر `livekit-egress` كخدمة منفصلة عن خادم LiveKit وعن الـ API، مع إمكانية الوصول إلى الغرف ووجهة التخزين |
| `EGRESS_S3_BUCKET` / `EGRESS_S3_REGION` | حاوية S3 (أو متوافقة مع S3 عبر `EGRESS_S3_ENDPOINT`) ومنطقة صحيحة يكتب إليها Egress ملفات MP4 |
| بيانات S3 | يُفضَّل **دور IAM** على عامل Egress في الإنتاج؛ المتغيران `EGRESS_S3_ACCESS_KEY` / `EGRESS_S3_SECRET_ACCESS_KEY` مخصصّان للتطوير المحلي/بيئات S3 المتوافقة فقط، ويستخدمان أيضاً لإصدار روابط `S3 Presigned GET` من `/playback`. تحتاج الصلاحيات `PutObject`/`AbortMultipartUpload` للكتابة و`GetObject` للتحقق والتشغيل |
| قوالب التشغيل | `LIVE_PLAYBACK_URL_TEMPLATE` بعنصر `{roomName}` و`LIVE_RECORDING_PLAYBACK_URL_TEMPLATE` بعنصر `{recordingKey}`؛ روابط HTTPS/CDN عامة. تُستخدم كبديل للتسجيلات عند غياب بيانات S3 على السيرفر. غيابهما لا يمنع التسجيل لكنه يلغي فحص رابط التشغيل البديل |
| توقيع التشغيل | `LIVE_PLAYBACK_SIGNING_SECRET` (أو `JWT_ACCESS_SECRET`) و`LIVE_PLAYBACK_URL_TTL_SECONDS`؛ على الـ CDN/الحد التحقق من `expires` و`signature` بنفس السر قبل خدمة الملف. القيمة الأخيرة تحدد أيضاً عمر رابط S3 Presigned |
| بروفايل Egress | `LIVE_EGRESS_RESOLUTION` و`LIVE_EGRESS_FPS` و`LIVE_EGRESS_VIDEO_BITRATE_KBPS` و`LIVE_EGRESS_AUDIO_BITRATE_KBPS` و`LIVE_EGRESS_FORMAT` و`LIVE_EGRESS_LAYOUT`؛ الافتراضي `640x360` / 15 fps / 600 kbps / 64 kbps / MP4 / `speaker` |
| مدة الحفظ | `LIVE_RECORDING_RETENTION_DAYS` افتراضي 30 يوماً؛ يجب أن يطابق `Expiration.Days` في `deploy/livekit/s3-lifecycle.example.json`، وبعده تُخفى روابط التشغيل ويُنظَّف مفتاح التسجيل من قاعدة البيانات |
| الموبايل | اختبار الانضمام الصوتي/المرئي يحتاج **EAS development build** (لا يعمل داخل Expo Go لأن وحدة LiveKit أصلية)؛ نسخة الويب تعمل دون وحدة أصلية |

> لا تُطبع البيانات الحساسة في السجلات: السيرفر يحجب ترويسات `Authorization` و`Cookie` وتوقيع الـ webhook، ولا يُعيد مفاتيح API أو السر أو مسارات S3 الخام في أي استجابة.

## التشغيل

من مجلد `server`، للتحقق من الجاهزية ثم إجراء الاختبار الفعلي:

```powershell
npm run test:livekit:preflight
$env:ALIF_LIVEKIT_E2E='1'; npm run test:livekit
```

أو على Shell متوافق مع POSIX:

```bash
npm run test:livekit:preflight
ALIF_LIVEKIT_E2E=1 npm run test:livekit
```

`preflight` يتحقق من المتغيرات والقيمPlaceholder والاتجاه العام للعنوان قبل أي اتصال حقيقي؛ `npm run test:livekit` يرفض التشغيل بدون `ALIF_LIVEKIT_E2E=1` أو مع قيم غير مكتملة. إذا كان السيرفر يعمل بـ `NODE_ENV=production`، راجع إعدادات الحماية في السكربت قبل تشغيله؛ لا تستخدم قاعدة الإنتاج لهذا الفحص.

## ما يختبره السكربت فعلياً

1. جاهزية بيانات الاعتماد وعنوان `LIVEKIT_URL` والقوالب دون كشف قيمها.
2. إنشاء بيانات اختبار معزولة (مستخدمون/مدرسة/دورة/ترخيص/جلسة) في قاعدة الاختبار، وتنظيفها في `finally` حتى عند الفشل.
3. إصدار توكن غرفة من الخادم بصلاحيات صريحة (`roomName`، `roomJoin`، `canPublish` حسب الدور، `canSubscribe: true`، `canPublishData: false`) وصلاحية قصيرة (الافتراضي 600 ثانية) مع `expiresAt`؛ هوية المشارك `alif:<sessionId>:<userId>:<deviceId>`.
4. رفض webhook غير موقّع، والتحقق من معالجة webhook موقّع على البايتات الخام.
5. بدء جلسة / إيقافها مع بدء Egress وإيقافه فعلياً، واستلام حدث اكتمال التسجيل، وإنشاء درس `LIVE_RECORDING` مرتبط بالجلسة مرة واحدة (idempotency) مع `hasRecording`.
6. فحص رابط التشغيل فقط إذا كانت قوالب CDN مضبوطة، مع التحقق من توقيع `expires` / `signature` ومن إخفاء التسجيلات خارج نافذة الحفظ.

## ما لا يمكن إثباته من Node وحده

- **الانضمام الفعلي للصوت والصورة**: افتح نسخة الويب من لوحة الإدارة وتطبيق الطلاب، وابدأ الجلسة، ثم تحقق من ظهور المشاركين والبث والاشتراك. على الجهاز استخدم EAS development build (ليس Expo Go) مع `EXPO_PUBLIC_API_URL` قابل للوصول؛ الثوابت الحقيقية لا تُدخل يدوياً في الواجهة.
- **تسليم LiveKit لحدث Egress**: السكربت يختبر معالج الـ webhook بتوقيع حقيقي، لكنه لا يضمن وصول حدث الخدمة نفسها؛ عند النشر تحقق من سجلات عامل Egress ووجود درس `LIVE_RECORDING` بعد جلسة حقيقية، وأن عنوان الـ webhook عام وHTTPS.
- **الوصول إلى S3/CDN**: تأكد من دور IAM أو مفاتيح التطوير على العامل، وأن الـ bucket والمنطقة يطابقان الإعداد، وأن روابط CDN تفتح من متصفح عام.

## قراءة النتيجة

- `PASS` تعني أن الخطوة نجحت فعلياً مقابل الخدمة الحقيقية.
- `BLOCK` تعني متغيراً ناقصاً أو قيمة placeholder؛ لم يتم أي اتصال حقيقي.
- `SKIP` لفحص رابط التشغيل ليس فشلاً؛ يعني أن قالب CDN غير مضبوط.
- `FAIL` تعني أن LiveKit أو Egress أو معالج الـ webhook أعاد نتيجة غير متوقعة؛ راجع الرسالة ومعرّف الطلب الظاهر في الإخراج، دون مشاركة أي سر.

## ما تبقى خارج نطاق هذا المستودع

نشر خادم LiveKit وRedis مشترك وعامل Egress، وضبط S3/CDN، وتشغيل EAS build وتثبيته على الجهاز. لوحة البيكسل/السبورة التعاونية (Excalidraw + Yjs) موثّقة كعمل لاحق في `TODO.md` وهي **خارج نطاق الترحيل الحالي**.
