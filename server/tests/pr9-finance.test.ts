import { randomUUID } from 'node:crypto';
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import {
  GlobalRole,
  InvoiceStatus,
  LicenseStatus,
  NotificationType,
  PaymentApprovalStatus,
} from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
import { mediaDirPath } from '../src/modules/library/video-upload.js';
import { scanNotificationWindows } from '../src/modules/notifications/notification.scheduler.js';
import { hashPassword } from '../src/utils/password.js';
import { primaryGlobalRole } from '../src/utils/roles.js';

const unique = randomUUID().slice(0, 8);
const password = 'Password123!';
const api = createApp();
const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

const createdUserIds: string[] = [];
const schoolIds: string[] = [];
const courseIds: string[] = [];
const documentIds: string[] = [];
const fileKeys: string[] = [];

let ownerEmail: string;
let financeEmail: string;
let operationsEmail: string;
let adminAEmail: string;
let adminBEmail: string;
let ownerToken: string;
let financeToken: string;
let operationsToken: string;
let adminAToken: string;
let schoolAId: string;
let schoolBId: string;
let courseId: string;
let financeId: string;

async function createUser(email: string, name: string, roles: GlobalRole[] = []) {
  const row = await withSystem(async (tx) =>
    tx.user.create({
      data: {
        email,
        name,
        passwordHash: await hashPassword(password),
        globalRole: primaryGlobalRole(roles),
        globalRoles: { create: roles.map((role) => ({ role })) },
      },
      select: { id: true },
    }),
  );
  createdUserIds.push(row.id);
  return row.id;
}

async function login(email: string) {
  const response = await request(api).post('/api/v1/auth/login').send({ email, password });
  expect(response.status).toBe(200);
  return response.body.accessToken as string;
}

async function createDocument(schoolId: string, fileName: string) {
  const document = await withSystem((tx) =>
    tx.schoolDocument.create({
      data: {
        schoolId,
        fileName,
        fileKey: `pr9-evidence-${unique}-${randomUUID()}.pdf`,
        sizeBytes: 8,
      },
      select: { id: true },
    }),
  );
  documentIds.push(document.id);
  return document.id;
}

async function createOffer(schoolId: string, extra: Record<string, unknown> = {}) {
  const response = await request(api)
    .post('/api/v1/billing/offers')
    .set(auth(financeToken))
    .send({
      schoolId,
      items: [{ courseId, seats: 1, periodMonths: 1, unitPriceHalalas: 10_000 }],
      ...extra,
    });
  expect(response.status).toBe(201);
  return response.body as Record<string, any>;
}

async function issueInvoice(offerId: string, status?: InvoiceStatus) {
  const response = await request(api)
    .post('/api/v1/billing/invoices')
    .set(auth(financeToken))
    .send(status ? { offerId, status } : { offerId });
  expect(response.status).toBe(201);
  return response.body as Record<string, any>;
}

async function addInstallment(
  invoiceId: string,
  body: Record<string, unknown>,
  token = financeToken,
) {
  return request(api)
    .post(`/api/v1/billing/invoices/${invoiceId}/installments`)
    .set(auth(token))
    .send(body);
}

beforeAll(async () => {
  ownerEmail = `pr9-owner-${unique}@test.local`;
  financeEmail = `pr9-finance-${unique}@test.local`;
  operationsEmail = `pr9-operations-${unique}@test.local`;
  adminAEmail = `pr9-admin-a-${unique}@test.local`;
  adminBEmail = `pr9-admin-b-${unique}@test.local`;

  await createUser(ownerEmail, 'PR9 Owner', [GlobalRole.PLATFORM_OWNER]);
  financeId = await createUser(financeEmail, 'PR9 Finance', [GlobalRole.PLATFORM_FINANCE]);
  await createUser(operationsEmail, 'PR9 Operations', [GlobalRole.PLATFORM_OPERATIONS]);
  const adminAId = await createUser(adminAEmail, 'PR9 Admin A');
  const adminBId = await createUser(adminBEmail, 'PR9 Admin B');

  [schoolAId, schoolBId] = await withSystem(async (tx) => {
    const [a, b] = await Promise.all([
      tx.school.create({
        data: { name: `PR9 School A ${unique}`, code: `P9A${unique}` },
        select: { id: true },
      }),
      tx.school.create({
        data: { name: `PR9 School B ${unique}`, code: `P9B${unique}` },
        select: { id: true },
      }),
    ]);
    return [a.id, b.id];
  });
  schoolIds.push(schoolAId, schoolBId);

  await withSystem((tx) =>
    tx.schoolMembership.createMany({
      data: [
        { userId: adminAId, schoolId: schoolAId, role: 'SCHOOL_ADMIN' },
        { userId: adminBId, schoolId: schoolBId, role: 'SCHOOL_ADMIN' },
      ],
    }),
  );

  courseId = (
    await withSystem((tx) =>
      tx.course.create({
        data: { title: `PR9 Course ${unique}`, status: 'PUBLISHED' },
        select: { id: true },
      }),
    )
  ).id;
  courseIds.push(courseId);

  [ownerToken, financeToken, operationsToken, adminAToken] = await Promise.all([
    login(ownerEmail),
    login(financeEmail),
    login(operationsEmail),
    login(adminAEmail),
  ]);
});

