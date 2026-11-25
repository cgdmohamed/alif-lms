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
| `AGORA_RECORDING_CALLBACK_SECRET` | سر حقيقي لتوقيع webhook Cloud Recording |
| `AGORA_RTC_CALLBACK_SECRET` | اختياري؛ سر webhook منتج RTC إن أردت فحص الوصول أولاً؛ أحداثه تُستقبل وتُهمَل |
| `AGORA_RECORDING_SERVICE_REGION` | اختياري؛ `CN` أو `AP` أو `EU` أو `NA`، ويجب أن يطابق منطقة التخزين في `AGORA_RECORDING_STORAGE_CONFIG` |
| `LIVE_RECORDING_PLAYBACK_URL_TEMPLATE` | اختياري؛ لتفعيل فحص رابط التشغيل |

لا تضع أي سر في المستودع أو في رسائل المحادثة؛ عدّل `server/.env` محلياً فقط.

> يستخدم السيرفر افتراضياً `https://api.agora.io` كعنوان REST للتسجيل، لأنه مضيف Agora REST API الذي تستدعي منه الخوادم؛ `api.sd-rtn.com` هو عنوان مكونات RTC ولا يُستخدم كمستقبل webhook. لا تضبط `AGORA_RECORDING_REGION` إلا إذا زوّدك Agora بمضيف REST إقليمي مختلف. كلا المضيفين أعادا نفس خطأ `allocate_timeout` في الاختبار الفعلي، فليس العنوان سبب المشكلة.

> إذا كان مزوّد التخزين في `eu-north-1` (رقم منطقة Agora `21`)، اضبط `AGORA_RECORDING_SERVICE_REGION="EU"` حتى تُرسل المنطقة صراحةً في طلب `acquire` وتتطابق مع منطقة التخزين عند `start`. بدون هذا الإعداد يختار Agora المنطقة بناءً على مكان إرسال الطلب.

> يرسل `acquire` الآن `clientRequest.scene: 0` و`clientRequest.startParameter` بنفس قيم `start.clientRequest` (التوكن و`storageConfig` و`recordingConfig` و`recordingFileConfig`)، كما يوصي توثيق Agora لتحسين التوفر وتوزيع الحمل. ضبط `recordingConfig.channelType` على `1` (بث مباشر) ليطابق وضع انضمام عملاء الويب والجوال، و`videoStreamType: 0` لأن الدفق المزدوج غير مُفعّل، و`recordingFileConfig.avFileType: ["hls","mp4"]` لإنتاج MP4 إلى جانب HLS.

> تُعاد محاولات `acquire` أربع مرات كحد أقصى بـ backoff أُسّي مع jitter (أساس 3 ثوانٍ، سقف 12 ثانية، وكل معرّف ارتباط جديد لكل محاولة). إذا استمر `allocate_timeout` على كل المضيفات الإقليمية، فالمشكلة غالباً في تفعيل Cloud Recording للمشروع أو في سعة الخدمة لدى Agora وليست في الكود. أرسل إلى دعم Agora: App ID واسم المشروع وأحدث معرّفي الارتباط والاستجابة والتوقيت ورسالة `500 allocate_timeout` على `/cloud_recording/acquire`، واطلب التأكد من تفعيل الخدمة وتوفّر سعة في المنطقة المطلوبة. عند إرفاق الطلب، احذف من `clientRequest.startParameter` قيم `token` و`storageConfig.accessKey` و`storageConfig.secretKey` و`storageConfig.bucket`؛ لا ترسل Customer Secret مطلقاً.

## فحص `acquire` بpayload أدنى

للفصل بين مشكلة الحمولة ومشكلة التخصيص لدى Agora، شغّل فحصاً اختيارياً لا يستدعي `start` ولا `query` ولا `stop`:

```bash
cd server
ALIF_AGORA_E2E=1 npm run test:agora:acquire-probe
```

يرسل السكربت طلبَي `acquire` بقناتين جديدتين و`uid=1` و`clientRequest` أدنى (بدون توكن أو تخزين أو callback)، أحدهما بمنطقة `EU` صريحة والآخر بدون `region`. يطبع لكل محاولة التوقيت الدقيق واسم القناة والـ UID والمضيف والمنطقة ومعرّف الارتباط المحلي ومعرّف طلب Agorا إن وُجد وحالة HTTP والاستجابة كاملةً بلا أسرار. نجاح هاتين المحاولتين بينما يفشل الاختبار الكامل يعني أن المشكلة في `startParameter`؛ فشل الجميع يعني تخصيصاً/service-side.

## تصنيف أخطاء واجهة التطبيق

