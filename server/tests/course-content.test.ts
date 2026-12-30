import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { loginUser } from './auth-helpers.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const app = createApp();

let ownerToken: string;
let teacherToken: string;
let studentToken: string;
let otherStudentToken: string;
let schoolId: string;
let studentId: string;
let otherStudentId: string;
let courseId: string;
let moduleId: string;
let lessonId: string;
let textLessonId: string;
let quizId: string;
let assignmentId: string;

const emails = {
  owner: `content-owner-${unique}@test.local`,
  teacher: `content-teacher-${unique}@test.local`,
  student: `content-student-${unique}@test.local`,
  other: `content-other-${unique}@test.local`,
};

async function login(email: string): Promise<string> {
  return loginUser(app, email, password);
}

beforeAll(async () => {
  const hash = await hashPassword(password);
  await withSystem(async (tx) => {
    await tx.user.create({
      data: {
        email: emails.owner,
        name: 'Content Owner',
        passwordHash: hash,
        globalRole: 'PLATFORM_OWNER',
      },
    });
    const teacher = await tx.user.create({
      data: { email: emails.teacher, name: 'Content Teacher', passwordHash: hash },
    });
    const student = await tx.user.create({
      data: { email: emails.student, name: 'Content Student', passwordHash: hash },
    });
    const other = await tx.user.create({
      data: { email: emails.other, name: 'Other Student', passwordHash: hash },
    });
    studentId = student.id;
    otherStudentId = other.id;
    const school = await tx.school.create({ data: { name: 'Content School', code: `CT${unique}` } });
    schoolId = school.id;
    await tx.schoolMembership.createMany({
      data: [
        { userId: teacher.id, schoolId, role: 'SCHOOL_TEACHER' },
        { userId: student.id, schoolId, role: 'STUDENT' },
        { userId: other.id, schoolId, role: 'STUDENT' },
      ],
    });
    const course = await tx.course.create({
      data: { title: `Content Course ${unique}`, status: 'PUBLISHED' },
    });
    courseId = course.id;
    await tx.license.create({
      data: {
        schoolId,
        courseId,
        seats: 5,
        periodMonths: 1,
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    });
    await tx.assignment.createMany({
      data: [
        { schoolId, courseId, target: 'STUDENT', studentId },
        { schoolId, courseId, target: 'STUDENT', studentId: other.id },
      ],
    });
    const module = await tx.module.create({
      data: { courseId, title: 'وحدة المحتوى', order: 0 },
    });
    moduleId = module.id;
  });
  ownerToken = await login(emails.owner);
  teacherToken = await login(emails.teacher);
  studentToken = await login(emails.student);
  otherStudentToken = await login(emails.other);
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.submission.deleteMany({ where: { lessonId: assignmentId } });
    await tx.question.deleteMany({ where: { lessonId: quizId } });
    await tx.lesson.deleteMany({ where: { moduleId } });
    await tx.module.deleteMany({ where: { id: moduleId } });
    await tx.assignment.deleteMany({ where: { schoolId, courseId } });
    await tx.license.deleteMany({ where: { schoolId, courseId } });
    await tx.course.delete({ where: { id: courseId } });
    await tx.schoolMembership.deleteMany({ where: { schoolId } });
    await tx.school.delete({ where: { id: schoolId } });
    const fixtureEmails = Object.values(emails);
    const users = await tx.user.findMany({
      where: { email: { in: fixtureEmails } },
      select: { id: true },
    });
    await tx.auditLog.deleteMany({
      where: { actorId: { in: users.map((user) => user.id) } },
    });
    await tx.user.deleteMany({ where: { email: { in: fixtureEmails } } });
  });
  await prisma.$disconnect();
});