afterAll(async () => {
  await Promise.all(
    fileKeys.map((key) => unlink(path.join(mediaDirPath, key)).catch(() => undefined)),
  );
  await withSystem(async (tx) => {
    await tx.auditLog.deleteMany({
      where: {
        OR: [{ actorId: { in: createdUserIds } }, { schoolId: { in: schoolIds } }],
      },
    });
    await tx.notificationOutbox.deleteMany({ where: { schoolId: { in: schoolIds } } });
    await tx.notification.deleteMany({ where: { userId: { in: createdUserIds } } });
    await tx.license.deleteMany({ where: { schoolId: { in: schoolIds } } });
    await tx.installment.deleteMany({ where: { schoolId: { in: schoolIds } } });
    await tx.invoice.deleteMany({ where: { schoolId: { in: schoolIds } } });
    await tx.offerItem.deleteMany({ where: { schoolId: { in: schoolIds } } });
    await tx.subscriptionOffer.deleteMany({ where: { schoolId: { in: schoolIds } } });
    await tx.schoolDocument.deleteMany({ where: { schoolId: { in: schoolIds } } });
    await tx.schoolMembership.deleteMany({ where: { userId: { in: createdUserIds } } });
    await tx.school.deleteMany({ where: { id: { in: schoolIds } } });
    await tx.course.deleteMany({ where: { id: { in: courseIds } } });
    await tx.user.deleteMany({ where: { id: { in: createdUserIds } } });
  });
  await prisma.$disconnect();
});

