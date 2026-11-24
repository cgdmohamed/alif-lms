/**
 * Reusable demo dataset: 20 schools with staff and students, plus a shared
 * course library with modules, lessons, quizzes and assignments.
 *
 * Run against an isolated database only:
 *   DATABASE_URL='...5433/alif_platform?schema=public' \
 *   APP_DATABASE_URL='...5433/alif_platform?schema=public' \
 *   npm run prisma:seed:demo
 *
 * Every row uses a deterministic UUID, so re-running updates the same dataset
 * instead of duplicating it. Set SEED_CLEAN=1 to delete the demo-owned rows
 * first, then recreate them. Course licenses, seats and assignments use stable
 * pseudo-random values, giving each school/student a varied but repeatable set
 * of accessible courses. Staff use DEMO_PASSWORD below; students use their
 * generated ALF-XXXX-XXXX code shown in the admin members table.
 */
import '../src/env.js';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import {
  AssignmentTarget,
  CourseCoverType,
  CourseStatus,
  LessonKind,
  LessonType,
  LicenseStatus,
  MembershipRole,
  MembershipStatus,
  SchoolStatus,
  SubmissionType,
} from '@prisma/client';
import { env } from '../src/env.js';
import { prisma, withSystem, type Tx } from '../src/db.js';
import { mediaDirPath } from '../src/modules/library/video-upload.js';
import { hashPassword } from '../src/utils/password.js';

const DEMO_PASSWORD = 'Demo@12345';
const SCHOOL_COUNT = 20;
const TEACHERS_PER_SCHOOL = 4;
const COURSE_COUNT = 6;
const MODULES_PER_COURSE = 6;
const LESSONS_PER_MODULE = 4;
const STUDENT_BASE_COUNT = 20;
const STUDENT_VARIANCE = 9;
const MAX_DEMO_STUDENTS = STUDENT_BASE_COUNT + STUDENT_VARIANCE - 1;
const LICENSE_PERIODS = [1, 3, 6, 12] as const;
const DAY_MS = 24 * 60 * 60 * 1000;

const SCHOOL_NAMES = [
  'مدرسة النور', 'مدرسة الهدى', 'مدرسة الزهراء', 'مدرسة الفجر',
  'مدرسة الرسالة', 'مدرسة الإخلاص', 'مدرسة التقدم', 'مدرسة الوفاء',
  'مدرسة الأفق', 'مدرسة المجد', 'مدرسة السلام', 'مدرسة الإبداع',
  'مدرسة المعرفة', 'مدرسة الريادة', 'مدرسة الأمل', 'مدرسة التعاون',
  'مدرسة الرواد', 'مدرسة الرفد', 'مدرسة البناء', 'مدرسة المستقبل',
];

const SCHOOL_ADDRESSES = [
  'الرياض - حي النرجس - شارع المسار',
  'الرياض - حي الياسمين - شارع الأمير سلطان',
  'الرياض - حي الملقا - شارع العروبة',
  'الرياض - حي الصحافة - شارع العليا',
  'الرياض - حي العليا - شارع الملك فهد',
  'الرياض - حي السليمانية - شارع العروبة',
  'الرياض - حي الروضة - شارع الإمام سعود',
  'الرياض - حي النزهة - شارع أحمد بن سنا',
  'الرياض - حي القرطبية - شارع التخصصي',
  'الرياض - حي حطين - شارع العروبة',
  'الرياض - حي المروج - شارع الملك عبدالله',
  'الرياض - حي الطائف - شارع أبي بكر الصديق',
  'الرياض - حي الشفا - شارع العليا',
  'الرياض - حي الوادي - شارع العروبة',
  'الرياض - حي الحمراء - شارع العليا',
  'الرياض - حي السويدي - شارع الإمام سعود',
  'الرياض - حي اليرموك - شارع التخصصي',
  'الرياض - حي الجنادرية - شارع الملك فهد',
  'الرياض - حي الروابي - شارع العروبة',
  'الرياض - حي المرسلات - شارع الإمام سعود',
];

