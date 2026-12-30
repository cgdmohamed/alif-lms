import { randomUUID } from 'node:crypto';
import { AssignmentTarget, ContractStatus, GlobalRole, InvoiceStatus, LicenseStatus, MembershipRole, NotificationType } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { prisma, withSystem } from '../src/db.js';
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
const classIds: string[] = [];
const offerIds: string[] = [];
const invoiceIds: string[] = [];
const contractIds: string[] = [];
const documentIds: string[] = [];

let ownerId: string;
let adminAId: string;
let adminBId: string;
let teacherId: string;
let studentAId: string;
let studentBId: string;
let extraAId: string;
let extraBId: string;
let schoolAId: string;
let schoolBId: string;
let courseId: string;
let classId: string;
let offerId: string;
let draftOfferId: string;
let invoiceId: string;
let contractId: string;
let contractNumber: string;
let attachmentFileKey: string;
let originalLicenseId: string;
let originalLicenseExpiresAt: string;
let renewedContractId: string;
let renewalInvoiceId: string;
let prepaidOfferId: string;
let prepaidInvoiceId: string;
let prepaidContractId: string;

const day = 86_400_000;
const fromNow = (days: number) => new Date(Date.now() + days * day).toISOString();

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

async function patchStatus(id: string, token: string, body: Record<string, unknown>) {
  return request(api)
    .patch(`/api/v1/billing/contracts/${id}/status`)
    .set(auth(token))
    .send(body);
}

beforeAll(async () => {
  ownerId = await createUser(`pr8-owner-${unique}@test.local`, 'PR8 Owner', [GlobalRole.PLATFORM_OWNER]);
  adminAId = await createUser(`pr8-admin-a-${unique}@test.local`, 'PR8 Admin A');
  adminBId = await createUser(`pr8-admin-b-${unique}@test.local`, 'PR8 Admin B');
  teacherId = await createUser(`pr8-teacher-${unique}@test.local`, 'PR8 Teacher');
  studentAId = await createUser(`pr8-student-a-${unique}@test.local`, 'PR8 Student A');
  studentBId = await createUser(`pr8-student-b-${unique}@test.local`, 'PR8 Student B');
  extraAId = await createUser(`pr8-extra-a-${unique}@test.local`, 'PR8 Extra A');
  extraBId = await createUser(`pr8-extra-b-${unique}@test.local`, 'PR8 Extra B');

  [schoolAId, schoolBId] = await withSystem(async (tx) => {
    const [a, b] = await Promise.all([
      tx.school.create({ data: { name: `PR8 School A ${unique}`, code: `P8A${unique}` }, select: { id: true } }),
      tx.school.create({ data: { name: `PR8 School B ${unique}`, code: `P8B${unique}` }, select: { id: true } }),
    ]);
    return [a.id, b.id];
  });
  schoolIds.push(schoolAId, schoolBId);

  classId = (
    await withSystem((tx) =>
      tx.classGroup.create({ data: { schoolId: schoolAId, name: `PR8 Class ${unique}` }, select: { id: true } }),
    )
  ).id;
  classIds.push(classId);

  await withSystem((tx) =>
    tx.schoolMembership.createMany({
      data: [
        { userId: adminAId, schoolId: schoolAId, role: MembershipRole.SCHOOL_ADMIN },
        { userId: adminBId, schoolId: schoolBId, role: MembershipRole.SCHOOL_ADMIN },
        { userId: teacherId, schoolId: schoolAId, role: MembershipRole.SCHOOL_TEACHER },
        { userId: studentAId, schoolId: schoolAId, role: MembershipRole.STUDENT, classGroupId: classId },
        { userId: studentBId, schoolId: schoolAId, role: MembershipRole.STUDENT, classGroupId: classId },
        { userId: extraAId, schoolId: schoolAId, role: MembershipRole.STUDENT },
        { userId: extraBId, schoolId: schoolAId, role: MembershipRole.STUDENT },
      ],
    }),
  );

  courseId = (
    await withSystem((tx) =>
      tx.course.create({ data: { title: `PR8 Course ${unique}`, status: 'PUBLISHED' }, select: { id: true } }),
    )
  ).id;
  courseIds.push(courseId);

  // Two class members already occupy seats before any contract is created.
  await withSystem((tx) =>
    tx.assignment.create({
      data: {
        schoolId: schoolAId,
        courseId,
        target: AssignmentTarget.CLASS,
        classGroupId: classId,
      },
    }),
  );

  const ownerToken = await login(`pr8-owner-${unique}@test.local`);
  const createdOffer = await request(api)
    .post('/api/v1/billing/offers')
    .set(auth(ownerToken))
    .send({
      schoolId: schoolAId,
      items: [{ courseId, seats: 3, periodMonths: 1, unitPriceHalalas: 10_000 }],
    });
  expect(createdOffer.status).toBe(201);
  offerId = createdOffer.body.id as string;
  offerIds.push(offerId);

  const draftOffer = await request(api)
    .post('/api/v1/billing/offers')
    .set(auth(ownerToken))
    .send({
      schoolId: schoolAId,
      items: [{ courseId, seats: 1, periodMonths: 1, unitPriceHalalas: 10_000 }],
    });
  expect(draftOffer.status).toBe(201);
  draftOfferId = draftOffer.body.id as string;
  offerIds.push(draftOfferId);

  const issued = await request(api)
    .post('/api/v1/billing/invoices')
    .set(auth(ownerToken))
    .send({ offerId });
  expect(issued.status).toBe(201);
  invoiceId = issued.body.id as string;
  invoiceIds.push(invoiceId);

  attachmentFileKey = `pr8-attachment-${unique}.pdf`;
  const documentId = (
    await withSystem((tx) =>
      tx.schoolDocument.create({
        data: {
          schoolId: schoolAId,
          fileName: 'عقد-التوقيع.pdf',
          fileKey: attachmentFileKey,
          sizeBytes: 12,
        },
        select: { id: true },
      }),
    )
  ).id;
  documentIds.push(documentId);

  const created = await request(api)
    .post('/api/v1/billing/contracts')
    .set(auth(ownerToken))
    .send({
      schoolId: schoolAId,
      offerId,
      serviceScope: 'تراخيص الدورة كاملة',
      deliveryMode: 'ONLINE',
      startDate: fromNow(1),
      endDate: fromNow(31),
      signedAt: fromNow(0),
      attachmentDocumentId: documentId,
    });
  expect(created.status).toBe(201);
  contractId = created.body.id as string;
  contractNumber = created.body.number as string;
  contractIds.push(contractId);

  const paid = await request(api)
    .post(`/api/v1/billing/invoices/${invoiceId}/installments`)
    .set(auth(ownerToken))
    .send({ amountHalalas: issued.body.totalHalalas as number });
  expect(paid.status).toBe(200);
  expect(paid.body.status).toBe(InvoiceStatus.PAID);

  // Snapshot after activation: contract-linked licences follow the contract end date.
  const license = await withSystem((tx) =>
    tx.license.findFirstOrThrow({ where: { invoiceId }, select: { id: true, expiresAt: true } }),
  );
  originalLicenseId = license.id;
  originalLicenseExpiresAt = license.expiresAt.toISOString();
});