describe('PR-9 finance administration', () => {
  it('recomputes VAT on a discounted amount and audits the discount', async () => {
    const offer = await createOffer(schoolAId, {
      items: [{ courseId, seats: 1, periodMonths: 1, unitPriceHalalas: 10_001 }],
      discountBasisPoints: 1_500,
      discountReason: 'خصم تدريب صيفي',
    });
    expect(offer.discountHalalas).toBe(1_500);
    expect(offer.discountBasisPoints).toBe(1_500);

    const both = await request(api)
      .post('/api/v1/billing/offers')
      .set(auth(financeToken))
      .send({
        schoolId: schoolAId,
        items: [{ courseId, seats: 1, periodMonths: 1, unitPriceHalalas: 10_000 }],
        discountHalalas: 100,
        discountBasisPoints: 100,
      });
    expect(both.status).toBe(400);

    const tooLarge = await request(api)
      .post('/api/v1/billing/offers')
      .set(auth(financeToken))
      .send({
        schoolId: schoolAId,
        items: [{ courseId, seats: 1, periodMonths: 1, unitPriceHalalas: 10_000 }],
        discountHalalas: 10_001,
      });
    expect(tooLarge.status).toBe(400);

    const invoice = await issueInvoice(offer.id);
    expect(invoice).toMatchObject({
      subtotalHalalas: 10_001,
      discountHalalas: 1_500,
      discountReason: 'خصم تدريب صيفي',
      vatAmountHalalas: 1_275,
      totalHalalas: 9_776,
      status: InvoiceStatus.AWAITING_TRANSFER,
    });

    const audits = await withSystem((tx) =>
      tx.auditLog.findMany({
        where: { targetId: { in: [offer.id, invoice.id] } },
        select: { action: true, targetId: true, metadata: true },
      }),
    );
    const offerAudit = audits.find((audit) => audit.targetId === offer.id);
    const invoiceAudit = audits.find((audit) => audit.targetId === invoice.id);
    expect(offerAudit?.action).toBe('OFFER_CREATED');
    expect(JSON.stringify(offerAudit?.metadata)).toContain('خصم تدريب صيفي');
    expect(JSON.stringify(invoiceAudit?.metadata)).toContain('"discountHalalas":1500');
  });

  it('keeps drafts unpublished and records audited publish and void transitions', async () => {
    const offer = await createOffer(schoolAId);
    const draft = await issueInvoice(offer.id, InvoiceStatus.DRAFT);
    expect(draft.status).toBe(InvoiceStatus.DRAFT);
    expect(draft.issuedAt).toBeNull();

    const blocked = await addInstallment(draft.id, { amountHalalas: 10_000 });
    expect(blocked.status).toBe(409);

    const published = await request(api)
      .post(`/api/v1/billing/invoices/${draft.id}/publish`)
      .set(auth(financeToken));
    expect(published.status).toBe(200);
    expect(published.body.status).toBe(InvoiceStatus.AWAITING_TRANSFER);
    expect(published.body.issuedAt).toBeTruthy();
    expect(Array.isArray(published.body.installments)).toBe(true);
    expect(published.body.school).toMatchObject({ id: schoolAId });

    const voided = await request(api)
      .post(`/api/v1/billing/invoices/${draft.id}/void`)
      .set(auth(financeToken))
      .send({ reason: 'طلب إدارة المدرسة' });
    expect(voided.status).toBe(200);
    expect(voided.body).toMatchObject({
      status: InvoiceStatus.VOID,
      voidReason: 'طلب إدارة المدرسة',
    });
    expect((await request(api)
      .post(`/api/v1/billing/invoices/${draft.id}/void`)
      .set(auth(financeToken))
      .send({ reason: 'مرة أخرى' })).status).toBe(409);

    const pdf = await request(api)
      .get(`/api/v1/billing/invoices/${draft.id}/pdf`)
      .query({ schoolId: schoolAId })
      .set(auth(financeToken));
    expect(pdf.status).toBe(200);
    expect(pdf.headers['content-type']).toContain('application/pdf');

    const actions = await withSystem((tx) =>
      tx.auditLog
        .findMany({ where: { targetId: draft.id }, select: { action: true, metadata: true } })
        .then((rows) => rows.map((row) => row.action)),
    );
    expect(actions).toContain('INVOICE_DRAFT_CREATED');
    expect(actions).toContain('INVOICE_PUBLISHED');
    expect(actions).toContain('INVOICE_VOIDED');
  });

  it('does not count evidence-backed payments until finance approves them', async () => {
    const offer = await createOffer(schoolAId);
    const invoice = await issueInvoice(offer.id);
    const uploaded = await request(api)
      .post(`/api/v1/billing/invoices/${invoice.id}/evidence`)
      .set(auth(financeToken))
      .attach('file', Buffer.from('financial evidence'), {
        filename: 'حوالة-بنكية.pdf',
        contentType: 'application/pdf',
      });
    expect(uploaded.status).toBe(201);
    const documentId = uploaded.body.id as string;
    documentIds.push(documentId);
    const stored = await withSystem((tx) =>
      tx.schoolDocument.findUniqueOrThrow({
        where: { id: documentId },
        select: { fileKey: true },
      }),
    );
    fileKeys.push(stored.fileKey);
    const dueAt = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();

    const recorded = await addInstallment(invoice.id, {
      amountHalalas: invoice.totalHalalas,
      bankReference: `PR9-EVIDENCE-${unique}`,
      evidenceDocumentId: documentId,
      dueAt,
    });
    expect(recorded.status).toBe(200);
    expect(recorded.body.status).toBe(InvoiceStatus.AWAITING_TRANSFER);
    expect(recorded.body.paidAmountHalalas).toBe(0);

    const pending = recorded.body.installments.find(
      (row: Record<string, unknown>) => row.bankReference === `PR9-EVIDENCE-${unique}`,
    ) as Record<string, any>;
    expect(pending).toMatchObject({
      approvalStatus: PaymentApprovalStatus.PENDING,
      evidenceDocumentId: documentId,
      dueAt,
    });
    const license = await withSystem((tx) =>
      tx.license.findFirstOrThrow({ where: { invoiceId: invoice.id }, select: { status: true } }),
    );
    expect(license.status).toBe(LicenseStatus.PENDING);

    const approved = await request(api)
      .post(`/api/v1/billing/installments/${pending.id}/approve`)
      .set(auth(financeToken));
    expect(approved.status).toBe(200);
    expect(approved.body.status).toBe(InvoiceStatus.PAID);
    expect(approved.body.paidAmountHalalas).toBe(invoice.totalHalalas);

    const decided = await withSystem((tx) =>
      tx.installment.findUniqueOrThrow({
        where: { id: pending.id },
        select: { approvalStatus: true, approvedById: true },
      }),
    );
    expect(decided).toMatchObject({
      approvalStatus: PaymentApprovalStatus.APPROVED,
      approvedById: financeId,
    });
    const activated = await withSystem((tx) =>
      tx.license.findFirstOrThrow({ where: { invoiceId: invoice.id }, select: { status: true } }),
    );
    expect(activated.status).toBe(LicenseStatus.ACTIVE);

    const approvalAudit = await withSystem((tx) =>
      tx.auditLog.findFirst({
        where: { action: 'PAYMENT_APPROVED', targetId: pending.id },
        select: { id: true },
      }),
    );
    expect(approvalAudit).not.toBeNull();
  });

  it('rejects an evidence payment without changing the balance', async () => {
    const offer = await createOffer(schoolAId);
    const invoice = await issueInvoice(offer.id);
    const documentId = await createDocument(schoolAId, 'إيصال-مرفوض.pdf');

    const recorded = await addInstallment(invoice.id, {
      amountHalalas: invoice.totalHalalas,
      bankReference: `PR9-REJECT-${unique}`,
      evidenceDocumentId: documentId,
    });
    expect(recorded.status).toBe(200);
    const pending = recorded.body.installments.find(
      (row: Record<string, unknown>) => row.bankReference === `PR9-REJECT-${unique}`,
    ) as Record<string, any>;

    const rejected = await request(api)
      .post(`/api/v1/billing/installments/${pending.id}/reject`)
      .set(auth(financeToken))
      .send({ reason: 'المرفق غير واضح' });
    expect(rejected.status).toBe(200);
    expect(rejected.body.status).toBe(InvoiceStatus.AWAITING_TRANSFER);
    expect(rejected.body.paidAmountHalalas).toBe(0);

    const row = await withSystem((tx) =>
      tx.installment.findUniqueOrThrow({
        where: { id: pending.id },
        select: { approvalStatus: true, rejectionReason: true },
      }),
    );
    expect(row).toMatchObject({
      approvalStatus: PaymentApprovalStatus.REJECTED,
      rejectionReason: 'المرفق غير واضح',
    });
    expect((await request(api)
      .post(`/api/v1/billing/installments/${pending.id}/approve`)
      .set(auth(financeToken))).status).toBe(409);

    const paid = await addInstallment(invoice.id, {
      amountHalalas: invoice.totalHalalas,
      bankReference: `PR9-DIRECT-${unique}`,
    });
    expect(paid.status).toBe(200);
    expect(paid.body.status).toBe(InvoiceStatus.PAID);
    expect(paid.body.paidAmountHalalas).toBe(invoice.totalHalalas);
  });

  it('rejects cross-school evidence and non-finance write attempts', async () => {
    const offer = await createOffer(schoolAId);
    const invoice = await issueInvoice(offer.id);
    const foreignDocumentId = await createDocument(schoolBId, 'مرفق-مدرسة-ب.pdf');

    const crossSchool = await addInstallment(invoice.id, {
      amountHalalas: invoice.totalHalalas,
      evidenceDocumentId: foreignDocumentId,
    });
    expect(crossSchool.status).toBe(400);
    expect((await withSystem((tx) => tx.installment.count({ where: { invoiceId: invoice.id } })))).toBe(0);

    const deniedUpload = await request(api)
      .post(`/api/v1/billing/invoices/${invoice.id}/evidence`)
      .set(auth(operationsToken))
      .attach('file', Buffer.from('forbidden evidence'), {
        filename: 'مرفق.pdf',
        contentType: 'application/pdf',
      });
    expect(deniedUpload.status).toBe(403);

    const operationsWrite = await request(api)
      .post('/api/v1/billing/offers')
      .set(auth(operationsToken))
      .send({
        schoolId: schoolAId,
        items: [{ courseId, seats: 1, periodMonths: 1, unitPriceHalalas: 10_000 }],
      });
    expect(operationsWrite.status).toBe(403);
    const adminWrite = await request(api)
      .post('/api/v1/billing/offers')
      .set(auth(adminAToken))
      .send({
        schoolId: schoolAId,
        items: [{ courseId, seats: 1, periodMonths: 1, unitPriceHalalas: 10_000 }],
      });
    expect(adminWrite.status).toBe(403);
    const anonymousWrite = await request(api)
      .post('/api/v1/billing/offers')
      .send({
        schoolId: schoolAId,
        items: [{ courseId, seats: 1, periodMonths: 1, unitPriceHalalas: 10_000 }],
      });
    expect(anonymousWrite.status).toBe(401);
  });

  it('requires an explicit school filter for finance reads and keeps rows tenant-scoped', async () => {
    const offerA = await createOffer(schoolAId);
    const invoiceA = await issueInvoice(offerA.id);
    const offerB = await createOffer(schoolBId);
    const invoiceB = await issueInvoice(offerB.id);

    expect((await request(api).get('/api/v1/billing/invoices').set(auth(financeToken))).status).toBe(400);
    expect((await request(api).get('/api/v1/billing/statements').set(auth(financeToken))).status).toBe(400);
    expect((await request(api).get('/api/v1/billing/contracts').set(auth(financeToken))).status).toBe(400);

    const options = await request(api).get('/api/v1/billing/school-options').set(auth(financeToken));
    expect(options.status).toBe(200);
    expect(options.body.some((row: Record<string, unknown>) => row.id === schoolAId)).toBe(true);
    expect(options.body.every((row: Record<string, unknown>) => 'name' in row)).toBe(true);
    expect((await request(api).get('/api/v1/billing/school-options').set(auth(operationsToken))).status).toBe(403);

    const scoped = await request(api)
      .get('/api/v1/billing/invoices')
      .query({ schoolId: schoolAId })
      .set(auth(financeToken));
    expect(scoped.status).toBe(200);
    expect(scoped.body.items.some((row: Record<string, any>) => row.id === invoiceA.id)).toBe(true);
    expect(scoped.body.items.every((row: Record<string, any>) => row.school.id === schoolAId)).toBe(true);

    const detail = await request(api)
      .get(`/api/v1/billing/invoices/${invoiceA.id}`)
      .query({ schoolId: schoolAId })
      .set(auth(financeToken));
    expect(detail.status).toBe(200);
    const wrongSchool = await request(api)
      .get(`/api/v1/billing/invoices/${invoiceA.id}`)
      .query({ schoolId: schoolBId })
      .set(auth(financeToken));
    expect(wrongSchool.status).toBe(404);

    const ownerRead = await request(api).get('/api/v1/billing/invoices').set(auth(ownerToken));
    expect(ownerRead.status).toBe(200);

    const statementA = await request(api)
      .get('/api/v1/billing/statements')
      .query({ schoolId: schoolAId })
      .set(auth(financeToken));
    expect(statementA.status).toBe(200);
    expect(statementA.body.schoolId).toBe(schoolAId);
    expect(statementA.body.entries.some((entry: Record<string, any>) => entry.reference === invoiceA.number)).toBe(true);

    const adminCrossSchool = await request(api)
      .get('/api/v1/billing/statements')
      .query({ schoolId: schoolBId })
      .set(auth(adminAToken));
    expect(adminCrossSchool.status).toBe(404);
    expect(invoiceB.number).not.toBe(invoiceA.number);
  });

  it('exports a statement CSV for only the requested tenant', async () => {
    const offerA = await createOffer(schoolAId);
    const invoiceA = await issueInvoice(offerA.id);
    const offerB = await createOffer(schoolBId);
    const invoiceB = await issueInvoice(offerB.id);

    const csv = await request(api)
      .get('/api/v1/billing/statements/export.csv')
      .query({ schoolId: schoolBId })
      .set(auth(financeToken));
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.text.charCodeAt(0)).toBe(0xfeff);
    expect(csv.text).toContain(invoiceB.number);
    expect(csv.text).not.toContain(invoiceA.number);
  });

  it('serializes concurrent approvals on the same invoice', async () => {
    const offer = await createOffer(schoolAId);
    const invoice = await issueInvoice(offer.id);
    const firstDocument = await createDocument(schoolAId, `مرفق-تزامن-1-${unique}.pdf`);
    const secondDocument = await createDocument(schoolAId, `مرفق-تزامن-2-${unique}.pdf`);
    const firstRecorded = await addInstallment(invoice.id, {
      amountHalalas: 7500,
      bankReference: `PR9-RACE-A-${unique}`,
      evidenceDocumentId: firstDocument,
    });
    const secondRecorded = await addInstallment(invoice.id, {
      amountHalalas: 7500,
      bankReference: `PR9-RACE-B-${unique}`,
      evidenceDocumentId: secondDocument,
    });
    expect(firstRecorded.status).toBe(200);
    expect(secondRecorded.status).toBe(200);
    const first = firstRecorded.body.installments.find(
      (row: Record<string, unknown>) => row.bankReference === `PR9-RACE-A-${unique}`,
    ) as Record<string, unknown>;
    const second = secondRecorded.body.installments.find(
      (row: Record<string, unknown>) => row.bankReference === `PR9-RACE-B-${unique}`,
    ) as Record<string, unknown>;

    const [firstDecision, secondDecision] = await Promise.all([
      request(api).post(`/api/v1/billing/installments/${first.id}/approve`).set(auth(financeToken)),
      request(api).post(`/api/v1/billing/installments/${second.id}/approve`).set(auth(financeToken)),
    ]);
    expect([firstDecision.status, secondDecision.status].sort()).toEqual([200, 400]);

    const detail = await request(api)
      .get(`/api/v1/billing/invoices/${invoice.id}`)
      .query({ schoolId: schoolAId })
      .set(auth(financeToken));
    expect(detail.status).toBe(200);
    expect(detail.body.paidAmountHalalas).toBe(7500);
    expect(detail.body.status).toBe(InvoiceStatus.PARTIAL);
    const statuses = detail.body.installments
      .filter((row: Record<string, unknown>) =>
        [first.id, second.id].includes(row.id as string),
      )
      .map((row: Record<string, unknown>) => row.approvalStatus)
      .sort();
    expect(statuses).toEqual([PaymentApprovalStatus.APPROVED, PaymentApprovalStatus.PENDING]);
  });

  it('serializes concurrent payment recording on the same invoice', async () => {
    const offer = await createOffer(schoolAId);
    const invoice = await issueInvoice(offer.id);
    const [first, second] = await Promise.all([
      addInstallment(invoice.id, {
        amountHalalas: 7500,
        bankReference: `PR9-REC-A-${unique}`,
      }),
      addInstallment(invoice.id, {
        amountHalalas: 7500,
        bankReference: `PR9-REC-B-${unique}`,
      }),
    ]);
    expect([first.status, second.status].sort()).toEqual([200, 400]);

    const detail = await request(api)
      .get(`/api/v1/billing/invoices/${invoice.id}`)
      .query({ schoolId: schoolAId })
      .set(auth(financeToken));
    expect(detail.body.paidAmountHalalas).toBe(7500);
    expect(
      await withSystem((tx) => tx.installment.count({ where: { invoiceId: invoice.id } })),
    ).toBe(1);
  });

  it('carries older effective entries into a date-filtered statement', async () => {
    const offer = await createOffer(schoolAId);
    const invoice = await issueInvoice(offer.id);
    await withSystem((tx) =>
      tx.invoice.update({
        where: { id: invoice.id },
        data: { issuedAt: new Date('2026-01-10T00:00:00.000Z') },
      }),
    );
    const paid = await addInstallment(invoice.id, {
      amountHalalas: 2000,
      bankReference: `PR9-OPENING-${unique}`,
      receivedAt: '2026-02-10T00:00:00.000Z',
    });
    expect(paid.status).toBe(200);

    const statement = await request(api)
      .get('/api/v1/billing/statements')
      .query({
        schoolId: schoolAId,
        from: '2026-02-01T00:00:00.000Z',
        to: '2026-03-01T00:00:00.000Z',
      })
      .set(auth(financeToken));
    expect(statement.status).toBe(200);
    expect(statement.body.openingBalanceHalalas).toBe(invoice.totalHalalas);
    expect(statement.body.entries).toHaveLength(1);
    expect(statement.body.entries[0]).toMatchObject({
      type: 'PAYMENT',
      balanceHalalas: invoice.totalHalalas - 2000,
    });
    expect(statement.body.entries.some((entry: Record<string, unknown>) => entry.type === 'INVOICE')).toBe(false);
    expect(statement.body.outstandingHalalas).toBe(invoice.totalHalalas - 2000);
  });

  it('lets finance download tenant-scoped payment evidence', async () => {
    const offer = await createOffer(schoolAId);
    const invoice = await issueInvoice(offer.id);
    const uploaded = await request(api)
      .post(`/api/v1/billing/invoices/${invoice.id}/evidence`)
      .set(auth(financeToken))
      .attach('file', Buffer.from('financial evidence review'), {
        filename: 'مرفق-مراجعة.pdf',
        contentType: 'application/pdf',
      });
    expect(uploaded.status).toBe(201);
    const documentId = uploaded.body.id as string;
    documentIds.push(documentId);
    const stored = await withSystem((tx) =>
      tx.schoolDocument.findUniqueOrThrow({
        where: { id: documentId },
        select: { fileKey: true },
      }),
    );
    fileKeys.push(stored.fileKey);

    const recorded = await addInstallment(invoice.id, {
      amountHalalas: 2000,
      bankReference: `PR9-DOWNLOAD-${unique}`,
      evidenceDocumentId: documentId,
    });
    expect(recorded.status).toBe(200);

    const download = await request(api)
      .get(`/api/v1/billing/invoices/${invoice.id}/evidence/${documentId}/file`)
      .set(auth(financeToken));
    expect(download.status).toBe(200);
    expect(download.headers['content-type']).toContain('application/pdf');
    expect(Buffer.isBuffer(download.body)).toBe(true);
    expect((download.body as Buffer).length).toBeGreaterThan(0);

    const foreignDocumentId = await createDocument(schoolBId, `مرفق-أجنبي-${unique}.pdf`);
    expect((await request(api)
      .get(`/api/v1/billing/invoices/${invoice.id}/evidence/${foreignDocumentId}/file`)
      .set(auth(financeToken))).status).toBe(404);
    expect((await request(api)
      .get(`/api/v1/billing/invoices/${invoice.id}/evidence/${documentId}/file`)
      .set(auth(operationsToken))).status).toBe(403);
  });

  it('emits stable due and overdue notices for pending installments', async () => {
    const offer = await createOffer(schoolAId);
    const invoice = await issueInvoice(offer.id);
    const documentId = await createDocument(schoolAId, 'دفعة-مستحقة.pdf');
    const dueSoon = new Date(Date.now() + 12 * 60 * 60 * 1000).toISOString();
    const overdue = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString();

    for (const [reference, dueAt] of [
      [`PR9-DUE-${unique}`, dueSoon],
      [`PR9-OVERDUE-${unique}`, overdue],
    ] as const) {
      const response = await addInstallment(invoice.id, {
        amountHalalas: 1_000,
        bankReference: reference,
        evidenceDocumentId: documentId,
        dueAt,
      });
      expect(response.status).toBe(200);
    }

    const installments = await withSystem((tx) =>
      tx.installment.findMany({
        where: { invoiceId: invoice.id },
        select: { id: true, bankReference: true },
      }),
    );
    const dueId = installments.find((row) => row.bankReference === `PR9-DUE-${unique}`)?.id;
    const overdueId = installments.find((row) => row.bankReference === `PR9-OVERDUE-${unique}`)?.id;
    expect(dueId).toBeTruthy();
    expect(overdueId).toBeTruthy();

    await scanNotificationWindows();
    const keys = [
      `installment:${dueId}:due:${dueSoon}`,
      `installment:${overdueId}:overdue:${overdue}`,
    ];
    const notices = await withSystem((tx) =>
      tx.notification.findMany({
        where: { dedupeKey: { in: keys } },
        select: { dedupeKey: true, title: true, type: true },
      }),
    );
    expect(notices).toHaveLength(2);
    expect(notices.every((row) => row.type === NotificationType.INSTALLMENT_DUE)).toBe(true);
    expect(notices.find((row) => row.dedupeKey === keys[0])?.title).toBe('دفعة مستحقة قريباً');
    expect(notices.find((row) => row.dedupeKey === keys[1])?.title).toBe('دفعة متأخرة بانتظار الاعتماد');

    await scanNotificationWindows();
    const repeated = await withSystem((tx) =>
      tx.notification.count({ where: { dedupeKey: { in: keys } } }),
    );
    expect(repeated).toBe(2);
  });
});
