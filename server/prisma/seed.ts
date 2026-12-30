import '../src/env.js';
import { withSystem, prisma } from '../src/db.js';
import { env } from '../src/env.js';
import { ensureDirectSchool } from '../src/modules/individuals/direct-school.js';
import { hashPassword } from '../src/utils/password.js';

async function main() {
  // The virtual school is an internal compatibility tenant (unified plan):
  // seeded idempotently so individual learners always have a home tenant.
  await withSystem(async (tx) => {
    await ensureDirectSchool(tx);
  });
  console.log('مدرسة «التعلم الفردي» (توافق داخلي) جاهزة');

  const email = env.PLATFORM_OWNER_EMAIL;
  const password = env.PLATFORM_OWNER_PASSWORD;
  if (!email || !password) {
    console.warn('PLATFORM_OWNER_EMAIL / PLATFORM_OWNER_PASSWORD غير مضبوطين — تم تخطي إنشاء المالك');
    return;
  }

  await withSystem(async (tx) => {
    const existing = await tx.user.findUnique({ where: { email: email.toLowerCase() } });
    if (existing) {
      await tx.user.update({
        where: { id: existing.id },
        data: {
          globalRole: 'PLATFORM_OWNER',
          staffDeactivatedAt: null,
          globalRoles: {
            upsert: {
              where: { userId_role: { userId: existing.id, role: 'PLATFORM_OWNER' } },
              create: { role: 'PLATFORM_OWNER' },
              update: {},
            },
          },
        },
      });
      console.log(`مدير المنصة موجود بالفعل: ${email}`);
      return;
    }

    await tx.user.create({
      data: {
        email: email.toLowerCase(),
        name: env.PLATFORM_OWNER_NAME ?? 'مدير المنصة',
        passwordHash: await hashPassword(password),
        globalRole: 'PLATFORM_OWNER',
        globalRoles: { create: { role: 'PLATFORM_OWNER' } },
      },
    });
    console.log(`تم إنشاء مدير المنصة: ${email}`);
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
