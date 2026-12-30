import { randomUUID } from 'node:crypto';
import { LicenseStatus } from '@prisma/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma, withSystem } from '../src/db.js';
import { createOffer, grantComplimentaryLicense, issueInvoice, recordInstallment, updateComplimentaryLicense } from '../src/modules/billing/billing.service.js';
import { findActiveLicense } from '../src/modules/billing/license-access.service.js';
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
  it('grants, extends and revokes free access without creating an invoice', async () => {
    const course = await withSystem((tx) => tx.course.create({
      data: { title: 'دورة مجانية', status: 'PUBLISHED' },
    }));
    try {
      const input = {
        schoolId, courseId: course.id, seats: 10,
        expiresAt: new Date(Date.now() + 86_400_000), reason: 'School trial',
      };
      const invoicesBefore = await withSystem((tx) => tx.invoice.count({ where: { schoolId } }));
      const results = await Promise.allSettled([
        grantComplimentaryLicense(input, ownerId),
        grantComplimentaryLicense(input, ownerId),
      ]);
      const granted = results.filter((result) => result.status === 'fulfilled');
      expect(granted).toHaveLength(1);
      const license = granted[0]!.value;
      expect(license).toMatchObject({ invoiceId: null, complimentary: true, status: 'ACTIVE' });
      const active = () => withSystem((tx) => findActiveLicense(tx, schoolId, course.id));
      expect((await active())?.id).toBe(license.id);
      const expiresAt = new Date(input.expiresAt.getTime() + 86_400_000);
      await updateComplimentaryLicense(license.id, { action: 'extend', expiresAt }, ownerId);
      expect((await active())?.expiresAt).toEqual(expiresAt);
      await updateComplimentaryLicense(license.id, { action: 'revoke' }, ownerId);
      expect(await active()).toBeNull();
      expect(await withSystem((tx) => tx.invoice.count({ where: { schoolId } }))).toBe(invoicesBefore);
    } finally {
      await withSystem(async (tx) => {
        await tx.license.deleteMany({ where: { schoolId, courseId: course.id } });
        await tx.course.delete({ where: { id: course.id } });
      });
    }
  });

  it('adds 15% VAT, tracks partial payments and activates licenses only when fully paid', async () => {
    const offer = await createOffer(
      {
        schoolId,
        items: [{ courseId, seats: 10, periodMonths: 3, unitPriceHalalas: 10_000 }],
      },
      ownerId,
    );

    const invoice = await issueInvoice(offer.id, ownerId);
    expect(invoice.subtotalHalalas).toBe(260_870);
    expect(invoice.vatAmountHalalas).toBe(39_130);
    expect(invoice.totalHalalas).toBe(300_000);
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
      { amountHalalas: 200_000, receivedAt: new Date(), bankReference: 'REF-2' },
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