afterAll(async () => {
  await withSystem(async (tx) => {
    await tx.auditLog.deleteMany({
      where: {
        OR: [
          { actorId: { in: createdUserIds } },
          { targetId: { in: [...createdUserIds, ...contractIds, ...invoiceIds, ...documentIds] } },
        ],
      },
    });
    await tx.notificationOutbox.deleteMany({ where: { schoolId: { in: schoolIds } } });
    await tx.notification.deleteMany({ where: { userId: { in: createdUserIds } } });
    await tx.license.deleteMany({ where: { courseId: { in: courseIds } } });
    await tx.installment.deleteMany({ where: { schoolId: { in: schoolIds } } });
    await tx.invoice.deleteMany({ where: { id: { in: invoiceIds } } });
    await tx.contract.deleteMany({ where: { id: { in: contractIds } } });
    await tx.offerItem.deleteMany({ where: { offerId: { in: offerIds } } });
    await tx.subscriptionOffer.deleteMany({ where: { id: { in: offerIds } } });
    await tx.assignment.deleteMany({ where: { courseId: { in: courseIds } } });
    await tx.schoolDocument.deleteMany({ where: { id: { in: documentIds } } });
    await tx.schoolMembership.deleteMany({ where: { userId: { in: createdUserIds } } });
    await tx.classGroup.deleteMany({ where: { id: { in: classIds } } });
    await tx.school.deleteMany({ where: { id: { in: schoolIds } } });
    await tx.course.deleteMany({ where: { id: { in: courseIds } } });
    await tx.user.deleteMany({ where: { id: { in: createdUserIds } } });
  });
  await prisma.$disconnect();
});