- فشل تخصيص Agora في مسار `/recording/start` اليدوي: `503 Service Unavailable` مع `Retry-After: 15` و`error.code = CLOUD_RECORDING_ALLOCATION_TIMEOUT` و`retryable: true`. هذا هو الفشل الذي يتطلب تحقيق Agora.
- انتهاء مهلة **طلبنا نحن** أثناء انتظار Agora: `504 Gateway Timeout` و`error.code = CLOUD_RECORDING_REQUEST_TIMEOUT`؛ لا يُسمّى allocation timeout.
- التسجيل التلقائي المرافق لـ `POST /live/sessions/:id/start` يبقى best-effort: الحصة تبدأ وتُعاد `200` مع `recording.status: failed` و`recording.error` واضح، لأن التسجيل ليس شرطاً لبدء الحصة.

## تصعيد `allocate_timeout` إلى دعم Agora

النتائج الحالية بعد محاذاة الطلب مع توثيق Agorا وإعادة المحاولة:

- المشروع: `Alif Future`، وApp ID: `e51e1bf4341745b8a9a4f55e2405982e`، وحالة المشروع `status=1` عند التحقق عبر `GET https://api.agora.io/dev/v1/projects` ببيانات Customer ID/Secret على مستوى الحساب.
- المسار الأساسي: `POST https://api.agora.io/v1/apps/e51e1bf4341745b8a9a4f55e2405982e/cloud_recording/acquire`.
- نفس الخطأ `500 allocate_timeout` ظهر أيضاً على `api.sd-rtn.com` (المذكور في مرجع API)، وعلى `api-eu-west-1.sd-rtn.com` و`api-eu-central-1.sd-rtn.com` و`api-eu-west-1.agora.io` و`api-eu-central-1.agora.io`، مع `clientRequest.region: EU` و`AGORA_RECORDING_SERVICE_REGION=EU` ومنطقة تخزين `eu-north-1` (رقم Agora `21` و`vendor: 1`).
- أحدث `requestId`: `62ea296b-4cdb-494d-8b8b-d5c70ee947ea` (محاولة سابقة: `ec0f8762-4c4e-4149-b6e6-e7e9ebb2dabe`).
- التوقيت: `2026-11-25T05:18:07.485Z` (نهاية محاولة `acquire` الأخيرة؛ نافذة الاختبار من `2026-11-25T05:17:24.452Z` إلى `2026-11-25T05:18:07.485Z`)، واستغرق `/start` حوالي `42.98` ثانية.
- أربع محاولات بفواصل 3 و6 و9 ثوانٍ، وأعادت كلها نفس الخطأ.
- نجح **Run health check** لكلٍّ من webhook منتج RTC وwebhook Cloud Recording من كونسول Agorا على نفس الرابط العام `https://foto-midi-jackson-aurora.trycloudflare.com/api/v1/live/recordings/callback`، ما يثبت أن Agora يصل إلى السيرفر ويتحقق من التوقيع بنجاح؛ بالتالي فشل `acquire` ليس مشكلة وصول أو webhook.

الطلب مُنقّحاً بلا أي سر:

```json
{
  "cname": "alif-<redacted>",
  "uid": "<redacted numeric uid>",
  "clientRequest": {
    "scene": 0,
    "resourceExpiredHour": 24,
    "region": "EU",
    "startParameter": {
      "token": "<redacted RTC token>",
      "storageConfig": {
        "vendor": 1,
        "region": 21,
        "bucket": "<redacted>",
        "accessKey": "<redacted>",
        "secretKey": "<redacted>",
        "fileNamePrefix": ["agora"]
      },
      "recordingConfig": {
        "channelType": 1,
        "streamTypes": 2,
        "audioProfile": 1,
        "videoStreamType": 0,
        "maxIdleTime": 30
      },
      "recordingFileConfig": { "avFileType": ["hls", "mp4"] }
    }
  }
}
```

الاستجابة:

```text
HTTP 500
{"code":504,"reason":"allocate_timeout","requestId":"62ea296b-4cdb-494d-8b8b-d5c70ee947ea"}
```

الرجاء من دعم Agora التحقق من:

1. تفعيل خدمة Cloud Recording لهذا App ID.
2. أن Customer ID/Secret المستخدم على مستوى الحساب هو الصحيح لهذا المشروع.
3. سعة تخصيص العاملين (provisioning capacity) والسماحية على مستوى المشروع والحساب في منطقة `EU` لهذا `requestId` والتوقيت أعلاه.

لا تُرفق Customer Secret ولا مفاتيح التخزين ولا التوكن ولا Signing Secret.

