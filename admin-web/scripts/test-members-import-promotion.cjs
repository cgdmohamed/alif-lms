/* Focused real UI checks for CSV import and class/student promotion on isolated fixtures. */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.ALIF_PLAYWRIGHT_MODULE || 'playwright');
const fixture = JSON.parse(fs.readFileSync(process.env.UI_REVIEW_FIXTURE_FILE, 'utf8'));
const baseURL = process.env.UI_REVIEW_BASE_URL || 'http://localhost:5180';
const apiRoot = process.env.UI_REVIEW_API_URL || 'http://localhost:4020/api/v1';
const output = path.resolve('screenshots/admin-operations-review/mutations');
const stamp = Date.now().toString(36);
const sourceName = `صف استيراد ${stamp}`;
const promotedName = `صف مستمر ${stamp}`;
const targetName = `صف هدف ${stamp}`;
const firstEmail = `ux-import-a-${stamp}@review.local`;
const secondEmail = `ux-import-b-${stamp}@review.local`;
const results = [];
const errors = [];
let browser;
let page;
let token;

function record(name, detail) {
  results.push({ name, status: 'passed', ...(detail ? { detail } : {}) });
  console.log(`PASS ${name}`);
}

async function api(pathName, { method = 'GET', body, authenticated = true } = {}) {
  const response = await fetch(`${apiRoot}${pathName}`, {
    method,
    headers: {
      ...(authenticated ? { Authorization: `Bearer ${token}` } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`${method} ${pathName}: ${response.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

async function choose(scope, label, optionText) {
  await scope.getByRole('button', { name: label, exact: true }).click();
  const listbox = page.getByRole('listbox').last();
  await listbox.getByRole('option').filter({ hasText: optionText }).first().click();
}

async function capture(name) {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 1000 });
    await page.screenshot({ path: path.join(output, `${width}-${name}.png`), animations: 'disabled' });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    assert.ok(overflow <= 0, `${name} overflow at ${width}`);
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
}

async function main() {
  assert.equal(new URL(baseURL).hostname, 'localhost');
  assert.equal(new URL(apiRoot).hostname, 'localhost');
  fs.mkdirSync(output, { recursive: true });
  const login = await api('/auth/login', {
    method: 'POST', body: { email: fixture.owner, password: fixture.password }, authenticated: false,
  });
  token = login.accessToken;
  const source = await api(`/schools/${fixture.schoolId}/classes`, {
    method: 'POST', body: { name: sourceName, grade: 'قبل الترقية' },
  });
  const target = await api(`/schools/${fixture.schoolId}/classes`, {
    method: 'POST', body: { name: targetName, grade: 'بعد الترقية' },
  });
  browser = await chromium.launch({ channel: 'msedge' });
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto(baseURL);
  await page.locator('input[type=email]').fill(fixture.owner);
  await page.locator('input[type=password]').fill(fixture.password);
  await page.getByRole('button', { name: 'دخول', exact: true }).click();
  await page.locator('.app-header').waitFor();
  await page.getByRole('navigation').getByRole('button', { name: 'المدارس', exact: true }).click();
  await page.locator('main').getByRole('button', { name: 'مدرسة اختبار العمليات', exact: true }).click();
  await page.getByRole('tab', { name: 'الطلاب والصفوف', exact: true }).click();
  await page.getByRole('button', { name: 'استيراد CSV', exact: true }).waitFor();

  // Upload a real UTF-8 CSV through the dropzone; no direct member creation.
  await page.getByRole('button', { name: 'استيراد CSV', exact: true }).click();
  let dialog = page.getByRole('dialog');
  const csv = `الاسم,الإيميل,اسم الصف\nطالب استيراد أول,${firstEmail},${sourceName}\nطالب استيراد ثانٍ,${secondEmail},${sourceName}`;
  await dialog.locator('input[type=file]').setInputFiles({ name: `members-${stamp}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') });
  await page.waitForFunction((email) => Array.from(document.querySelectorAll('textarea')).some((area) => area.value.includes(email)), firstEmail);
  await dialog.getByRole('button', { name: 'استيراد', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('تم استيراد 2 طالب', { exact: true }).waitFor();
  let members = await api(`/schools/${fixture.schoolId}/members?page=1&pageSize=100`);
  const imported = members.items.filter((item) => [firstEmail, secondEmail].includes(item.user.email.toLowerCase()));
  assert.equal(imported.length, 2);
  assert.ok(imported.every((item) => item.classGroup?.id === source.id));
  record('CSV file import persists two students in the selected class');

  // Filter the visible table to one class; promotion still uses all class options.
  const classSection = page.locator('section.page-section').filter({ has: page.getByRole('heading', { name: 'الصفوف', exact: true }) });
  await classSection.getByPlaceholder('ابحث بالاسم أو المرحلة', { exact: true }).fill(sourceName);
  await classSection.getByRole('button', { name: 'بحث', exact: true }).click();
  await classSection.getByText(sourceName, { exact: true }).waitFor();
  await classSection.getByRole('button', { name: `ترقية ${sourceName}`, exact: true }).click();
  dialog = page.getByRole('dialog');
  await dialog.getByLabel('الاسم الجديد', { exact: true }).fill(promotedName);
  await dialog.getByLabel('المرحلة الجديدة', { exact: true }).fill('بعد الاستمرار');
  await dialog.getByLabel('الفصل الدراسي', { exact: true }).fill('الفصل الأول 2027');
  await dialog.getByLabel('السبب (اختياري)', { exact: true }).fill(`ترقية اختبار ${stamp}`);
  await capture('class-promotion-filled');
  await dialog.getByRole('button', { name: 'ترقية الصف', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText(`تم ترقية الصف «${sourceName}» للفصل الفصل الأول 2027`, { exact: true }).waitFor();
  const classes = await api(`/schools/${fixture.schoolId}/classes?page=1&pageSize=100`);
  const promoted = classes.items.find((item) => item.id === source.id);
  assert.equal(promoted.name, promotedName);
  assert.equal(promoted.previousName, sourceName);
  assert.equal(promoted.academicPeriod, 'الفصل الأول 2027');
  record('class promotion persists history and academic period');

  await page.getByRole('checkbox', { name: 'تحديد طالب استيراد ثانٍ', exact: true }).check();
  await page.getByRole('button', { name: 'ترقية طلاب', exact: true }).click();
  dialog = page.getByRole('dialog');
  await choose(dialog, 'الصف الهدف', targetName);
  await dialog.getByLabel('الفصل الدراسي', { exact: true }).fill('الفصل الثاني 2027');
  await dialog.getByLabel('السبب (اختياري)', { exact: true }).fill(`ترقية طالب اختبار ${stamp}`);
  await capture('student-promotion-filled');
  await dialog.getByRole('button', { name: 'ترقية', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await page.getByText('تم ترقية 1 طالب إلى الصف المحدد للفصل الفصل الثاني 2027', { exact: true }).waitFor();
  members = await api(`/schools/${fixture.schoolId}/members?page=1&pageSize=100`);
  const promotedStudent = members.items.find((item) => item.user.email.toLowerCase() === secondEmail);
  assert.equal(promotedStudent.classGroup?.id, target.id);
  assert.equal(promotedStudent.academicPeriod, 'الفصل الثاني 2027');
  record('student promotion persists target class and period across filtered class pages');

  assert.deepEqual(errors, []);
  record('no uncaught browser errors during import and promotions');
}

main()
  .catch((error) => {
    errors.push(error.stack || error.message);
    console.error(error.stack || error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    fs.mkdirSync(output, { recursive: true });
    if (page && process.exitCode) {
      try { await page.screenshot({ path: path.join(output, 'import-promotion-failure.png'), fullPage: true }); } catch { /* already closed */ }
    }
    fs.writeFileSync(path.join(output, 'import-promotion-results.json'), JSON.stringify({ run: stamp, results, errors }, null, 2));
    if (browser) await browser.close();
    console.log(`${results.length} focused member checks passed; ${errors.length} errors.`);
  });