describe('PR-8 contracts, renewals and seats', () => {
  it('creates a contract from an issued offer without exposing attachment keys', async () => {
    const ownerToken = await login(`pr8-owner-${unique}@test.local`);
    const response = await request(api)
      .get(`/api/v1/billing/contracts/${contractId}`)
      .set(auth(ownerToken));
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      id: contractId,
      number: contractNumber,
      status: ContractStatus.DRAFT,
      schoolId: schoolAId,
      offerId,
      deliveryMode: 'ONLINE',
      serviceScope: 'تراخيص الدورة كاملة',
      attachmentDocumentId: expect.any(String),
      attachmentName: 'عقد-التوقيع.pdf',
    });
    expect(response.body.number).toMatch(/^CNT-\d{4}-\d{6}$/);
    expect(JSON.stringify(response.body)).not.toContain(attachmentFileKey);

    const draft = await request(api)
      .post('/api/v1/billing/contracts')
      .set(auth(ownerToken))
      .send({
        schoolId: schoolAId,
        offerId: draftOfferId,
        deliveryMode: 'ONSITE',
        startDate: fromNow(1),
        endDate: fromNow(10),
      });
    expect(draft.status).toBe(400);

    const adminToken = await login(`pr8-admin-a-${unique}@test.local`);
    const own = await request(api).get('/api/v1/billing/contracts').set(auth(adminToken));
    expect(own.status).toBe(200);
    expect(own.body.items.some((row: { id: string }) => row.id === contractId)).toBe(true);

    const otherAdmin = await login(`pr8-admin-b-${unique}@test.local`);
    const crossTenant = await request(api)
      .get(`/api/v1/billing/contracts/${contractId}`)
      .set(auth(otherAdmin));
    expect(crossTenant.status).toBe(404);

    const teacherToken = await login(`pr8-teacher-${unique}@test.local`);
    const denied = await patchStatus(contractId, teacherToken, { status: 'APPROVED' });
    expect(denied.status).toBe(403);
  });

  it('walks the audited lifecycle and refuses invalid transitions', async () => {
    const ownerToken = await login(`pr8-owner-${unique}@test.local`);
    const premature = await patchStatus(contractId, ownerToken, { status: 'ACTIVE' });
    expect(premature.status).toBe(409);

    const approved = await patchStatus(contractId, ownerToken, { status: 'APPROVED' });
    expect(approved.status).toBe(200);
    expect(approved.body.status).toBe(ContractStatus.APPROVED);

    const activated = await patchStatus(contractId, ownerToken, { status: 'ACTIVE' });
    expect(activated.status).toBe(200);
    expect(activated.body.status).toBe(ContractStatus.ACTIVE);
    expect(activated.body.activatedAt).toBeTruthy();

    const audits = await withSystem((tx) =>
      tx.auditLog.findMany({
        where: { targetId: contractId },
        orderBy: { createdAt: 'asc' },
        select: { action: true, metadata: true },
      }),
    );
    const actions = audits.map((audit) => audit.action);
    expect(actions).toContain('CONTRACT_CREATED');
    expect(actions.filter((action) => action === 'CONTRACT_STATUS_CHANGED').length).toBe(2);
    expect(JSON.stringify(audits)).toContain('"from":"DRAFT"');
    expect(JSON.stringify(audits)).toContain('"to":"ACTIVE"');
  });

  it('renews into a new contract and new licences without rewriting the predecessor', async () => {
    const ownerToken = await login(`pr8-owner-${unique}@test.local`);
    const renewalStart = fromNow(31);
    const renewalEnd = fromNow(61);
    const signedAt = fromNow(30);
    const badDates = await request(api)
      .post(`/api/v1/billing/contracts/${contractId}/renew`)
      .set(auth(ownerToken))
      .send({ startDate: fromNow(5), endDate: fromNow(40) });
    expect(badDates.status).toBe(400);

    const tooFewSeats = await request(api)
      .post(`/api/v1/billing/contracts/${contractId}/renew`)
      .set(auth(ownerToken))
      .send({
        startDate: renewalStart,
        endDate: renewalEnd,
        items: [{ courseId, seats: 1 }],
      });
    expect(tooFewSeats.status).toBe(400);

    const renewed = await request(api)
      .post(`/api/v1/billing/contracts/${contractId}/renew`)
      .set(auth(ownerToken))
      .send({ startDate: renewalStart, endDate: renewalEnd, signedAt });
    expect(renewed.status).toBe(201);
    expect(renewed.body).toMatchObject({
      status: ContractStatus.DRAFT,
      renewedFromId: contractId,
      renewedFromNumber: contractNumber,
      signedAt,
    });
    expect(renewed.body.number).not.toBe(contractNumber);
    renewedContractId = renewed.body.id as string;
    contractIds.push(renewedContractId);

    const previous = await withSystem(async (tx) => {
      const contract = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
      const license = await tx.license.findUniqueOrThrow({ where: { id: originalLicenseId } });
      const renewal = await tx.contract.findUniqueOrThrow({ where: { id: renewedContractId } });
      const renewalLicenses = await tx.license.findMany({ where: { contractId: renewedContractId } });
      return { contract, license, renewal, renewalLicenses };
    });
    expect(previous.contract).toMatchObject({ status: ContractStatus.ACTIVE, number: contractNumber });
    expect(previous.contract.endDate.toISOString()).not.toBe(renewed.body.endDate);
    expect(previous.license).toMatchObject({ id: originalLicenseId, status: LicenseStatus.ACTIVE });
    expect(previous.license.expiresAt.toISOString()).toBe(originalLicenseExpiresAt);
    expect(previous.renewal.status).toBe(ContractStatus.DRAFT);
    expect(previous.renewalLicenses).toHaveLength(1);
    expect(previous.renewalLicenses[0]).toMatchObject({ status: LicenseStatus.PENDING, contractId: renewedContractId });
    expect(previous.renewalLicenses[0]?.expiresAt.toISOString()).toBe(renewed.body.endDate);

    const duplicate = await request(api)
      .post(`/api/v1/billing/contracts/${contractId}/renew`)
      .set(auth(ownerToken))
      .send({ startDate: renewalStart, endDate: renewalEnd });
    expect(duplicate.status).toBe(409);

    const renewalAudit = await withSystem((tx) =>
      tx.auditLog.findFirst({
        where: { action: 'CONTRACT_RENEWED', targetId: renewedContractId },
        select: { metadata: true },
      }),
    );
    expect(JSON.stringify(renewalAudit?.metadata)).toContain(contractId);

    const renewalNotice = await withSystem((tx) =>
      tx.notification.findFirst({
        where: {
          userId: adminAId,
          type: NotificationType.CONTRACT_RENEWED,
          dedupeKey: `contract:${renewedContractId}:renewed:${renewed.body.endDate}`,
        },
        select: { id: true },
      }),
    );
    expect(renewalNotice).not.toBeNull();
  });

  it('activates the renewal with contract dates and then terminates it with a reason', async () => {
    const ownerToken = await login(`pr8-owner-${unique}@test.local`);
    const invoice = await withSystem(async (tx) => {
      const contract = await tx.contract.findUniqueOrThrow({
        where: { id: renewedContractId },
        select: { offerId: true },
      });
      return tx.invoice.findFirstOrThrow({ where: { offerId: contract.offerId } });
    });
    renewalInvoiceId = invoice.id;
    invoiceIds.push(renewalInvoiceId);
    const paid = await request(api)
      .post(`/api/v1/billing/invoices/${renewalInvoiceId}/installments`)
      .set(auth(ownerToken))
      .send({ amountHalalas: invoice.totalHalalas });
    expect(paid.status).toBe(200);

    const license = await withSystem(async (tx) => {
      const [row, contract] = await Promise.all([
        tx.license.findFirstOrThrow({ where: { contractId: renewedContractId } }),
        tx.contract.findUniqueOrThrow({ where: { id: renewedContractId }, select: { endDate: true } }),
      ]);
      return { license: row, endDate: contract.endDate };
    });
    expect(license.license.status).toBe(LicenseStatus.ACTIVE);
    expect(license.license.expiresAt.toISOString()).toBe(license.endDate.toISOString());

    expect((await patchStatus(renewedContractId, ownerToken, { status: 'APPROVED' })).status).toBe(200);
    const activated = await patchStatus(renewedContractId, ownerToken, { status: 'ACTIVE' });
    expect(activated.status).toBe(200);
    const missingReason = await patchStatus(renewedContractId, ownerToken, { status: 'TERMINATED' });
    expect(missingReason.status).toBe(400);
    const terminated = await patchStatus(renewedContractId, ownerToken, {
      status: 'TERMINATED',
      reason: 'طلب إدارة المدرسة',
    });
    expect(terminated.status).toBe(200);
    expect(terminated.body).toMatchObject({
      status: ContractStatus.TERMINATED,
      terminationReason: 'طلب إدارة المدرسة',
    });

    // The renewal form reads every course from the contract, not from active licences.
    const detail = await request(api).get(`/api/v1/billing/contracts/${renewedContractId}`).set(auth(ownerToken));
    expect(detail.body.seatItems).toEqual([
      expect.objectContaining({ courseId, seats: expect.any(Number), used: 2, courseTitle: `PR8 Course ${unique}` }),
    ]);

    // Termination ends access at once, not at the original end date.
    const ended = await withSystem((tx) => tx.license.findMany({ where: { contractId: renewedContractId } }));
    expect(ended.length).toBeGreaterThan(0);
    for (const row of ended) {
      expect(row.status).toBe(LicenseStatus.EXPIRED);
      expect(row.expiresAt.getTime()).toBeLessThanOrEqual(Date.now());
    }
  });

  it('reports licensed, used and available seats and blocks over-seat writes', async () => {
    const adminToken = await login(`pr8-admin-a-${unique}@test.local`);
    const before = await request(api)
      .get('/api/v1/billing/seats')
      .query({ schoolId: schoolAId, courseId })
      .set(auth(adminToken));
    expect(before.status).toBe(200);
    expect(before.body.items.length).toBeGreaterThanOrEqual(1);
    expect(before.body.items[0]).toMatchObject({ seats: 3, used: 2, remaining: 1 });

    const firstDirect = await request(api)
      .post(`/api/v1/schools/${schoolAId}/assignments`)
      .set(auth(adminToken))
      .send({ courseId, target: 'STUDENT', studentId: extraAId });
    expect(firstDirect.status).toBe(201);
    const secondDirect = await request(api)
      .post(`/api/v1/schools/${schoolAId}/assignments`)
      .set(auth(adminToken))
      .send({ courseId, target: 'STUDENT', studentId: extraBId });
    expect(secondDirect.status).toBe(409);

    const after = await request(api)
      .get('/api/v1/billing/seats')
      .query({ schoolId: schoolAId, courseId })
      .set(auth(adminToken));
    expect(after.body.items[0]).toMatchObject({ seats: 3, used: 3, remaining: 0 });
  });

  it('aligns already-paid licences with the contract period at attachment', async () => {
    const ownerToken = await login(`pr8-owner-${unique}@test.local`);
    const createdOffer = await request(api)
      .post('/api/v1/billing/offers')
      .set(auth(ownerToken))
      .send({
        schoolId: schoolAId,
        items: [{ courseId, seats: 3, periodMonths: 1, unitPriceHalalas: 10_000 }],
      });
    expect(createdOffer.status).toBe(201);
    prepaidOfferId = createdOffer.body.id as string;
    offerIds.push(prepaidOfferId);

    const issued = await request(api)
      .post('/api/v1/billing/invoices')
      .set(auth(ownerToken))
      .send({ offerId: prepaidOfferId });
    expect(issued.status).toBe(201);
    prepaidInvoiceId = issued.body.id as string;
    invoiceIds.push(prepaidInvoiceId);

    const paid = await request(api)
      .post(`/api/v1/billing/invoices/${prepaidInvoiceId}/installments`)
      .set(auth(ownerToken))
      .send({ amountHalalas: issued.body.totalHalalas as number });
    expect(paid.status).toBe(200);
    expect(paid.body.status).toBe(InvoiceStatus.PAID);

    const beforeContract = await withSystem((tx) =>
      tx.license.findFirstOrThrow({
        where: { invoiceId: prepaidInvoiceId },
        select: { id: true, status: true, expiresAt: true },
      }),
    );
    expect(beforeContract.status).toBe(LicenseStatus.ACTIVE);

    const created = await request(api)
      .post('/api/v1/billing/contracts')
      .set(auth(ownerToken))
      .send({
        schoolId: schoolAId,
        offerId: prepaidOfferId,
        deliveryMode: 'HYBRID',
        startDate: fromNow(70),
        endDate: fromNow(100),
        signedAt: fromNow(69),
      });
    expect(created.status).toBe(201);
    prepaidContractId = created.body.id as string;
    contractIds.push(prepaidContractId);

    const afterContract = await withSystem((tx) =>
      tx.license.findUniqueOrThrow({
        where: { id: beforeContract.id },
        select: { contractId: true, status: true, expiresAt: true },
      }),
    );
    expect(afterContract.contractId).toBe(prepaidContractId);
    expect(afterContract.status).toBe(LicenseStatus.ACTIVE);
    expect(afterContract.expiresAt.toISOString()).toBe(created.body.endDate);

    expect((await patchStatus(prepaidContractId, ownerToken, { status: 'APPROVED' })).status).toBe(200);
    const activated = await patchStatus(prepaidContractId, ownerToken, { status: 'ACTIVE' });
    expect(activated.status).toBe(200);
  });

  it('persists contract expiry with an audited transition and a visible notice', async () => {
    const adminToken = await login(`pr8-admin-a-${unique}@test.local`);
    const beforeCount = await request(api)
      .get('/api/v1/notifications/unread-count')
      .set(auth(adminToken));
    expect(beforeCount.status).toBe(200);

    const expiredEnd = fromNow(-1);
    await withSystem((tx) =>
      tx.contract.update({ where: { id: contractId }, data: { endDate: new Date(expiredEnd) } }),
    );
    const dedupeKey = `contract:${contractId}:expired:${expiredEnd}`;

    await scanNotificationWindows();
    const first = await withSystem(async (tx) => {
      const contract = await tx.contract.findUniqueOrThrow({ where: { id: contractId } });
      const renewal = await tx.contract.findUniqueOrThrow({ where: { id: renewedContractId } });
      const outbox = await tx.notificationOutbox.findMany({ where: { dedupeKey } });
      const audit = await tx.auditLog.findFirst({
        where: { action: 'CONTRACT_STATUS_CHANGED', targetId: contractId, metadata: { path: ['to'], equals: ContractStatus.EXPIRED } },
        select: { id: true },
      });
      return { contract, renewal, outbox, audit };
    });
    expect(first.contract.status).toBe(ContractStatus.EXPIRED);
    // Termination above is intentional; this asserts the scan did not touch it.
    expect(first.renewal.status).toBe(ContractStatus.TERMINATED);
    expect(first.outbox).toHaveLength(1);
    expect(first.audit).not.toBeNull();

    await scanNotificationWindows();
    const notice = await withSystem((tx) =>
      tx.notification.findFirst({
        where: { userId: adminAId, type: NotificationType.CONTRACT_EXPIRED, dedupeKey },
        select: { id: true, expiresAt: true },
      }),
    );
    expect(notice).not.toBeNull();
    expect(notice?.expiresAt).toBeNull();
    const outboxCount = await withSystem((tx) => tx.notificationOutbox.count({ where: { dedupeKey } }));
    expect(outboxCount).toBe(0);

    const list = await request(api)
      .get('/api/v1/notifications')
      .query({ unreadOnly: true })
      .set(auth(adminToken));
    expect(list.status).toBe(200);
    expect(
      list.body.items.some(
        (row: { type: string; payload: { contractId?: string } | null }) =>
          row.type === NotificationType.CONTRACT_EXPIRED && row.payload?.contractId === contractId,
      ),
    ).toBe(true);

    const since = await request(api)
      .get('/api/v1/notifications/since')
      .query({ after: fromNow(-2) })
      .set(auth(adminToken));
    expect(since.status).toBe(200);
    expect(
      since.body.items.some(
        (row: { type: string; payload: { contractId?: string } | null }) =>
          row.type === NotificationType.CONTRACT_EXPIRED && row.payload?.contractId === contractId,
      ),
    ).toBe(true);

    const afterCount = await request(api)
      .get('/api/v1/notifications/unread-count')
      .set(auth(adminToken));
    expect(afterCount.status).toBe(200);
    expect(afterCount.body.count).toBeGreaterThan(beforeCount.body.count);
  });

  it('does not let a school admin create or renew contracts and keeps other tenants out', async () => {
    const adminToken = await login(`pr8-admin-a-${unique}@test.local`);
    const create = await request(api)
      .post('/api/v1/billing/contracts')
      .set(auth(adminToken))
      .send({
        schoolId: schoolAId,
        offerId,
        deliveryMode: 'HYBRID',
        startDate: fromNow(70),
        endDate: fromNow(100),
      });
    expect(create.status).toBe(403);

    const otherAdmin = await login(`pr8-admin-b-${unique}@test.local`);
    const renew = await request(api)
      .post(`/api/v1/billing/contracts/${renewedContractId}/renew`)
      .set(auth(otherAdmin))
      .send({ startDate: fromNow(70), endDate: fromNow(100) });
    expect(renew.status).toBe(403);

    const crossSeats = await request(api)
      .get('/api/v1/billing/seats')
      .query({ schoolId: schoolAId })
      .set(auth(otherAdmin));
    expect(crossSeats.status).toBe(200);
    expect(crossSeats.body.items).toHaveLength(0);
  });
});