## إعداد Webhooks من كونسول Agora

### المرحلة 1: webhook RTC للتحقق من وصول Agora

1. افتح **Webhooks** ثم **New Webhook**.
2. من قائمة **Product** اختر **RTC**.
3. انسخ **Signing Secret** وضعه محلياً في `server/.env` كقيمة `AGORA_RTC_CALLBACK_SECRET`. لا تضعه في Git أو في رسائل المحادثة.
4. **Region**: اختر المنطقة الأقرب لخادم الاستقبال (مثلاً `EU`).
5. **Receiving URL**: `https://<tunnel-host>/api/v1/live/recordings/callback`.
6. **Subscribe to events**: اختر حدثاً واحداً على الأقل، مثلاً `103 broadcaster join channel` أو `101 channel create`.
7. اضغط **Run health check**. يرسل Agora أحداثاً تجريبية موقّعة بقناة `test_webhook` و`uid=12121212`. السيرفر يتحقق بالتوقيع الخاص بـ RTC ويردّ بـ `200` وJSON فيه `status: ignored`، ثم اضغط **Save**.
8. نجاح هذا الفحص يثبت أن Agora يصل إلى السيرفر، لكنه لا ينشئ دروس تسجيل.

### المرحلة 2: webhook Cloud Recording لإنشاء دروس التسجيل

1. أنشئ **New Webhook** آخر واختر **Cloud Recording** من قائمة **Product**.
2. انسخ **Signing Secret** وضعه في `server/.env` كقيمة `AGORA_RECORDING_CALLBACK_SECRET`.
3. **Receiving region**: اختر الأقرب لخادم الاستقبال. هذا الإعداد لتسليم الـ webhook فقط؛ ليس منطقة S3 ولا علاقة له بـ `AGORA_RECORDING_SERVICE_REGION`.
4. **Receiving URL**: نفس رابط المرحلة 1.
5. **Subscribed events**: اختر `31 uploaded` على الأقل. اختيارياً: `3` و`11` و`1` و`2`.
6. **Run health check** ثم **Save**؛ الرد المتوقع `200` و`status: ignored` لأن قناة الاختبار غير معروفة.

> **فرق مهم:** أحداث RTC (`productId: 1`، `101`–`112`) تُستقبل الآن ويُتحقق من توقيعها عبر `AGORA_RTC_CALLBACK_SECRET`، لكن السيرفر يردّ عليها بـ `ignored` ولا ينشئ منها درساً. حدث اكتمال رفع التسجيل هو `productId: 3` و`eventType: 31` ويُعالج عبر `AGORA_RECORDING_CALLBACK_SECRET`. حضور اللقاءات في تطبيقنا يُتتبّع عبر REST عند الانضمام/المغادرة، لذا لا نعتمد على RTC webhook لهذا الغرض.

> **ملاحظة على الأخطاء:** السيرفر يردّ على `GET /api/v1/live/recordings/callback` بـ `200 {"status":"ok"}` لينجح فحص عنوان URL من الكونسول، ويردّ على `POST` غير الموقّع بـ `401`. إذا ظهر `401` أثناء health check فالسبب غالباً أن السيرفر لم يُعَد تشغيله بعد تغيير الـ secret، أو أن الـ secret المنسوخ من النموذج لا يطابق القيمة في `server/.env`. أما `400` فقد يعني أن حدث الاختبار لم يطابق مخطط الطلب؛ راجع محتوى الحدث في سجل السيرفر. `590/591/592` مشاكل نفق/ DNS/ شهادة وليست توقيعاً.

## التشغيل

من مجلد `server`:

```powershell
# 1) فحص جاهزية بدون أي اتصال بـ Agora
npm run test:agora:preflight

# 2) الاختبار الفعلي بعد نجاح الفحص
$env:ALIF_AGORA_E2E='1'; npm run test:agora
```

> للتحقق من أن النفق العام يصل إلى السيرفر فقط، استخدم `GET https://<tunnel-host>/health`. أما إثبات أن Agora نفسه يرسل callback فاستخدم زر **Run health check** في الكونسول؛ رد `200` مع `status: ignored` لقناة الاختبار متوقع. لا ترسل `POST` يدوياً غير موقّع إلى `/api/v1/live/recordings/callback`؛ رد `401` عليه متوقع ولا يعني أن النفق معطوب.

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
7. إرسال حدث `uploaded` (eventType `31`) بصيغة Agora الحقيقية داخل `payload.details` مع ترويسة `Agora-Signature-V2` إلى webhook الخادم، والتحقق من:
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