describe('course content items', () => {
  it('creates lessons, quizzes and assignments in one ordered module', async () => {
    const lesson = await request(app)
      .post(`/api/v1/library/modules/${moduleId}/lessons`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ title: 'درس عادي', order: 0 });
    expect(lesson.status).toBe(201);
    expect(lesson.body.kind).toBe('LESSON');
    lessonId = lesson.body.id;

    const quiz = await request(app)
      .post(`/api/v1/library/modules/${moduleId}/lessons`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ title: 'اختبار الوحدة', kind: 'QUIZ', order: 1 });
    expect(quiz.status).toBe(201);
    expect(quiz.body.kind).toBe('QUIZ');
    quizId = quiz.body.id;

    const assignment = await request(app)
      .post(`/api/v1/library/modules/${moduleId}/lessons`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        title: 'تكليف الوحدة',
        kind: 'ASSIGNMENT',
        order: 2,
        instructions: '<p>اكتب بحثاً قصيراً</p>',
        dueAt: new Date(Date.now() + 3_600_000).toISOString(),
        submissionType: 'BOTH',
        maxPoints: 10,
      });
    expect(assignment.status).toBe(201);
    expect(assignment.body.kind).toBe('ASSIGNMENT');
    expect(assignment.body.maxPoints).toBe(10);
    expect(assignment.body.instructions).toContain('اكتب بحثاً قصيراً');
    assignmentId = assignment.body.id;

    const detail = await request(app)
      .get(`/api/v1/library/courses/${courseId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(detail.status).toBe(200);
    const items = detail.body.modules[0].lessons as Array<{ kind: string; order: number }>;
    expect(items.map((item) => item.kind)).toEqual(['LESSON', 'QUIZ', 'ASSIGNMENT']);
    expect(items.map((item) => item.order)).toEqual([0, 1, 2]);
  });

  it('creates editor-only TEXT lessons and hides raw video keys', async () => {
    const created = await request(app)
      .post(`/api/v1/library/modules/${moduleId}/lessons`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ title: 'درس نصي', type: 'TEXT', content: '<p>محتوى الدرس</p>', order: 3 });
    expect(created.status).toBe(201);
    expect(created.body.type).toBe('TEXT');
    expect(created.body.videoUrl).toBeNull();
    expect(created.body.attachments).toEqual([]);
    expect(created.body).not.toHaveProperty('videoKey');
    textLessonId = created.body.id;

    const withVideo = await request(app)
      .post(`/api/v1/library/modules/${moduleId}/lessons`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ title: 'نص مع فيديو', type: 'TEXT', videoKey: 'https://example.com/a.mp4' });
    expect(withVideo.status).toBe(400);

    const patch = await request(app)
      .patch(`/api/v1/library/lessons/${textLessonId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ videoKey: 'https://example.com/a.mp4' });
    expect(patch.status).toBe(400);

    const liveRecording = await request(app)
      .post(`/api/v1/library/modules/${moduleId}/lessons`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ title: 'تسجيل يدوي', type: 'LIVE_RECORDING' });
    expect(liveRecording.status).toBe(400);
  });

  it('shares downloadable attachments without exposing storage keys', async () => {
    const denied = await request(app).get(`/api/v1/library/lessons/${textLessonId}/attachments`);
    expect(denied.status).toBe(401);

    const uploaded = await request(app)
      .post(`/api/v1/library/lessons/${textLessonId}/attachments`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('lesson notes'), {
        filename: 'lesson-notes.txt',
        contentType: 'text/plain',
      });
    expect(uploaded.status).toBe(201);
    expect(uploaded.body.fileName).toBe('lesson-notes.txt');
    expect(uploaded.body).not.toHaveProperty('fileKey');
    const attachmentId = uploaded.body.id as string;

    const list = await request(app)
      .get(`/api/v1/library/lessons/${textLessonId}/attachments`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).not.toHaveProperty('fileKey');

    const downloaded = await request(app)
      .get(`/api/v1/library/attachments/${attachmentId}/file`)
      .set('Authorization', `Bearer ${otherStudentToken}`);
    expect(downloaded.status).toBe(200);
    expect(downloaded.text).toBe('lesson notes');
    expect(downloaded.headers['content-disposition']).toContain('attachment');

    const detail = await request(app)
      .get(`/api/v1/library/courses/${courseId}`)
      .set('Authorization', `Bearer ${studentToken}`);
    const textLesson = detail.body.modules[0].lessons.find(
      (item: { id: string }) => item.id === textLessonId,
    );
    expect(textLesson.attachments).toHaveLength(1);
    expect(textLesson.attachments[0]).not.toHaveProperty('fileKey');

    const quizFile = await request(app)
      .post(`/api/v1/library/lessons/${quizId}/attachments`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('invalid'), {
        filename: 'notes.txt',
        contentType: 'text/plain',
      });
    expect(quizFile.status).toBe(400);

    const liveLesson = await withSystem((tx) =>
      tx.lesson.create({
        data: {
          moduleId,
          title: 'تسجيل آلي',
          type: 'LIVE_RECORDING',
          videoKey: `recordings/${unique}.mp4`,
          order: 4,
        },
      }),
    );
    const liveFile = await request(app)
      .post(`/api/v1/library/lessons/${liveLesson.id}/attachments`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .attach('file', Buffer.from('invalid'), {
        filename: 'notes.txt',
        contentType: 'text/plain',
      });
    expect(liveFile.status).toBe(400);

    const removed = await request(app)
      .delete(`/api/v1/library/attachments/${attachmentId}`)
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(removed.status).toBe(200);
    expect(removed.body).toEqual({ id: attachmentId });
  });

  it('keeps content kind and delivery type fixed after creation', async () => {
    const res = await request(app)
      .patch(`/api/v1/library/lessons/${lessonId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ kind: 'QUIZ', type: 'LIVE_RECORDING', content: '<p>محتوى محدّث</p>' });
    expect(res.status).toBe(200);
    expect(res.body.kind).toBe('LESSON');
    expect(res.body.type).toBe('VIDEO');
    expect(res.body.content).toContain('محتوى محدّث');
  });

  it('rejects interactive definitions on text, video, recording and assignment items', async () => {
    const definition = {
      config: {
        kind: 'SINGLE_CHOICE',
        skillCodes: [],
        participantMode: 'INDIVIDUAL',
        options: ['أ', 'ب'],
      },
      answerSpec: {
        kind: 'SINGLE_CHOICE',
        options: ['أ', 'ب'],
        correctIndex: 0,
      },
    };
    const recordingId = await withSystem(async (tx) => {
      const recording = await tx.lesson.create({
        data: { moduleId, title: 'تسجيل لقاء', type: 'LIVE_RECORDING', order: 4 },
      });
      return recording.id;
    });
    for (const id of [textLessonId, lessonId, recordingId, assignmentId]) {
      const res = await request(app)
        .put(`/api/v1/activities/lessons/${id}/definition`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send(definition);
      expect(res.status).toBe(400);
    }

    const activity = await request(app)
      .post(`/api/v1/library/modules/${moduleId}/lessons`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ title: 'نشاط مستقل', kind: 'ACTIVITY', order: 5 });
    expect(activity.status).toBe(201);
    const saved = await request(app)
      .put(`/api/v1/activities/lessons/${activity.body.id}/definition`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(definition);
    expect(saved.status).toBe(200);
    expect(saved.body).not.toHaveProperty('answerSpec');
  });

  it('lists quiz and assignment items in student overviews', async () => {
    const quizzes = await request(app)
      .get('/api/v1/library/quizzes/me')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(quizzes.status).toBe(200);
    expect(quizzes.body.some((item: { id: string }) => item.id === quizId)).toBe(true);

    const assignments = await request(app)
      .get('/api/v1/library/assignments/me')
      .set('Authorization', `Bearer ${studentToken}`);
    expect(assignments.status).toBe(200);
    expect(assignments.body.some((item: { id: string }) => item.id === assignmentId)).toBe(true);
  });

  it('grades a quiz item on the server', async () => {
    const question = await request(app)
      .post(`/api/v1/library/lessons/${quizId}/questions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ prompt: 'سؤال الاختبار', options: ['أ', 'ب'], correctIndex: 1, points: 2 });
    expect(question.status).toBe(201);

    const result = await request(app)
      .post(`/api/v1/library/lessons/${quizId}/quiz/submit`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ answers: [1] });
    expect(result.status).toBe(200);
    expect(result.body.earnedPoints).toBe(2);
    expect(result.body.results).toEqual([true]);
    expect(result.body).not.toHaveProperty('correctIndex');
  });
});