const CLASS_NAMES = [
  'صف النخبة', 'صف الرقي', 'صف التميز', 'صف الابتكار',
  'صف التفوق', 'صف الإتقان', 'صف الريادة', 'صف الوفاء',
  'صف الأفق', 'صف المجد', 'صف السلام', 'صف الإبداع',
  'صف المعرفة', 'صف القيادة', 'صف الأمل', 'صف التعاون',
  'صف الرواد', 'صف العزيمة', 'صف البناء', 'صف المستقبل',
];

const MALE_FIRST_NAMES = [
  'أحمد', 'محمد', 'عمر', 'علي', 'خالد', 'يوسف', 'إبراهيم', 'عبدالله',
  'فهد', 'سلطان', 'راشد', 'فيصل', 'ماجد', 'وليد', 'طلال', 'ناصر',
  'بدر', 'سعود', 'تركي', 'ياسر',
];

const FEMALE_FIRST_NAMES = [
  'فاطمة', 'عائشة', 'مريم', 'زهراء', 'خديجة', 'أمينة', 'نورة', 'سارة',
  'لمى', 'دانة', 'هند', 'ريم', 'غادة', 'نجلاء', 'أمل', 'هدى',
  'سلمى', 'رنا', 'جواهر', 'عبير',
];

const FAMILY_NAMES = [
  'العتيبي', 'الحربي', 'القحطاني', 'الشمري', 'الدوسري', 'الغامدي',
  'البلوي', 'الزهراني', 'المطيري', 'التميمي', 'السبيعي', 'الراشد',
  'الخالد', 'العيسى', 'السالم', 'الحمادي', 'الكناني', 'الجهني',
  'العبيدي', 'الجراش',
];

const COURSE_TITLES = [
  'أساسيات البرمجة',
  'تطوير الويب الحديث',
  'تحليل البيانات',
  'التصميم الرقمي',
  'إدارة المشاريع',
  'مهارات التواصل',
];

const MODULE_TITLES_BY_COURSE = [
  ['مقدمة في البرمجة', 'المتغيرات والأنواع', 'التحكم في التدفق', 'الدوال', 'الهياكل الأساسية', 'مشروع ختامي'],
  ['أساسيات HTML وCSS', 'تخطيط الصفحات', 'JavaScript الحديث', 'المكوّنات', 'البيانات والواجهات', 'نشر التطبيق'],
  ['مقدمة تحليل البيانات', 'تنظيف البيانات', 'الاستكشاف البصري', 'الإحصاء الوصفي', 'لوحات المعلومات', 'دراسة حالة'],
  ['أساسيات التصميم', 'الألوان والخطوط', 'التخطيط', 'تجربة المستخدم', 'النماذج الأولية', 'تقديم المشاريع'],
  ['مقدمة إدارة المشاريع', 'تحديد الأهداف', 'تخطيط المهام', 'إدارة المخاطر', 'متابعة التنفيذ', 'إغلاق المشروع'],
  ['التواصل الفعّال', 'الاستماع', 'التعبير عن الأفكار', 'العمل الجماعي', 'العروض التقديمية', 'التفاوض'],
];

const LESSON_TOPICS_BY_COURSE = [
  ['قراءة الكود وفهمه', 'كتابة أول برنامج', 'تتبّع القيم', 'حل تمرين تطبيقي'],
  ['بناء الهيكل الأساسي', 'تنسيق العناصر', 'إضافة التفاعل', 'اختبار الصفحة'],
  ['استيراد مجموعة بيانات', 'تنظيف القيم', 'رسم مخطط', 'استخراج ملخص'],
  ['اختيار لوحة الألوان', 'بناء الشبكة', 'تصميم العناصر', 'مراجعة النموذج'],
  ['صياغة نطاق العمل', 'تقسيم المهام', 'متابعة التقدم', 'تقرير الختام'],
  ['إرسال رسالة واضحة', 'الاستماع النشط', 'عرض فكرة', 'تلقي الملاحظات'],
];

const CATEGORY_NAMES = [
  'البرمجة', 'تطوير الويب', 'تحليل البيانات', 'التصميم',
  'إدارة المشاريع', 'المهارات الشخصية', 'أساسيات', 'تطبيقات عملية',
];

