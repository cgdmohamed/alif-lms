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
 * instead of duplicating it. Course licenses, seats and assignments use stable
 * pseudo-random values, giving each school/student a varied but repeatable set
 * of accessible courses. Staff use DEMO_PASSWORD below; students use their
 * generated ALF-XXXX-XXXX code shown in the admin members table.
 */
import '../src/env.js';
import { createHash } from 'node:crypto';
import {
  AssignmentTarget,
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
import { prisma, withSystem } from '../src/db.js';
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

const COURSE_TITLES = [
  'أساسيات البرمجة',
  'تطوير الويب الحديث',
  'تحليل البيانات',
  'التصميم الرقمي',
  'إدارة المشاريع',
  'مهارات التواصل',
];

const LESSON_TOPICS = ['المفاهيم الأساسية', 'تطبيق عملي', 'أمثلة متقدمة', 'مراجعة وتلخيص'];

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

function lessonContent(course: string, unit: number, topic: string): string {
  return [
    `<h3>${course} - الوحدة ${unit}</h3>`,
    `<p>في هذا الدرس نتعرف على ${topic} من خلال أمثلة عملية واضحة.</p>`,
    '<ul><li>شرح المفاهيم الأساسية.</li><li>تطبيق عملي خطوة بخطوة.</li><li>تمارين للمراجعة.</li></ul>',
  ].join('');
}

async function main(): Promise<void> {
  if (/:5432\//.test(env.DATABASE_URL) && process.env.ALLOW_SEED_ON_5432 !== '1') {
    throw new Error(
      'Refusing to seed the shared instance on port 5432. Use the isolated 5433 database or set ALLOW_SEED_ON_5432=1 explicitly.',
    );
  }

  const passwordHash = await hashPassword(DEMO_PASSWORD);
  // Students authenticate by code, so a single unusable placeholder hash is
  // enough for every student. Hashing inside the transaction would exceed the
  // 5s interactive-transaction timeout.
  const studentPasswordHash = await hashPassword('student-code-placeholder');
  const now = new Date();
  const assignmentDueAt = new Date(now.getTime() + 30 * DAY_MS);
  let randomizedCourseCount = 0;

  await withSystem(async (tx) => {
    // ---------------------------- Course library ----------------------------
    for (let c = 0; c < COURSE_COUNT; c += 1) {
      const courseId = stableId('course', c);
      const title = COURSE_TITLES[c];
      const description = `دورة تعليمية متكاملة في ${title}، مقسمة إلى ${MODULES_PER_COURSE} وحدات.`;

      await tx.course.upsert({
        where: { id: courseId },
        create: { id: courseId, title, description, status: CourseStatus.PUBLISHED },
        update: { title, description, status: CourseStatus.PUBLISHED },
      });

      for (let m = 0; m < MODULES_PER_COURSE; m += 1) {
        const moduleId = stableId('module', courseId, m);
        const moduleTitle = `الوحدة ${m + 1}`;

        await tx.module.upsert({
          where: { id: moduleId },
          create: { id: moduleId, courseId, title: moduleTitle, order: m },
          update: { title: moduleTitle, order: m },
        });

        for (let l = 0; l < LESSONS_PER_MODULE; l += 1) {
          const lessonId = stableId('lesson', moduleId, l);
          const topic = LESSON_TOPICS[l];
          const type = l % 2 === 0 ? LessonType.VIDEO : LessonType.TEXT;
          const videoKey =
            type === LessonType.VIDEO ? SAMPLE_VIDEOS[(c + m + l) % SAMPLE_VIDEOS.length] : null;
          const content = lessonContent(title, m + 1, topic);
          const lessonTitle = `الدرس ${l + 1}: ${topic}`;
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
        const quizTitle = `اختبار الوحدة ${m + 1}`;
        const quizContent = `<p>أجب عن ${4} أسئلة حول ${title} - ${moduleTitle}.</p>`;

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
          const prompt = `س${q + 1}: ما المقصود بـ ${LESSON_TOPICS[q]} في ${title}؟`;
          const options = [
            `مفهوم أساسي في ${title}`,
            'خطوة اختيارية لا تأثير لها',
            'مصطلح يخص وحدة أخرى',
            'لا توجد إجابة صحيحة',
          ];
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
        const assignmentTitle = `تكليف الوحدة ${m + 1}`;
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
      const prefix = `demo.s${pad(s + 1)}`;
      const studentCount = STUDENT_BASE_COUNT + (s % STUDENT_VARIANCE); // 20 - 28

      await tx.school.upsert({
        where: { id: schoolId },
        create: {
          id: schoolId,
          name: SCHOOL_NAMES[s],
          code: `DEMO-S${pad(s + 1)}`,
          status: SchoolStatus.ACTIVE,
          address: `الرياض - ${SCHOOL_NAMES[s]}`,
        },
        update: {
          name: SCHOOL_NAMES[s],
          code: `DEMO-S${pad(s + 1)}`,
          status: SchoolStatus.ACTIVE,
          address: `الرياض - ${SCHOOL_NAMES[s]}`,
        },
      });

      const classGroupId = stableId('class', schoolId);
      await tx.classGroup.upsert({
        where: { id: classGroupId },
        create: { id: classGroupId, schoolId, name: 'الصف الأول', grade: '1' },
        update: { name: 'الصف الأول', grade: '1' },
      });

      const staff: Array<{ key: string; name: string; role: MembershipRole }> = [
        { key: 'admin', name: 'مدير المدرسة', role: MembershipRole.SCHOOL_ADMIN },
      ];
      for (let t = 1; t <= TEACHERS_PER_SCHOOL; t += 1) {
        staff.push({
          key: `t${t}`,
          name: `المعلم ${t}`,
          role: MembershipRole.SCHOOL_TEACHER,
        });
      }

      for (const member of staff) {
        const userId = stableId('user', prefix, member.key);
        const email = `${prefix}.${member.key}@alif.test`;

        await tx.user.upsert({
          where: { id: userId },
          create: {
            id: userId,
            email,
            name: `${SCHOOL_NAMES[s]} - ${member.name}`,
            passwordHash,
            globalRole: 'NONE',
          },
          update: {
            email,
            name: `${SCHOOL_NAMES[s]} - ${member.name}`,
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

        await tx.user.upsert({
          where: { id: userId },
          create: {
            id: userId,
            email,
            name: `${SCHOOL_NAMES[s]} - الطالب ${st}`,
            passwordHash: studentPasswordHash,
            globalRole: 'NONE',
          },
          update: {
            email,
            name: `${SCHOOL_NAMES[s]} - الطالب ${st}`,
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
    `Seed ready: ${SCHOOL_COUNT} schools, ${COURSE_COUNT} seed courses x ${MODULES_PER_COURSE} units ` +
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
