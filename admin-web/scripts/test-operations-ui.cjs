/* Real UI mutation checks against the isolated local fixture app.
 * Never point this at a shared environment. Requires UI_REVIEW_FIXTURE_FILE.
 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.ALIF_PLAYWRIGHT_MODULE || 'playwright');

const fixture = JSON.parse(fs.readFileSync(process.env.UI_REVIEW_FIXTURE_FILE, 'utf8'));
const baseURL = process.env.UI_REVIEW_BASE_URL || 'http://localhost:5180';
const apiRoot = process.env.UI_REVIEW_API_URL || 'http://localhost:4020/api/v1';
const output = path.resolve('screenshots/admin-operations-review/mutations');
const stamp = Date.now().toString(36);
const className = `صف واجهة ${stamp}`;
const studentName = `طالب واجهة ${stamp}`;
const studentEmail = `ux-ui-${stamp}@review.local`;
const runName = `مجموعة واجهة ${stamp}`;
const results = [];
const errors = [];
let browser;
let activePage;
let ownerToken;
let runId = null;
const invoiceIds = new Map();

function record(name, detail) {
  results.push({ name, status: 'passed', ...(detail ? { detail } : {}) });
  console.log(`PASS ${name}`);
}

async function respectRateWindow(label) {
  // The isolated API intentionally keeps its production 120 requests/60s limit.
  // Separate UI phases instead of disabling throttling or hiding failed requests.
  console.log(`WAIT 65s before ${label} to respect the API rate window`);
  await new Promise((resolve) => setTimeout(resolve, 65_000));
}

async function raw(pathName, token, { method = 'GET', body } = {}) {
  const response = await fetch(`${apiRoot}${pathName}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(body !== undefined ? { 'content-type': 'application/json' } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = text; }
  }
  return { status: response.status, ok: response.ok, data, text, retryAfter: response.headers.get('retry-after') };
}

async function api(pathName, token, options) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const response = await raw(pathName, token, options);
    if (response.ok) return response.data;
    if (response.status === 429 && attempt < 3) {
      const seconds = Math.max(1, Number(response.retryAfter) || 5);
      console.log(`WAIT rate limit for ${pathName}; retrying after ${seconds}s (${attempt + 1}/3)`);
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
      continue;
    }
    throw new Error(`${options?.method || 'GET'} ${pathName}: ${response.status} ${response.text}`);
  }
  throw new Error(`Unreachable API retry state for ${pathName}`);
}

async function loginApi(email) {
  const data = await api('/auth/login', null, {
    method: 'POST',
    body: { email, password: fixture.password },
  });
  return data.accessToken;
}

async function getMember(email = studentEmail) {
  const members = await api(`/schools/${fixture.schoolId}/members?page=1&pageSize=100`, ownerToken);
  const member = members.items.find((item) => item.user.email.toLowerCase() === email.toLowerCase());
  assert.ok(member, `Member ${email} was not persisted`);
  return member;
}

async function getRun() {
  if (!runId) {
    const runs = await api(`/schools/${fixture.schoolId}/course-runs?q=${encodeURIComponent(runName)}&page=1&pageSize=100`, ownerToken);
    const run = runs.items.find((item) => item.name === runName);
    assert.ok(run, `Course run ${runName} was not persisted`);
    runId = run.id;
  }
  return api(`/schools/${fixture.schoolId}/course-runs/${runId}`, ownerToken);
}

async function getInvoiceByNumber(number) {
  if (!invoiceIds.has(number)) {
    const invoices = await api(`/billing/invoices?schoolId=${fixture.schoolId}&page=1&pageSize=100`, ownerToken);
    const invoice = invoices.items.find((item) => item.number === number);
    assert.ok(invoice, `Invoice ${number} was not persisted`);
    invoiceIds.set(number, invoice.id);
  }
  return api(`/billing/invoices/${invoiceIds.get(number)}`, ownerToken);
}

async function uiLogin(page, email) {
  await page.goto(baseURL);
  await page.locator('input[type=email]').fill(email);
  await page.locator('input[type=password]').fill(fixture.password);
  await page.getByRole('button', { name: 'دخول', exact: true }).click();
  await page.locator('.app-header').waitFor();
}

async function choose(page, scope, label, optionText) {
  await scope.getByRole('button', { name: label, exact: true }).click();
  const listbox = page.getByRole('listbox').last();
  await listbox.waitFor();
  await listbox.getByRole('option').filter({ hasText: optionText }).first().click();
}

async function capture(page, name) {
  await page.waitForTimeout(250);
  await page.evaluate(() => document.fonts.ready.then(() => true));
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 1000 });
    await page.screenshot({ path: path.join(output, `${width}-${name}.png`), animations: 'disabled' });
    const dimensions = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
    assert.ok(dimensions.scroll <= dimensions.width, `${name} document overflow at ${width}: ${dimensions.scroll}`);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
}

async function downloadText(page, button) {
  const waiting = page.waitForEvent('download');
  await button.click();
  const download = await waiting;
  const file = await download.path();
  assert.ok(file, `Download ${download.suggestedFilename()} has no local file`);
  return { name: download.suggestedFilename(), text: fs.readFileSync(file, 'utf8'), bytes: fs.readFileSync(file) };
}

async function main() {
  assert.equal(new URL(baseURL).hostname, 'localhost', 'UI mutations require a local app');
  assert.equal(new URL(apiRoot).hostname, 'localhost', 'UI mutations require a local API');
  assert.ok(fixture.schoolId && fixture.otherSchoolId && fixture.draftInvoiceId, 'Incomplete isolated fixture');
  fs.mkdirSync(output, { recursive: true });
  ownerToken = await loginApi(fixture.owner);
  browser = await chromium.launch({ channel: 'msedge' });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', acceptDownloads: true });
  const page = await context.newPage();
  activePage = page;
  page.on('pageerror', (error) => errors.push(error.message));

  await uiLogin(page, fixture.owner);
  await page.getByRole('navigation').getByRole('button', { name: 'المدارس', exact: true }).click();
  await page.locator('main').getByRole('button', { name: 'مدرسة اختبار العمليات', exact: true }).click();
  await page.getByRole('tab', { name: 'الطلاب والصفوف', exact: true }).click();
  await page.locator('main').getByRole('button', { name: 'طالب الاختبار الأول', exact: true }).waitFor();

  // Validation failure and explicit discard both keep server state unchanged.
  await page.getByRole('button', { name: 'صف جديد', exact: true }).click();
  let dialog = page.getByRole('dialog');
  await dialog.getByLabel('اسم الصف', { exact: true }).fill('  ');
  await dialog.getByRole('button', { name: 'حفظ', exact: true }).click();
  await dialog.getByText('اسم الصف يجب أن يتكون من حرفين على الأقل', { exact: true }).waitFor();
  await dialog.getByRole('button', { name: 'إلغاء', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'تجاهل التغييرات', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  record('members validation and discard guard');

  // Create a class; cancel once after editing and verify the safe continuation path.
  await page.getByRole('button', { name: 'صف جديد', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('اسم الصف', { exact: true }).fill(className);
  await dialog.getByLabel('المرحلة (اختياري)', { exact: true }).fill('مرحلة الاختبار');
  await dialog.getByRole('button', { name: 'إلغاء', exact: true }).click();
  const discard = page.getByRole('alertdialog');
  await discard.getByRole('button', { name: 'متابعة التحرير', exact: true }).click();
  await dialog.getByLabel('اسم الصف', { exact: true }).waitFor();
  await dialog.getByRole('button', { name: 'حفظ', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.locator('main').getByText(className, { exact: true }).first().waitFor();
  const classes = await api(`/schools/${fixture.schoolId}/classes?page=1&pageSize=100`, ownerToken);
  const createdClass = classes.items.find((item) => item.name === className);
  assert.ok(createdClass, 'Class was not persisted');
  record('class create and dirty-cancel continuation', { classId: createdClass.id });

  const classSection = page.locator('section.page-section').filter({ has: page.getByRole('heading', { name: 'الصفوف', exact: true }) });
  const classCsv = await downloadText(page, classSection.getByRole('button', { name: 'تصدير CSV', exact: true }));
  assert.ok(classCsv.text.includes(className), 'Class export does not contain the created class');
  record('class CSV export reflects persisted data', { file: classCsv.name });

  // Create a student without a class so bulk dry-run and execution are distinguishable.
  await page.getByRole('button', { name: 'عضو جديد', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('الاسم', { exact: true }).fill(studentName);
  await dialog.getByLabel('الإيميل', { exact: true }).fill(studentEmail);
  await dialog.getByRole('button', { name: 'حفظ', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.locator('main').getByText(studentEmail, { exact: true }).waitFor();
  let member = await getMember();
  assert.equal(member.classGroup, null);
  record('member create', { membershipId: member.id });

  const memberSection = page.locator('section.page-section').filter({ has: page.getByRole('heading', { name: 'الطلاب', exact: true }) });
  const memberCsv = await downloadText(page, memberSection.getByRole('button', { name: 'تصدير CSV', exact: true }));
  assert.ok(memberCsv.text.includes(studentEmail), 'Member export does not contain the created member');
  assert.ok(!memberCsv.text.includes(member.studentCode), 'Member export leaked a student login code');
  record('member CSV export excludes login codes', { file: memberCsv.name });

  await page.getByRole('checkbox', { name: `تحديد ${studentName}`, exact: true }).check();
  await page.getByRole('button', { name: /عمليات جماعية/ }).first().click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'نقل إلى صف', exact: true }).click();
  await choose(page, dialog, 'الصف الهدف', className);
  await dialog.getByRole('button', { name: 'معاينة', exact: true }).click();
  await dialog.getByText(/لم تُجرَ أي تغييرات/).waitFor();
  member = await getMember();
  assert.equal(member.classGroup, null, 'Dry-run changed the class');
  record('bulk dry-run is non-mutating');

  await dialog.getByRole('radio', { name: /تنفيذ التغييرات/ }).check();
  await dialog.getByRole('button', { name: 'تنفيذ', exact: true }).click();
  await dialog.getByText(/تم تنفيذ 1 إجراء/).waitFor();
  member = await getMember();
  assert.equal(member.classGroup?.id, createdClass.id, 'Bulk execution did not move the student');
  await dialog.getByRole('button', { name: 'إلغاء', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  record('bulk execution persists class assignment');

  // Cancel code and role confirmations first; then perform code/status mutations.
  let row = memberSection.getByRole('row').filter({ hasText: studentEmail });
  const oldCode = member.studentCode;
  await row.getByRole('button', { name: 'توليد', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'إلغاء', exact: true }).click();
  assert.equal((await getMember()).studentCode, oldCode, 'Cancelled code confirmation mutated the code');
  row = memberSection.getByRole('row').filter({ hasText: studentEmail });
  await row.getByRole('button', { name: 'تحويل لمعلم', exact: true }).click();
  await capture(page, 'member-role-confirm');
  await page.getByRole('alertdialog').getByRole('button', { name: 'إلغاء', exact: true }).click();
  assert.equal((await getMember()).role, 'STUDENT', 'Cancelled role confirmation mutated the role');
  record('member code and role confirmation cancel paths');

  row = memberSection.getByRole('row').filter({ hasText: studentEmail });
  await row.getByRole('button', { name: 'توليد', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'تأكيد', exact: true }).click();
  await page.getByText(/رمز الدخول الجديد للطالب/).waitFor();
  assert.notEqual((await getMember()).studentCode, oldCode, 'Code confirmation did not regenerate the code');
  record('student code regeneration persists');

  row = memberSection.getByRole('row').filter({ hasText: studentEmail });
  await row.getByRole('button', { name: 'إيقاف', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'تأكيد', exact: true }).click();
  await page.getByText(/تم إيقاف .* وإنهاء/).waitFor();
  assert.equal((await getMember()).status, 'INACTIVE');
  row = memberSection.getByRole('row').filter({ hasText: studentEmail });
  await row.getByRole('button', { name: 'تفعيل', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'تأكيد', exact: true }).click();
  await page.getByText(`تم تفعيل ${studentName}`, { exact: true }).waitFor();
  assert.equal((await getMember()).status, 'ACTIVE');
  record('member deactivate and reactivate persist');

  // Course-run creation, metadata save, and explicit membership/instructor mutations.
  await respectRateWindow('course-run mutations');
  await page.getByRole('tab', { name: 'المجموعات التدريبية', exact: true }).click();
  await page.getByRole('button', { name: 'مجموعة جديدة', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('اسم المجموعة', { exact: true }).fill(runName);
  await choose(page, dialog, 'الدورة', 'مهارات التعلم — دورة الاختبار');
  await choose(page, dialog, 'المحاضر الرئيسي', 'المحاضر التجريبي');
  await choose(page, dialog, 'إضافة طلاب مباشرة', studentName);
  await dialog.getByText(studentName, { exact: true }).last().waitFor();
  await capture(page, 'run-create-selected');
  await dialog.getByRole('button', { name: 'إنشاء المجموعة', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.locator('main').getByText(runName, { exact: true }).waitFor();
  let run = await getRun();
  assert.equal(run.members.length, 1);
  assert.equal(run.members[0].student.email.toLowerCase(), studentEmail);
  record('course-run create persists frozen student membership', { runId: run.id });

  let runRow = page.locator('main').getByRole('row').filter({ hasText: runName });
  await runRow.getByRole('button', { name: 'تفاصيل', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('الفترة (اختياري)', { exact: true }).fill('الفصل الأول 2026');
  await dialog.getByRole('button', { name: 'حفظ التعديلات', exact: true }).click();
  await dialog.getByText(`تم حفظ المجموعة «${runName}».`, { exact: true }).waitFor();
  run = await getRun();
  assert.equal(run.period, 'الفصل الأول 2026');
  record('course-run metadata save persists');

  await choose(page, dialog, 'إضافة طلاب', 'طالب الاختبار الأول');
  await dialog.getByRole('button', { name: 'إضافة الأعضاء المحددين', exact: true }).click();
  await dialog.getByText(/تمت إضافة 1 عضواً/).waitFor();
  run = await getRun();
  assert.equal(run.members.length, 2);
  record('course-run explicit member addition persists');

  await dialog.getByRole('button', { name: 'إزالة طالب الاختبار الأول', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'إزالة', exact: true }).click();
  await dialog.getByText('تمت إزالة العضو من المجموعة.', { exact: true }).waitFor();
  run = await getRun();
  assert.equal(run.members.length, 1);
  record('course-run confirmed member removal persists');

  await choose(page, dialog, 'إضافة محاضر', 'معلم الاختبار');
  await dialog.getByRole('button', { name: 'إضافة المحاضرين المحددين', exact: true }).click();
  await dialog.getByText('تمت إضافة 1 محاضر.', { exact: true }).waitFor();
  run = await getRun();
  assert.equal(run.instructors.length, 1);
  await dialog.getByRole('button', { name: 'إزالة معلم الاختبار', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'إزالة', exact: true }).click();
  await dialog.getByText('تمت إزالة المحاضر من المجموعة.', { exact: true }).waitFor();
  run = await getRun();
  assert.equal(run.instructors.length, 0);
  await dialog.getByRole('button', { name: 'إغلاق', exact: true }).first().click();
  await dialog.waitFor({ state: 'hidden' });
  record('course-run instructor addition and confirmed removal persist');

  // Build a real offer, issue its invoice, upload evidence, then approve/reject payments.
  await respectRateWindow('billing mutations');
  await page.getByRole('navigation').getByRole('button', { name: 'الفوترة والتراخيص', exact: true }).click();
  await page.locator('main').getByRole('button', { name: 'تفاصيل', exact: true }).first().waitFor();
  await choose(page, page.locator('main'), 'تصفية حسب المدرسة', 'مدرسة اختبار العمليات');
  await page.locator('main').getByText('كشف حساب مدرسة اختبار العمليات', { exact: true }).waitFor();
  await page.getByRole('button', { name: 'عرض اشتراك جديد', exact: true }).click();
  dialog = page.getByRole('dialog');
  await choose(page, dialog, 'المدرسة', 'مدرسة اختبار العمليات');
  await choose(page, dialog, 'الدورة', 'مهارات التعلم — دورة الاختبار');
  await dialog.getByRole('spinbutton', { name: 'عدد المقاعد', exact: true }).fill('2');
  await dialog.getByRole('spinbutton', { name: 'مدة الاشتراك بالأشهر', exact: true }).fill('6');
  await dialog.getByRole('spinbutton', { name: 'سعر المقعد بالريال', exact: true }).fill('120');
  await dialog.getByRole('button', { name: 'نسبة مئوية', exact: true }).click();
  await dialog.getByRole('spinbutton', { name: 'نسبة الخصم', exact: true }).fill('10');
  await dialog.getByLabel('سبب الخصم (اختياري)', { exact: true }).fill(`خصم اختبار الواجهة ${stamp}`);
  await dialog.getByRole('button', { name: 'حفظ العرض', exact: true }).click();
  await dialog.getByText('العرض جاهز لإصدار الفاتورة', { exact: true }).waitFor();
  await capture(page, 'offer-ready');
  await dialog.getByRole('button', { name: 'إصدار الفاتورة', exact: true }).click();
  await page.getByRole('dialog').locator('[data-slot=dialog-title]').filter({ hasText: /فاتورة INV-/ }).waitFor();
  dialog = page.getByRole('dialog');
  const invoiceTitle = await dialog.locator('[data-slot=dialog-title]').textContent();
  const invoiceNumber = invoiceTitle.match(/INV-\d+-\d+/)?.[0];
  assert.ok(invoiceNumber, `Cannot read invoice number from ${invoiceTitle}`);
  let invoice = await getInvoiceByNumber(invoiceNumber);
  assert.equal(invoice.schoolId, fixture.schoolId);
  assert.equal(invoice.subtotalHalalas, 144000);
  assert.equal(invoice.discountHalalas, 14400);
  record('offer and invoice creation preserve pricing and discount rules', { invoiceId: invoice.id });

  async function addPayment(amount, reference, fileName) {
    const current = page.getByRole('dialog');
    await current.getByLabel('المبلغ المستلم بالريال', { exact: true }).fill(String(amount));
    await current.getByLabel('مرجع التحويل', { exact: true }).fill(reference);
    await current.locator('input[type=file]').setInputFiles({
      name: fileName,
      mimeType: 'text/plain',
      buffer: Buffer.from(`Isolated UI mutation evidence ${reference}`),
    });
    await current.getByRole('button', { name: 'رفع المرفق', exact: true }).click();
    await current.getByText(new RegExp(`تم رفع «${fileName}»`)).waitFor();
    await current.getByRole('button', { name: 'تسجيل الدفعة', exact: true }).click();
    await current.getByText(reference, { exact: true }).waitFor();
    return current.getByRole('row').filter({ hasText: reference });
  }

  const approvedReference = `UX-UI-APPROVE-${stamp}`;
  let paymentRow = await addPayment(100, approvedReference, `approved-${stamp}.txt`);
  await paymentRow.getByText('بانتظار الاعتماد', { exact: true }).waitFor();
  invoice = await getInvoiceByNumber(invoiceNumber);
  assert.equal(invoice.paidAmountHalalas, 0, 'Pending evidence was counted as paid');
  await paymentRow.getByRole('button', { name: 'اعتماد', exact: true }).click();
  await capture(page, 'payment-approval');
  await page.getByRole('alertdialog').getByRole('button', { name: 'اعتماد الدفعة', exact: true }).click();
  await page.getByRole('alertdialog').waitFor({ state: 'hidden' });
  invoice = await getInvoiceByNumber(invoiceNumber);
  assert.equal(invoice.paidAmountHalalas, 10000);
  assert.equal(invoice.installments.find((item) => item.bankReference === approvedReference)?.approvalStatus, 'APPROVED');
  record('evidence upload and approval update paid total only after approval');

  const rejectedReference = `UX-UI-REJECT-${stamp}`;
  paymentRow = await addPayment(50, rejectedReference, `rejected-${stamp}.txt`);
  await paymentRow.getByRole('button', { name: 'رفض', exact: true }).click();
  dialog = page.getByRole('dialog').last();
  await dialog.getByRole('textbox', { name: 'سبب رفض الدفعة', exact: true }).fill('مرجع التحويل غير مطابق لإثبات الاختبار');
  await capture(page, 'payment-rejection');
  await dialog.getByRole('button', { name: 'تأكيد رفض الدفعة', exact: true }).click();
  await page.locator('[data-slot=dialog-title]').filter({ hasText: 'رفض دفعة' }).waitFor({ state: 'hidden' });
  invoice = await getInvoiceByNumber(invoiceNumber);
  assert.equal(invoice.paidAmountHalalas, 10000, 'Rejected payment changed the paid total');
  assert.equal(invoice.installments.find((item) => item.bankReference === rejectedReference)?.approvalStatus, 'REJECTED');
  record('reasoned payment rejection persists without changing paid total');

  // PDF and statement exports must reflect the same invoice data.
  await page.getByRole('dialog').getByRole('button', { name: 'إغلاق', exact: true }).first().click();
  let invoiceRow = page.locator('main').getByRole('row').filter({ hasText: invoiceNumber });
  const pdf = await downloadText(page, invoiceRow.getByRole('button', { name: 'PDF', exact: true }));
  assert.equal(pdf.bytes.subarray(0, 4).toString(), '%PDF');
  const statementCsv = await downloadText(page, page.locator('main').getByRole('button', { name: 'تصدير CSV', exact: true }));
  assert.ok(statementCsv.text.includes(invoiceNumber), 'Statement export does not include the created invoice');
  record('invoice PDF and statement CSV exports', { pdf: pdf.name, statement: statementCsv.name });

  // Publish and void the isolated draft fixture, not a user's invoice.
  const draft = await api(`/billing/invoices/${fixture.draftInvoiceId}`, ownerToken);
  invoiceRow = page.locator('main').getByRole('row').filter({ hasText: draft.number });
  await invoiceRow.getByRole('button', { name: 'تفاصيل', exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'نشر الفاتورة', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'نشر الفاتورة', exact: true }).click();
  await page.getByRole('alertdialog').waitFor({ state: 'hidden' });
  assert.equal((await api(`/billing/invoices/${fixture.draftInvoiceId}`, ownerToken)).status, 'AWAITING_TRANSFER');
  await dialog.getByRole('button', { name: 'إلغاء الفاتورة', exact: true }).click();
  dialog = page.getByRole('dialog').last();
  await dialog.getByRole('textbox', { name: 'سبب إلغاء الفاتورة', exact: true }).fill(`إلغاء اختبار الواجهة ${stamp}`);
  await capture(page, 'invoice-void');
  await dialog.getByRole('button', { name: 'تأكيد إلغاء الفاتورة', exact: true }).click();
  await page.locator('[data-slot=dialog-title]').filter({ hasText: `إلغاء الفاتورة ${draft.number}` }).waitFor({ state: 'hidden' });
  const voided = await api(`/billing/invoices/${fixture.draftInvoiceId}`, ownerToken);
  assert.equal(voided.status, 'VOID');
  assert.ok(voided.voidReason.includes(stamp));
  await page.getByRole('dialog').getByRole('button', { name: 'إغلاق', exact: true }).first().click();
  record('draft publish and reasoned invoice void persist');

  // Server-enforced permission and tenant boundaries, independent of hidden navigation.
  await respectRateWindow('permission and tenant checks');
  const teacherToken = await loginApi(fixture.teacher);
  const otherMembers = await raw(`/schools/${fixture.otherSchoolId}/members?page=1&pageSize=10`, teacherToken);
  assert.ok([403, 404].includes(otherMembers.status), `Cross-tenant members returned ${otherMembers.status}`);
  const teacherOffer = await raw('/billing/offers', teacherToken, {
    method: 'POST',
    body: { schoolId: fixture.schoolId, items: [{ courseId: fixture.courseId, seats: 1, periodMonths: 1, unitPriceHalalas: 100 }] },
  });
  assert.equal(teacherOffer.status, 403, `Teacher billing write returned ${teacherOffer.status}`);
  const crossInvoice = await raw(`/billing/invoices/${invoice.id}?schoolId=${fixture.otherSchoolId}`, teacherToken);
  assert.ok([400, 403, 404].includes(crossInvoice.status), `Cross-tenant invoice returned ${crossInvoice.status}`);
  const financeToken = await loginApi(fixture.finance);
  const unscopedFinance = await raw('/billing/invoices?page=1&pageSize=10', financeToken);
  assert.equal(unscopedFinance.status, 400, 'Finance read did not require a school');
  const scopedFinance = await raw(`/billing/invoices?schoolId=${fixture.schoolId}&page=1&pageSize=10`, financeToken);
  assert.equal(scopedFinance.status, 200, `Scoped finance read failed: ${scopedFinance.text}`);
  record('API permission and tenant isolation checks');

  // Finance UI starts with an explicit tenant gate, then reveals only scoped reads.
  const financeContext = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const financePage = await financeContext.newPage();
  activePage = financePage;
  financePage.on('pageerror', (error) => errors.push(error.message));
  await uiLogin(financePage, fixture.finance);
  await financePage.getByRole('navigation').getByRole('button', { name: 'الفوترة والتراخيص', exact: true }).click();
  await financePage.getByText('حدد مدرسة للمتابعة', { exact: true }).waitFor();
  await capture(financePage, 'finance-school-required');
  await choose(financePage, financePage.locator('main'), 'المدرسة (مطلوبة)', 'مدرسة اختبار العمليات');
  await financePage.locator('main').getByText(invoiceNumber, { exact: true }).first().waitFor();
  record('finance UI requires explicit school scope');

  const teacherContext = await browser.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  const teacherPage = await teacherContext.newPage();
  activePage = teacherPage;
  teacherPage.on('pageerror', (error) => errors.push(error.message));
  await uiLogin(teacherPage, fixture.teacher);
  assert.equal(await teacherPage.getByRole('navigation').getByRole('button', { name: 'الفوترة والتراخيص', exact: true }).count(), 0);
  record('teacher UI hides billing navigation');

  assert.deepEqual(errors, [], `Uncaught browser errors: ${errors.join(' | ')}`);
  record('no uncaught browser errors');
  await context.close();
  await financeContext.close();
  await teacherContext.close();
  activePage = null;
}

main()
  .catch((error) => {
    errors.push(error.stack || error.message);
    console.error(error.stack || error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    fs.mkdirSync(output, { recursive: true });
    if (activePage) {
      try { await activePage.screenshot({ path: path.join(output, 'failure.png'), fullPage: true }); } catch { /* browser may already be closed */ }
    }
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ run: stamp, results, errors }, null, 2));
    if (browser) await browser.close();
    console.log(`${results.length} mutation checks passed; ${errors.length} errors.`);
  });
