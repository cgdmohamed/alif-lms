# تطبيق ألف للموبايل

تطبيق Expo / React Native باتجاه RTL للطلاب والمدرسين.

## التشغيل

```bash
npm install
npx expo install --fix     # يضبط إصدارات الحزم لتوافق SDK
npx expo start
```

العنوان الافتراضي للـ API: `http://localhost:4000/api/v1` (من `app.json` → `expo.extra.apiUrl`). يمكن تجاوزه بالمتغير `EXPO_PUBLIC_API_URL` في ملف `.env` داخل `mobile/` (انظر `.env.example`). على الجهاز الفعلي استخدم عنوان IP للكمبيوتر بدلاً من `localhost`.

> إذا ظل الاتجاه LTR بعد التشغيل، أغلق التطبيق وأعد فتحه: `I18nManager.forceRTL(true)` يحتاج إعادة تحميل native.

## الشاشات

- **الدخول**: إيميل وكلمة مرور، مع حفظ الجلسة محلياً وتحديث التوكن تلقائياً.
- **الدورات**: قائمة الدورات المنشورة، تفاصيل الدورة مع الوحدات والدروس، واختبار لكل درس يُصحَّح على السيرفر.
- **اللايف**: قائمة الجلسات، بدء/إنهاء للمحاضر، وجلب توكن Agora من السيرفر ثم الانضمام تلقائياً.
- **الحساب**: معلومات المستخدم والعضويات وتسجيل الخروج.

## Agora والبث المباشر

تمت إضافة الحزمة الأصلية `react-native-agora` (الإصدار `4.6.4`) مع `expo-dev-client` و`expo-build-properties`.

### Expo Go غير مدعوم للبث

بسبب غياب وحدة Agora الأصلية، لا يمكن تشغيل ميزة اللايف داخل **Expo Go**. يجب بناء **custom development client** عبر EAS ثم فتح المشروع من خلاله:

```bash
npm run build:dev        # EAS development client (iOS + Android)
npm run build:preview    # نسخة تجريبية داخلية
npm run build:production # نسخة الإنتاج
```

بعد اكتمال أول build، ثبّت التطبيق على الجهاز/المحاكي واستخدم `npx expo start --dev-client`.

### بيانات الاعتماد

- لا يُدخل المستخدم أي توكن أو `uid` أو `channel` أو `appId` يدوياً، ولا توجد حقول نسخ أو عرض لهذه القيم.
- كل بيانات RTC تأتي من السيرفر عبر `POST /live/sessions/:id/token` وتُمرَّر داخلياً إلى SDK الأصلي فقط.
- يتم تحديث التوكن تلقائياً قبل `expiresAt` (وقبل انتهاء الصلاحية من جهة Agora) عبر نفس نقطة السيرفر دون أي تدخل من المستخدم.
- بيانات Agora الفعلية (App ID وApp Certificate و TTL) تبقى خارج التطبيق وتُضبط في `server/.env`.
- لا تُطبع بيانات الاتصال في السجلات ولا تظهر في رسائل الخطأ.

### المتطلبات الخارجية قبل أول build

1. حساب Expo/EAS وتسجيل الدخول بـ `npx eas-cli login`.
2. استبدال `expo.extra.eas.projectId` في `app.json` بمعرّف مشروع EAS الحقيقي (القيمة الحالية عنصر نائب فقط).
3. بيانات توقيع iOS/Android (Apple Developer account + certificates/provisioning، وAndroid keystore إن لزم).
4. ضبط متغيرات Agora في `server/.env` على السيرفر.

### الويب

على Expo web يستمر التطبيق بالعمل، لكن شاشة الغرفة تعرض رسالة حالة محايدة فقط؛ وحدة الفيديو/الصوت الأصلية غير متاحة على الويب، ولا تظهر أي بيانات اعتماد خام.

## الاختبار

```bash
npm run typecheck
```