const COURSE_CATEGORY_NAMES = [
  ['البرمجة', 'أساسيات'],
  ['تطوير الويب', 'البرمجة'],
  ['تحليل البيانات', 'تطبيقات عملية'],
  ['التصميم', 'تطبيقات عملية'],
  ['إدارة المشاريع', 'المهارات الشخصية'],
  ['المهارات الشخصية', 'أساسيات'],
];

const COURSE_AUDIENCES = [
  'طلاب المدارس المتوسطة',
  'طلاب المدارس الثانوية',
  'المبتدئون في المجال',
  'المهتمون بالتطوير المهني',
  'طلاب المرحلة الابتدائية',
  'المعلمون وأعضاء الهيئة التدريسية',
];

const COURSE_LENGTHS = ['12 ساعة', '16 ساعة', '10 ساعات', '8 ساعات', '14 ساعة', '6 ساعات'];

const QUESTION_SETS = [
  {
    prompt: (course: string, moduleTitle: string, topic: string) =>
      `ما الخطوة الأولى لدراسة ${topic} ضمن ${moduleTitle} في ${course}؟`,
    options: ['تحديد الهدف وتجربة تطبيقية', 'حفظ النص دون فهم', 'تخطي الأمثلة', 'تأجيل المراجعة'],
  },
  {
    prompt: (course: string, moduleTitle: string, topic: string) =>
      `كيف توظّف ${topic} داخل ${moduleTitle} في ${course}؟`,
    options: ['بمعزل عن السياق', 'بربطه بمثال عملي', 'بإهمال التفاصيل', 'باستخدام مصطلحات عشوائية'],
  },
  {
    prompt: (course: string, moduleTitle: string, topic: string) =>
      `ما نتيجة تطبيق ${topic} بصورة صحيحة أثناء دراسة ${moduleTitle}؟`,
    options: ['زيادة الالتباس', 'تكرار الخطأ', 'تحسين الفهم والتطبيق', 'إلغاء التمرين'],
  },
  {
    prompt: (_course: string, moduleTitle: string, _topic: string) =>
      `ما الأفضل عند مراجعة ${moduleTitle}؟`,
    options: ['الاكتفاء بالقراءة السريعة', 'تجاهل الملاحظات', 'عدم قياس التقدم', 'تلخيص الأفكار وتجربتها عملياً'],
  },
];

const COVER_COLORS: Array<[number, number, number]> = [
  [30, 64, 175], [16, 185, 129], [180, 83, 9],
  [124, 58, 237], [220, 38, 38], [13, 148, 136],
];

const SAMPLE_VIDEOS = [
  'https://storage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
  'https://storage.googleapis.com/gtv-videos-bucket/sample/ElephantsDream.mp4',
  'https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoyrides.mp4',
  'https://storage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
];

/** Deterministic UUID v4-shaped id, so repeated runs upsert the same rows. */
function stableId(kind: string, ...parts: Array<string | number>): string {
  const hash = createHash('sha256')
    .update([kind, ...parts].join(':'))
    .digest('hex');
  const variant = ((Number.parseInt(hash.charAt(16), 16) & 0x3) | 0x8).toString(16);
  return [
    hash.slice(0, 8),
    hash.slice(8, 12),
    `4${hash.slice(13, 16)}`,
    `${variant}${hash.slice(17, 20)}`,
    hash.slice(20, 32),
  ].join('-');
}

const pad = (value: number): string => String(value).padStart(2, '0');
const schoolPrefix = (schoolIndex: number): string => `demo.s${pad(schoolIndex + 1)}`;

