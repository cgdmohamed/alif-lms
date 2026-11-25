# اختبار Agora والتسجيل الفعلي

يوفّر المستودع اختبارين مختلفين:

1. **اختبار آلي محكوم (`vitest`)** يستخدم mocks للشبكة، ويشغّل ضمن `npm test`. هذا يختبر منطق التطبيق فقط ولا يتصل بـ Agora.
2. **اختبار تكاملي فعلي اختياري** يبدأ من السيرفر ويستدعي Agora Cloud Recording REST الحقيقي، ويختبر webhook الموقّع وإنشاء درس التسجيل في قاعدة البيانات الفعلية. هذا هو المقصود بـ «الاختبار الحقيقي».

> تحذير: الاختبار الفعلي ينشئ جلسة تسجيل حقيقية في حساب Agora وقد ينتج تكلفة. لا يشغّله `npm test` تلقائياً، ويحتاج تأكيداً صريحاً عبر `ALIF_AGORA_E2E=1`.

## المتطلبات

في `server/.env`:

| المتغير | الحالة المطلوبة |
| --- | --- |
| `AGORA_APP_ID` | App ID حقيقي وليس `000...` |
| `AGORA_APP_CERTIFICATE` | App Certificate حقيقي |
| `AGORA_RECORDING_CUSTOMER_ID` | Customer ID حقيقي من Cloud Recording |
| `AGORA_RECORDING_CUSTOMER_SECRET` | Customer Secret حقيقي |
| `AGORA_RECORDING_STORAGE_CONFIG` | كائن JSON فيه `bucket` و`accessKey` و`secretKey` حقيقية |
| `AGORA_RECORDING_CALLBACK_URL` | عنوان HTTPS عام يصل إليه Agora |
| `AGORA_RECORDING_CALLBACK_SECRET` | سر حقيقي لتوقيع الـ webhook |
| `LIVE_RECORDING_PLAYBACK_URL_TEMPLATE` | اختياري؛ لتفعيل فحص رابط التشغيل |

لا تضع أي سر في المستودع أو في رسائل المحادثة؛ عدّل `server/.env` محلياً فقط.

## التشغيل

من مجلد `server`:

```powershell
# 1) فحص جاهزية بدون أي اتصال بـ Agora
npm run test:agora:preflight

# 2) الاختبار الفعلي بعد نجاح الفحص
$env:ALIF_AGORA_E2E='1'; npm run test:agora
```

إذا كان السيرفر يعمل في `NODE_ENV=production`، أضف `--allow-production` صراحة:

```powershell
$env:ALIF_AGORA_E2E='1'; npx tsx scripts/agora-e2e.ts --allow-production
```

## ما الذي يختبره السكربت فعلياً

1. إنشاء مستخدمين ودورة ومدرسة وترخيص وجلسة في قاعدة البيانات الفعلية.
2. إصدار توكن RTC من الخادم بالـ App ID/App Certificate الحقيقيين، والتحقق من أنه توكن `007` بدور `publisher` وصلاحية مستقبلية.
3. رفض webhook غير موقّع.
4. بدء الجلسة عبر `POST /live/sessions/:id/start`، الذي يستدعي فعلياً `acquire` ثم `start` في Agora Cloud Recording.
5. استعلام الحالة عبر `GET /live/sessions/:id/recording/status` باستخدام `resourceId` و`sid` المحفوظين.
6. إنهاء الجلسة عبر `POST /live/sessions/:id/end`، الذي يستدعي `stop` فعلياً في Agora.
7. إرسال حدث `file_list` موقّع بنفس سر Agora إلى webhook الخادم، والتحقق من:
   - إنشاء درس من نوع `LIVE_RECORDING` وربطه بالجلسة.
   - تحديث `hasRecording` دون كشف `agoraChannel` أو `recordingKey`.
   - رفض التكرار (idempotency).
8. فحص رابط التشغيل إذا كان قالب `LIVE_RECORDING_PLAYBACK_URL_TEMPLATE` مضبوطاً.

ينظّف السكربت كل الصفوف التي أنشأها في `finally`، حتى عند الفشل.

## ما لا يختبره السكربت

- **الانضمام الفعلي للصوت/الصورة**: يحتاج متصفحاً أو development client أصلياً مع بيانات Agora حقيقية؛ لا يمكن إثبات المسارات الصوتية من Node وحده.
  - على الويب: افتح تطبيق الطلاب، وابدأ الجلسة من لوحة الإدارة، ثم انضم من حساب المحاضر والطالب وتأكد من ظهور المشاركين والبث.
  - على الجهاز: استخدم EAS development client (لا Expo Go) لأن `react-native-agora` وحدة أصلية.
- **تسليم Agora لملف التسجيل إلى الـ webhook**: السكربت يختبر معالج الـ webhook بتوقيع حقيقي، لكنه لا ينتظر وصول callback من Agora نفسه. عند النشر فعلياً تأكد أن `AGORA_RECORDING_CALLBACK_URL` عام ويمكن لـ Agora الوصول إليه، ثم راقب `LiveRecordingEvent` ودرس `LIVE_RECORDING` بعد إنهاء جلسة حقيقية.

## قراءة النتيجة

- `PASS` يعني أن الخطوة نجحت فعلياً.
- `BLOCK` يعني متغيراً ناقصاً أو placeholder؛ لا يتم أي اتصال بـ Agora.
- `SKIP playback URL check` ليس فشلاً؛ يعني أن قالب رابط التشغيل غير مضبوط.
- `FAIL` يعني أن Agora أو معالج الـ webhook أعاد نتيجة غير متوقعة؛ راجع الرسالة و`sid`/`requestId` الظاهرين في الإخراج.
