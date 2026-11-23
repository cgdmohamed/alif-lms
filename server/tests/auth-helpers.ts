import type { Express } from 'express';
import request from 'supertest';
import { withSystem } from '../src/db.js';
import { generateStudentCode } from '../src/utils/student-code.js';

/**
 * Test login helper: students use their generated code, staff keep email/password.
 * Fixtures that create memberships directly may not have a code yet, so one is
 * assigned on demand.
 */
export async function loginUser(
  app: Express,
  email: string,
  password: string,
): Promise<string> {
  const membership = await withSystem((tx) =>
    tx.schoolMembership.findFirst({
      where: { user: { email }, status: 'ACTIVE' },
      select: { id: true, role: true, studentCode: true },
      orderBy: { createdAt: 'asc' },
    }),
  );

  if (membership?.role === 'STUDENT') {
    const code =
      membership.studentCode ??
      (await withSystem(async (tx) => {
        const generated = generateStudentCode();
        await tx.schoolMembership.update({
          where: { id: membership.id },
          data: { studentCode: generated },
        });
        return generated;
      }));

    const res = await request(app).post('/api/v1/auth/student-login').send({ code });
    if (res.status !== 200) {
      throw new Error(`student-login failed (${res.status}): ${JSON.stringify(res.body)}`);
    }
    return res.body.accessToken as string;
  }

  const res = await request(app).post('/api/v1/auth/login').send({ email, password });
  if (res.status !== 200) {
    throw new Error(`login failed (${res.status}): ${JSON.stringify(res.body)}`);
  }
  return res.body.accessToken as string;
}