/** Real-looking Arabic full name, deterministic per school and person index. */
function personName(schoolIndex: number, personIndex: number, kind: 'staff' | 'student'): string {
  const offset = kind === 'staff' ? 0 : 9;
  const female = (schoolIndex + personIndex + offset) % 4 === 0;
  const firstPool = female ? FEMALE_FIRST_NAMES : MALE_FIRST_NAMES;
  const first = firstPool[(schoolIndex * 3 + personIndex + offset) % firstPool.length];
  const father = MALE_FIRST_NAMES[(schoolIndex + personIndex * 2 + offset + 5) % MALE_FIRST_NAMES.length];
  const family = FAMILY_NAMES[(schoolIndex * 7 + personIndex * 3 + offset) % FAMILY_NAMES.length];
  return `${first} ${father} ${family}`;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Deterministic ALF-XXXX-XXXX code so re-running the seeder keeps the same codes. */
function demoStudentCode(prefix: string, studentNumber: number): string {
  const digest = createHash('sha256')
    .update(`student-code:${prefix}:st${pad(studentNumber)}`)
    .digest();
  let body = '';
  for (let i = 0; i < 8; i += 1) {
    body += CODE_ALPHABET[digest[i] % CODE_ALPHABET.length];
  }
  return `ALF-${body.slice(0, 4)}-${body.slice(4)}`;
}

/** Stable pseudo-random value in [0, 1), so re-seeding keeps the same demo access. */
function randomUnit(tag: string, ...parts: Array<string | number>): number {
  const digest = createHash('sha256')
    .update(`random:${tag}:${parts.join(':')}`)
    .digest();
  return digest.readUInt32BE(0) / 0x100000000;
}

function randomInt(min: number, max: number, tag: string, ...parts: Array<string | number>): number {
  return min + Math.floor(randomUnit(tag, ...parts) * (max - min + 1));
}

/** Small self-contained PNG writer so demo covers need no external image dependency. */
function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const name = Buffer.from(type, 'ascii');
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([name, data])), 0);
  return Buffer.concat([length, name, data, checksum]);
}

function demoCoverPng(index: number): Buffer {
  const width = 640;
  const height = 360;
  const [red, green, blue] = COVER_COLORS[index % COVER_COLORS.length];
  const raw = Buffer.alloc(height * (1 + width * 3));

  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (1 + width * 3);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x += 1) {
      const shade = (x + y) % 120 < 60 ? 1 : 0.82;
      const offset = rowStart + 1 + x * 3;
      raw[offset] = Math.round(red * shade);
      raw[offset + 1] = Math.round(green * shade);
      raw[offset + 2] = Math.round(blue * shade);
    }
  }

  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  header[10] = 0; // compression
  header[11] = 0; // filter
  header[12] = 0; // interlace

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function lessonContent(course: string, moduleTitle: string, topic: string): string {
  return [
    `<h3>${course} - ${moduleTitle}</h3>`,
    `<p>في هذا الدرس نتعرف على ${topic} من خلال أمثلة عملية واضحة.</p>`,
    '<ul><li>شرح المفاهيم الأساسية.</li><li>تطبيق عملي خطوة بخطوة.</li><li>تمارين للمراجعة.</li></ul>',
  ].join('');
}

/** Removes only deterministic demo-owned rows before a clean reseed. */
async function cleanDemoRows(tx: Tx): Promise<void> {
  const demoCourseIds = Array.from({ length: COURSE_COUNT }, (_, c) => stableId('course', c));
  const demoSchoolIds = Array.from({ length: SCHOOL_COUNT }, (_, s) => stableId('school', s));
  const demoUserIds: string[] = [];
  for (let s = 0; s < SCHOOL_COUNT; s += 1) {
    const prefix = schoolPrefix(s);
    demoUserIds.push(stableId('user', prefix, 'admin'));
    for (let t = 1; t <= TEACHERS_PER_SCHOOL; t += 1) {
      demoUserIds.push(stableId('user', prefix, `t${t}`));
    }
    for (let st = 1; st <= MAX_DEMO_STUDENTS; st += 1) {
      demoUserIds.push(stableId('user', prefix, `st${pad(st)}`));
    }
  }

  const liveSessions = await tx.liveSession.findMany({
    where: {
      OR: [
        { schoolId: { in: demoSchoolIds } },
        { courseId: { in: demoCourseIds } },
        { instructorId: { in: demoUserIds } },
      ],
    },
    select: { id: true, agoraChannel: true },
  });
  const channels = liveSessions.map((row) => row.agoraChannel).filter(Boolean);
  if (channels.length > 0) {
    await tx.liveRecordingEvent.deleteMany({ where: { channel: { in: channels } } });
  }
  await tx.liveSession.deleteMany({
    where: { id: { in: liveSessions.map((row) => row.id) } },
  });

  await tx.auditLog.deleteMany({
    where: {
      OR: [
        { actorId: { in: demoUserIds } },
        { schoolId: { in: demoSchoolIds } },
      ],
    },
  });
  await tx.offerItem.deleteMany({
    where: {
      OR: [
        { schoolId: { in: demoSchoolIds } },
        { courseId: { in: demoCourseIds } },
      ],
    },
  });
  await tx.license.deleteMany({
    where: {
      OR: [
        { schoolId: { in: demoSchoolIds } },
        { courseId: { in: demoCourseIds } },
      ],
    },
  });
  await tx.assignment.deleteMany({
    where: {
      OR: [
        { schoolId: { in: demoSchoolIds } },
        { courseId: { in: demoCourseIds } },
      ],
    },
  });
  await tx.courseAccessRequest.deleteMany({
    where: {
      OR: [
        { schoolId: { in: demoSchoolIds } },
        { courseId: { in: demoCourseIds } },
      ],
    },
  });

  await tx.user.deleteMany({ where: { id: { in: demoUserIds } } });
  await tx.school.deleteMany({ where: { id: { in: demoSchoolIds } } });
  await tx.course.deleteMany({ where: { id: { in: demoCourseIds } } });
}

