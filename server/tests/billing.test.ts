import { randomUUID } from 'node:crypto';
import { LicenseStatus } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma, withSystem } from '../src/db.js';
import { createOffer, issueInvoice, recordInstallment } from '../src/modules/billing/billing.service.js';
import {
  buildInvoicePdf,
  formatInvoiceAmount,
  tokenizeLogical,
} from '../src/modules/billing/invoice-pdf.service.js';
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
    // The platform brand font must be embedded so Arabic and Latin render in
    // the admin identity, and ToUnicode keeps the text extractable.
    expect(pdf.includes('Tajarib')).toBe(true);
    expect(pdf.includes('ToUnicode')).toBe(true);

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

describe('invoice pdf arabic/latin rendering', () => {
  it('arranges logical words in visual RTL order and keeps latin runs ltr', () => {
    // Arabic words reverse as whole tokens; the latin reference stays ltr and
    // ends up at the visual left of the line.
    const tokens = tokenizeLogical('الدفعات المسجلة INV-2026').map((token) => token.text);
    expect(tokens).toEqual(['INV-2026', ' ', 'المسجلة', ' ', 'الدفعات']);
  });

  it('keeps a numeric token in order under the arabic currency word', () => {
    expect(tokenizeLogical('162,092.50 ر.س').map((token) => token.text)).toEqual([
      'ر.س',
      ' ',
      '162,092.50',
    ]);
  });

  it('mirrors parens inside arabic tokens so fontkit lands them correctly', () => {
    // The mirrored pair is reversed by fontkit, so the reader meets a
    // right-facing opening paren on the right side of the group.
    const tokens = tokenizeLogical('خصم (سنوي)').map((token) => token.text);
    expect(tokens[0]).toBe(')سنوي(');
    expect(tokens).toEqual([')سنوي(', ' ', 'خصم']);
  });

  it('groups amount digits with two decimals', () => {
    expect(formatInvoiceAmount(16_209_250)).toBe('162,092.50 ر.س');
    expect(formatInvoiceAmount(50)).toBe('0.50 ر.س');
  });
});