describe('assignment submissions', () => {
  it('keeps each student to their own submission', async () => {
    const mine = await request(app)
      .post(`/api/v1/library/lessons/${assignmentId}/submissions`)
      .set('Authorization', `Bearer ${studentToken}`)
      .field('text', 'إجابتي الخاصة');
    expect(mine.status).toBe(201);
    expect(mine.body.text).toBe('إجابتي الخاصة');
    expect(mine.body.status).toBe('SUBMITTED');

    const own = await request(app)
      .get(`/api/v1/library/lessons/${assignmentId}/submissions`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(own.status).toBe(200);
    expect(own.body.items).toHaveLength(1);
    expect(own.body.items[0].text).toBe('إجابتي الخاصة');

    const other = await request(app)
      .get(`/api/v1/library/lessons/${assignmentId}/submissions`)
      .set('Authorization', `Bearer ${otherStudentToken}`);
    expect(other.status).toBe(200);
    expect(other.body.items).toHaveLength(0);

    const teacher = await request(app)
      .get(`/api/v1/library/lessons/${assignmentId}/submissions`)
      .set('Authorization', `Bearer ${teacherToken}`);
    expect(teacher.status).toBe(200);
    expect(teacher.body.items).toHaveLength(1);
  });

  it('lets only teachers grade and enforces the maximum points', async () => {
    const list = await request(app)
      .get(`/api/v1/library/lessons/${assignmentId}/submissions`)
      .set('Authorization', `Bearer ${teacherToken}`);
    const submissionId = list.body.items[0].id as string;

    const denied = await request(app)
      .patch(`/api/v1/library/submissions/${submissionId}/grade`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ points: 5 });
    expect(denied.status).toBe(403);

    const tooHigh = await request(app)
      .patch(`/api/v1/library/submissions/${submissionId}/grade`)
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ points: 20 });
    expect(tooHigh.status).toBe(400);

    const graded = await request(app)
      .patch(`/api/v1/library/submissions/${submissionId}/grade`)
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ points: 8, feedback: 'جيد' });
    expect(graded.status).toBe(200);
    expect(graded.body.status).toBe('GRADED');
    expect(graded.body.points).toBe(8);
    expect(graded.body.feedback).toBe('جيد');

    const mine = await request(app)
      .get(`/api/v1/library/lessons/${assignmentId}/submissions/me`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(mine.body.points).toBe(8);
  });

  it('keeps a grade until the teacher returns the work, and marks late hand-ins', async () => {
    const send = (text: string) =>
      request(app)
        .post(`/api/v1/library/lessons/${assignmentId}/submissions`)
        .set('Authorization', `Bearer ${studentToken}`)
        .field('text', text);
    const mine = () =>
      request(app)
        .get(`/api/v1/library/lessons/${assignmentId}/submissions/me`)
        .set('Authorization', `Bearer ${studentToken}`);
    const setDue = (dueAt: Date | null) =>
      withSystem((tx) => tx.lesson.update({ where: { id: assignmentId }, data: { dueAt } }));

    expect((await send('replacement')).status).toBe(409);
    const kept = await mine();
    expect(kept.body.points).toBe(8);
    expect(kept.body.isLate).toBe(false);

    const returned = await request(app)
      .patch(`/api/v1/library/submissions/${kept.body.id}/grade`)
      .set('Authorization', `Bearer ${teacherToken}`)
      .send({ points: 8, status: 'RETURNED' });
    expect(returned.status).toBe(200);

    await setDue(new Date(Date.now() - 60_000));
    const late = await send('after the due date');
    expect(late.status).toBe(201);
    expect(late.body.isLate).toBe(true);
    expect(late.body.status).toBe('SUBMITTED');

    await setDue(new Date(Date.now() + 86_400_000));
    expect((await send('before the due date')).body.isLate).toBe(false);
    await setDue(null);
  });

  it('accepts file hand-ins and protects downloads', async () => {
    const submitted = await request(app)
      .post(`/api/v1/library/lessons/${assignmentId}/submissions`)
      .set('Authorization', `Bearer ${otherStudentToken}`)
      .field('text', 'تقرير مرفق')
      .attach('file', Buffer.from('assignment report'), {
        filename: 'report.txt',
        contentType: 'text/plain',
      });
    expect(submitted.status).toBe(201);
    expect(submitted.body.fileName).toBe('report.txt');
    expect(submitted.body).not.toHaveProperty('fileKey');

    const denied = await request(app)
      .get(`/api/v1/library/submissions/${submitted.body.id}/file`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(denied.status).toBe(403);

    const allowed = await request(app)
      .get(`/api/v1/library/submissions/${submitted.body.id}/file`)
      .set('Authorization', `Bearer ${otherStudentToken}`);
    expect(allowed.status).toBe(200);
    expect(allowed.text).toBe('assignment report');
  });

  it('rejects unsupported file types', async () => {
    const res = await request(app)
      .post(`/api/v1/library/lessons/${assignmentId}/submissions`)
      .set('Authorization', `Bearer ${otherStudentToken}`)
      .attach('file', Buffer.from('MZ'), {
        filename: 'malware.exe',
        contentType: 'application/octet-stream',
      });
    expect(res.status).toBe(400);
  });

  it('refuses submissions on non-assignment items', async () => {
    const res = await request(app)
      .post(`/api/v1/library/lessons/${lessonId}/submissions`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ text: 'محاولة' });
    expect(res.status).toBe(400);
  });
});