async function main(): Promise<void> {
  if (/:5432\//.test(env.DATABASE_URL) && process.env.ALLOW_SEED_ON_5432 !== '1') {
    throw new Error(
      'Refusing to seed the shared instance on port 5432. Use the isolated 5433 database or set ALLOW_SEED_ON_5432=1 explicitly.',
    );
  }

  const clean = process.env.SEED_CLEAN === '1';

  const passwordHash = await hashPassword(DEMO_PASSWORD);
  // Students authenticate by code, so a single unusable placeholder hash is
  // enough for every student. Hashing inside the transaction would exceed the
  // 5s interactive-transaction timeout.
  const studentPasswordHash = await hashPassword('student-code-placeholder');
  const now = new Date();
  const assignmentDueAt = new Date(now.getTime() + 30 * DAY_MS);
  let randomizedCourseCount = 0;

  await withSystem(async (tx) => {
    if (clean) {
      await cleanDemoRows(tx);
      console.log('Cleaned deterministic demo rows.');
    }

    // -------------------------- Global categories ---------------------------
    const categoryIdsByName = new Map<string, string>();
    for (const name of CATEGORY_NAMES) {
      const existing = await tx.courseCategory.findUnique({ where: { name } });
      const categoryId = existing?.id ?? stableId('category', name);
      await tx.courseCategory.upsert({
        where: { id: categoryId },
        create: { id: categoryId, name },
        update: { name },
      });
      categoryIdsByName.set(name, categoryId);
    }

    // ---------------------------- Course library ----------------------------
    for (let c = 0; c < COURSE_COUNT; c += 1) {
      const courseId = stableId('course', c);
      const title = COURSE_TITLES[c];
      const description = `دورة تعليمية متكاملة في ${title}، مقسمة إلى ${MODULES_PER_COURSE} وحدات.`;
      const targetAudience = COURSE_AUDIENCES[c];
      const lengthLabel = COURSE_LENGTHS[c];
      const coverKey = `${stableId('cover', courseId)}.png`;
      writeFileSync(path.join(mediaDirPath, coverKey), demoCoverPng(c));
      const categoryIds = COURSE_CATEGORY_NAMES[c]
        .map((name) => categoryIdsByName.get(name))
        .filter((id): id is string => Boolean(id));

      await tx.course.upsert({
        where: { id: courseId },
        create: {
          id: courseId,
          title,
          description,
          targetAudience,
          lengthLabel,
          coverKey,
          coverType: CourseCoverType.IMAGE,
          coverUrl: null,
          status: CourseStatus.PUBLISHED,
        },
        update: {
          title,
          description,
          targetAudience,
          lengthLabel,
          coverKey,
          coverType: CourseCoverType.IMAGE,
          coverUrl: null,
          status: CourseStatus.PUBLISHED,
        },
      });
      await tx.courseCategoryLink.deleteMany({ where: { courseId } });
      await tx.courseCategoryLink.createMany({
        data: categoryIds.map((categoryId) => ({ courseId, categoryId })),
      });

      for (let m = 0; m < MODULES_PER_COURSE; m += 1) {
        const moduleId = stableId('module', courseId, m);
        const moduleTitle = MODULE_TITLES_BY_COURSE[c][m];

        await tx.module.upsert({
          where: { id: moduleId },
          create: { id: moduleId, courseId, title: moduleTitle, order: m },
          update: { title: moduleTitle, order: m },
        });

        for (let l = 0; l < LESSONS_PER_MODULE; l += 1) {
          const lessonId = stableId('lesson', moduleId, l);
          const topic = LESSON_TOPICS_BY_COURSE[c][l];
          const type = l % 2 === 0 ? LessonType.VIDEO : LessonType.TEXT;
          const videoKey =
            type === LessonType.VIDEO ? SAMPLE_VIDEOS[(c + m + l) % SAMPLE_VIDEOS.length] : null;
          const content = lessonContent(title, moduleTitle, topic);
          const lessonTitle = `${moduleTitle} - ${topic}`;
          const durationSeconds = 300 + l * 60;

          await tx.lesson.upsert({
            where: { id: lessonId },
            create: {
              id: lessonId,
              moduleId,
              title: lessonTitle,
              content,
              order: l,
              type,
              kind: LessonKind.LESSON,
              videoKey,
              durationSeconds: type === LessonType.VIDEO ? durationSeconds : null,
            },
            update: {
              title: lessonTitle,
              content,
              order: l,
              type,
              kind: LessonKind.LESSON,
              videoKey,
              durationSeconds: type === LessonType.VIDEO ? durationSeconds : null,
            },
          });
        }

        // ------------------------------ Quiz --------------------------------
        const quizId = stableId('quiz', moduleId);
        const quizTitle = `تقييم: ${moduleTitle}`;
        const quizContent = `<p>أجب عن أسئلة قصيرة حول ${moduleTitle} في ${title}.</p>`;

        await tx.lesson.upsert({
          where: { id: quizId },
          create: {
            id: quizId,
            moduleId,
            title: quizTitle,
            content: quizContent,
            order: LESSONS_PER_MODULE,
            type: LessonType.VIDEO,
            kind: LessonKind.QUIZ,
          },
          update: {
            title: quizTitle,
            content: quizContent,
            order: LESSONS_PER_MODULE,
            kind: LessonKind.QUIZ,
          },
        });

        for (let q = 0; q < 4; q += 1) {
          const questionId = stableId('question', quizId, q);
          const questionSet = QUESTION_SETS[q];
          const topic = LESSON_TOPICS_BY_COURSE[c][q];
          const prompt = questionSet.prompt(title, moduleTitle, topic);
          const options = questionSet.options;
          await tx.question.upsert({
            where: { id: questionId },
            create: {
              id: questionId,
              lessonId: quizId,
              prompt,
              options,
              correctIndex: q % options.length,
              points: 1,
              order: q,
            },
            update: {
              prompt,
              options,
              correctIndex: q % options.length,
              points: 1,
              order: q,
            },
          });
        }

        // --------------------------- Assignment -----------------------------
        const assignmentLessonId = stableId('assignment', moduleId);
        const assignmentTitle = `${moduleTitle} - تطبيق عملي`;
        const instructions = [
          `<p>طبّق ما تعلمته في ${title} - ${moduleTitle}.</p>`,
          '<p>اكتب إجابتك أو أرفق ملفاً يوضح عملك.</p>',
        ].join('');

        await tx.lesson.upsert({
          where: { id: assignmentLessonId },
          create: {
            id: assignmentLessonId,
            moduleId,
            title: assignmentTitle,
            instructions,
            order: LESSONS_PER_MODULE + 1,
            type: LessonType.VIDEO,
            kind: LessonKind.ASSIGNMENT,
            submissionType: SubmissionType.BOTH,
            maxPoints: 100,
            dueAt: assignmentDueAt,
          },
          update: {
            title: assignmentTitle,
            instructions,
            order: LESSONS_PER_MODULE + 1,
            kind: LessonKind.ASSIGNMENT,
            submissionType: SubmissionType.BOTH,
            maxPoints: 100,
            dueAt: assignmentDueAt,
          },
        });
      }
    }

    // Randomize access for every course in the library, including courses that
    // were added manually to the demo database, not just the six seed courses.
    const accessCourseIds = (
      await tx.course.findMany({ select: { id: true }, orderBy: { title: 'asc' } })
    ).map((row) => row.id);
    randomizedCourseCount = accessCourseIds.length;

    // ------------------------------- Schools --------------------------------
    for (let s = 0; s < SCHOOL_COUNT; s += 1) {
      const schoolId = stableId('school', s);
      const prefix = schoolPrefix(s);
      const studentCount = STUDENT_BASE_COUNT + (s % STUDENT_VARIANCE); // 20 - 28

      await tx.school.upsert({
        where: { id: schoolId },
        create: {
          id: schoolId,
          name: SCHOOL_NAMES[s],
          code: `DEMO-S${pad(s + 1)}`,
          status: SchoolStatus.ACTIVE,
          address: SCHOOL_ADDRESSES[s],
        },
        update: {
          name: SCHOOL_NAMES[s],
          code: `DEMO-S${pad(s + 1)}`,
          status: SchoolStatus.ACTIVE,
          address: SCHOOL_ADDRESSES[s],
        },
      });

      const classGroupId = stableId('class', schoolId);
      await tx.classGroup.upsert({
        where: { id: classGroupId },
        create: { id: classGroupId, schoolId, name: CLASS_NAMES[s], grade: '1' },
        update: { name: CLASS_NAMES[s], grade: '1' },
      });

      const staff: Array<{ key: string; nameIndex: number; role: MembershipRole }> = [
        { key: 'admin', nameIndex: 0, role: MembershipRole.SCHOOL_ADMIN },
      ];
      for (let t = 1; t <= TEACHERS_PER_SCHOOL; t += 1) {
        staff.push({
          key: `t${t}`,
          nameIndex: t,
          role: MembershipRole.SCHOOL_TEACHER,
        });
      }

      for (const member of staff) {
        const userId = stableId('user', prefix, member.key);
        const email = `${prefix}.${member.key}@alif.test`;
        const name = personName(s, member.nameIndex, 'staff');

        await tx.user.upsert({
          where: { id: userId },
          create: {
            id: userId,
            email,
            name,
            passwordHash,
            globalRole: 'NONE',
          },
          update: {
            email,
            name,
            passwordHash,
            globalRole: 'NONE',
          },
        });

        await tx.schoolMembership.upsert({
          where: { id: stableId('membership', userId, schoolId) },
          create: {
            id: stableId('membership', userId, schoolId),
            userId,
            schoolId,
            role: member.role,
            status: MembershipStatus.ACTIVE,
          },
          update: { role: member.role, status: MembershipStatus.ACTIVE },
        });
      }

      for (let st = 1; st <= studentCount; st += 1) {
        const userId = stableId('user', prefix, `st${pad(st)}`);
        const email = `${prefix}.st${pad(st)}@alif.test`;
        const studentCode = demoStudentCode(prefix, st);
        const name = personName(s, st, 'student');

        await tx.user.upsert({
          where: { id: userId },
          create: {
            id: userId,
            email,
            name,
            passwordHash: studentPasswordHash,
            globalRole: 'NONE',
          },
          update: {
            email,
            name,
            passwordHash: studentPasswordHash,
            globalRole: 'NONE',
          },
        });

        await tx.schoolMembership.upsert({
          where: { id: stableId('membership', userId, schoolId) },
          create: {
            id: stableId('membership', userId, schoolId),
            userId,
            schoolId,
            classGroupId,
            role: MembershipRole.STUDENT,
            studentCode,
            status: MembershipStatus.ACTIVE,
          },
          update: {
            classGroupId,
            role: MembershipRole.STUDENT,
            studentCode,
            status: MembershipStatus.ACTIVE,
          },
        });
      }

      // Deterministically randomized course access: active/pending/expired
      // licenses, varied seat counts, and class, per-student or no assignment.
      // Re-running keeps the same distribution while resetting stale demo rows.
      const demoStudentIds = Array.from(
        { length: MAX_DEMO_STUDENTS },
        (_, index) => stableId('user', prefix, `st${pad(index + 1)}`),
      );

      for (const courseId of accessCourseIds) {
        const statusRoll = randomUnit('license-status', schoolId, courseId);
        const status =
          statusRoll < 0.7
            ? LicenseStatus.ACTIVE
            : statusRoll < 0.85
              ? LicenseStatus.PENDING
              : LicenseStatus.EXPIRED;
        const expiryOffsetDays =
          status === LicenseStatus.EXPIRED
            ? -randomInt(1, 180, 'license-expired-days', schoolId, courseId)
            : randomInt(180, 720, 'license-active-days', schoolId, courseId);
        const expiresAt = new Date(now.getTime() + expiryOffsetDays * DAY_MS);
        const activatedAt =
          status === LicenseStatus.PENDING
            ? null
            : new Date(
                expiresAt.getTime() -
                  randomInt(30, 150, 'license-activated-days', schoolId, courseId) * DAY_MS,
              );
        const seatRatio = 0.5 + randomUnit('license-seat-ratio', schoolId, courseId) * 0.6;
        const seats = Math.max(1, Math.round(studentCount * seatRatio));
        const periodMonths = LICENSE_PERIODS[
          randomInt(0, LICENSE_PERIODS.length - 1, 'license-period', schoolId, courseId)
        ];

        await tx.license.upsert({
          where: { id: stableId('license', schoolId, courseId) },
          create: {
            id: stableId('license', schoolId, courseId),
            schoolId,
            courseId,
            seats,
            periodMonths,
            status,
            activatedAt,
            expiresAt,
          },
          update: { seats, periodMonths, status, activatedAt, expiresAt },
        });

        const assignmentRoll = randomUnit('assignment-mode', schoolId, courseId);
        const assignmentMode =
          assignmentRoll < 0.1 ? 'none' : assignmentRoll < 0.5 ? 'class' : 'student';
        const dueAt = new Date(
          now.getTime() + randomInt(7, 120, 'assignment-due', schoolId, courseId) * DAY_MS,
        );

        // Remove both the old class row and any direct rows from previous runs
        // so re-seeding really changes each user's effective course access.
        await tx.assignment.deleteMany({
          where: {
            schoolId,
            courseId,
            OR: [
              { id: stableId('course-assignment', schoolId, courseId) },
              { classGroupId },
              { studentId: { in: demoStudentIds } },
            ],
          },
        });

        if (assignmentMode === 'class') {
          await tx.assignment.upsert({
            where: { id: stableId('course-assignment', schoolId, courseId) },
            create: {
              id: stableId('course-assignment', schoolId, courseId),
              schoolId,
              courseId,
              target: AssignmentTarget.CLASS,
              classGroupId,
              dueAt,
            },
            update: { target: AssignmentTarget.CLASS, classGroupId, studentId: null, dueAt },
          });
        } else if (assignmentMode === 'student') {
          const density = 0.3 + randomUnit('assignment-density', schoolId, courseId) * 0.55;
          const assignedStudentIds: string[] = [];
          for (let st = 1; st <= studentCount; st += 1) {
            if (randomUnit('assignment-student', schoolId, courseId, st) < density) {
              assignedStudentIds.push(stableId('user', prefix, `st${pad(st)}`));
            }
          }
          if (assignedStudentIds.length === 0) {
            const fallback = randomInt(1, studentCount, 'assignment-fallback', schoolId, courseId);
            assignedStudentIds.push(stableId('user', prefix, `st${pad(fallback)}`));
          }

          for (const studentId of assignedStudentIds) {
            const assignmentId = stableId('student-assignment', schoolId, courseId, studentId);
            await tx.assignment.upsert({
              where: { id: assignmentId },
              create: {
                id: assignmentId,
                schoolId,
                courseId,
                target: AssignmentTarget.STUDENT,
                studentId,
                dueAt,
              },
              update: {
                target: AssignmentTarget.STUDENT,
                classGroupId: null,
                studentId,
                dueAt,
              },
            });
          }
        }
      }
    }
  });

  console.log(
    `${clean ? 'Clean reseed' : 'Seed'} ready: ${SCHOOL_COUNT} schools, ${COURSE_COUNT} seed courses x ${MODULES_PER_COURSE} units ` +
      `x (${LESSONS_PER_MODULE} lessons + 1 quiz + 1 assignment). Randomized licenses, seats and ` +
      `class/student assignments across ${randomizedCourseCount} courses. ` +
      `Staff password: ${DEMO_PASSWORD}; students use generated codes.`,
  );
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
