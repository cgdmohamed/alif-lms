# منصة ألف — مكتبة دورات للمدارس

منصة تعليمية متعددة المستأجرين (Multi-tenant): مكتبة دورات مملوكة لمدير المنصة، مدارس تحصل على تراخيص، وطلاب يستهلكون المحتوى داخل نطاق مدرستهم.

## القرارات المعتمدة

- تطبيق موبايل (React Native / Expo) للطلاب والمدرسين + لوحة ويب خفيفة لمدير المنصة وأدمن المدرسة.
- Backend: Node + Express + TypeScript + PostgreSQL + Prisma + Row-Level Security.
- ترخيص لكل دورة على حدة (مدرسة + مقاعد + مدة).
- لايف: Agora RTC + Cloud Recording، مع نمط تسليم محدد عند إنشاء المدرسة (`PLATFORM_ONLY` / `SCHOOL_ONLY` / `BOTH`) + استثناء لكل جلسة.
- فوترة يدوية: اشتراك يبنيه مدير المنصة، فاتورة PDF بالـ SAR + ضريبة ١٥٪، تحويل بنكي، وتأكيد يدوي من مدير المنصة. دفعات جزئية متتبعة، ومفيش فترة سماح عند الانتهاء.
- اللغة: عربي RTL.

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

```bash
# لوحة الويب (مدير المنصة / أدمن المدرسة)
cd admin-web
npm install
cp .env.example .env
npm run dev                 # http://localhost:5173

# تطبيق الموبايل (طالب / معلم)
cd mobile
npm install
npx expo start              # http://localhost:19006
```

مدير المنصة الافتراضي: `owner@alif.local` / `ChangeMe123!` — غيّر كلمة المرور بعد أول دخول.

## الفحص

```bash
cd server && npm run typecheck && npm test
cd admin-web && npm run build
cd mobile && npm run typecheck
```

راجع `docs/ARCHITECTURE.md` و`docs/API.md` للتفاصيل، وملفات `README.md` داخل `admin-web/` و`mobile/` لتعليمات كل واجهة.
