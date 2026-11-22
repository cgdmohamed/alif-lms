import { randomUUID } from 'node:crypto';
import type { School, User } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma, withSchool, withSystem } from '../src/db.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);

let schoolA: School;
let schoolB: School;
let userA: User;
let userB: User;
let owner: User;

beforeAll(async () => {
  await withSystem(async (tx) => {
    owner = await tx.user.create({
      data: {
        email: `owner-${unique}@test.local`,
        name: 'Owner',
        passwordHash: await hashPassword('Password123!'),
        globalRole: 'PLATFORM_OWNER',
      },
    });
    schoolA = await tx.school.create({ data: { name: 'School A', code: `A${unique}` } });
    schoolB = await tx.school.create({ data: { name: 'School B', code: `B${unique}` } });
    userA = await tx.user.create({
      data: {
        email: `a-${unique}@test.local`,
        name: 'A',
        passwordHash: await hashPassword('Password123!'),
      },
    });
    userB = await tx.user.create({
      data: {
        email: `b-${unique}@test.local`,
        name: 'B',
        passwordHash: await hashPassword('Password123!'),
      },
    });
    await tx.schoolMembership.create({
      data: { userId: userA.id, schoolId: schoolA.id, role: 'STUDENT' },
    });
    await tx.schoolMembership.create({
      data: { userId: userB.id, schoolId: schoolB.id, role: 'STUDENT' },
    });
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.school.delete({ where: { id: schoolA.id } });
    await tx.school.delete({ where: { id: schoolB.id } });
    await tx.user.deleteMany({ where: { id: { in: [userA.id, userB.id, owner.id] } } });
  });
  await prisma.$disconnect();
});

describe('Row Level Security tenant isolation', () => {
  it('a school member sees only their own school memberships', async () => {
    const rows = await withSchool(schoolA.id, userA.id, (tx) =>
      tx.schoolMembership.findMany(),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.schoolId).toBe(schoolA.id);
  });

  it('a school member cannot read another school membership by id', async () => {
    const other = await withSystem((tx) =>
      tx.schoolMembership.findFirst({ where: { schoolId: schoolB.id } }),
    );
    expect(other).not.toBeNull();

    const leaked = await withSchool(schoolA.id, userA.id, (tx) =>
      tx.schoolMembership.findUnique({ where: { id: other!.id } }),
    );
    expect(leaked).toBeNull();
  });

  it('a school member cannot read another school record', async () => {
    const leaked = await withSchool(schoolA.id, userA.id, (tx) =>
      tx.school.findUnique({ where: { id: schoolB.id } }),
    );
    expect(leaked).toBeNull();
  });

  it('a school member cannot write a row for another school', async () => {
    await expect(
      withSchool(schoolA.id, userA.id, (tx) =>
        tx.schoolMembership.create({
          data: { userId: userB.id, schoolId: schoolB.id, role: 'STUDENT' },
        }),
      ),
    ).rejects.toThrow();
  });

  it('platform context sees every school', async () => {
    const rows = await withSystem((tx) =>
      tx.school.findMany({ where: { id: { in: [schoolA.id, schoolB.id] } } }),
    );
    expect(rows).toHaveLength(2);
  });
});
