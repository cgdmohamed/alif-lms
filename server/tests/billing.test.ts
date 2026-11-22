import { randomUUID } from 'node:crypto';
import { LicenseStatus } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma, withSystem } from '../src/db.js';
import { createOffer, issueInvoice, recordInstallment } from '../src/modules/billing/billing.service.js';
import { buildInvoicePdf } from '../src/modules/billing/invoice-pdf.service.js';
import { hashPassword } from '../src/utils/password.js';

const unique = randomUUID().slice(0, 8);
let ownerId: string;
let schoolId: string;
let courseId: string;

beforeAll(async () => {
  await withSystem(async (tx) => {
    const owner = await tx.user.create({
      data: {
        email: `billing-${unique}@test.local`,
        name: 'Billing Owner',
        passwordHash: await hashPassword('Password123!'),
        globalRole: 'PLATFORM_OWNER',
      },
    });
    ownerId = owner.id;
    const school = await tx.school.create({ data: { name: 'Billing School', code: `BL${unique}` } });
    schoolId = school.id;
    const course = await tx.course.create({ data: { title: 'دورة الفوترة' } });
    courseId = course.id;
  });
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.school.delete({ where: { id: schoolId } });
    await tx.course.delete({ where: { id: courseId } });
    await tx.auditLog.deleteMany({ where: { actorId: ownerId } });
    await tx.user.delete({ where: { id: ownerId } });
  });
  await prisma.$disconnect();
});

describe('manual billing flow', () => {
  it('adds 15% VAT, tracks partial payments and activates licenses only when fully paid', async () => {
    const offer = await createOffer(
      {
        schoolId,
        items: [{ courseId, seats: 10, periodMonths: 3, unitPriceHalalas: 10_000 }],
      },
      ownerId,
    );

    const invoice = await issueInvoice(offer.id, ownerId);
    expect(invoice.subtotalHalalas).toBe(300_000);
    expect(invoice.vatAmountHalalas).toBe(45_000);
    expect(invoice.totalHalalas).toBe(345_000);
    expect(invoice.status).toBe('AWAITING_TRANSFER');

    const pdf = await buildInvoicePdf(invoice.id, {
      userId: ownerId,
      globalRole: 'PLATFORM_OWNER',
    });
    expect(pdf.subarray(0, 4).toString()).toBe('%PDF');

    const partial = await recordInstallment(
      invoice.id,
      { amountHalalas: 100_000, receivedAt: new Date(), bankReference: 'REF-1' },
      ownerId,
    );
    expect(partial?.status).toBe('PARTIAL');
    expect(partial?.paidAmountHalalas).toBe(100_000);

    const activeBefore = await withSystem((tx) =>
      tx.license.findMany({ where: { invoiceId: invoice.id } }),
    );
    expect(activeBefore.every((license) => license.status === LicenseStatus.PENDING)).toBe(true);

    const paid = await recordInstallment(
      invoice.id,
      { amountHalalas: 245_000, receivedAt: new Date(), bankReference: 'REF-2' },
      ownerId,
    );
    expect(paid?.status).toBe('PAID');

    const licenses = await withSystem((tx) =>
      tx.license.findMany({ where: { invoiceId: invoice.id } }),
    );
    expect(licenses).toHaveLength(1);
    expect(licenses[0]?.status).toBe(LicenseStatus.ACTIVE);
    expect(licenses[0]?.activatedAt).toBeInstanceOf(Date);
  });

  it('rejects overpayment', async () => {
    const offer = await createOffer(
      {
        schoolId,
        items: [{ courseId, seats: 1, periodMonths: 1, unitPriceHalalas: 1_000 }],
      },
      ownerId,
    );
    const invoice = await issueInvoice(offer.id, ownerId);
    await expect(
      recordInstallment(
        invoice.id,
        { amountHalalas: 2_000, receivedAt: new Date() },
        ownerId,
      ),
    ).rejects.toThrow();
  });
});
