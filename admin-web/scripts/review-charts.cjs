/* Visual and behavioral review of report/profile charts on isolated local data. */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.ALIF_PLAYWRIGHT_MODULE || 'playwright');
const fixture = JSON.parse(fs.readFileSync(process.env.UI_REVIEW_FIXTURE_FILE, 'utf8'));
const baseURL = process.env.UI_REVIEW_BASE_URL || 'http://localhost:5181';
const output = path.resolve('screenshots/admin-charts-review');
const reports = [
  ['students', 'نطاقات إنجاز الطلاب', [1440, 1024, 390, 320]],
  ['schools', 'المقارنة المالية', [1440, 390]],
  ['classes', 'الطلاب النشطون حسب الصف', [1440, 390]],
  ['courses', 'متوسط الإنجاز حسب الدورة', [1440, 390]],
  ['instructors', 'اللقاءات حسب المحاضر', [1440, 390]],
  ['sessions', 'حالة اللقاءات', [1440, 1024, 390, 320]],
  ['activities', 'حالة المحاولات', [1440, 1024, 390, 320]],
  ['groups', 'حالة المجموعات', [1440, 390]],
  ['financial', 'الفوترة والتحصيل', [1440, 1024, 390, 320]],
  ['licensing', 'حالة التراخيص', [1440, 390]],
];
const results = [];
const errors = [];
let browser;
let page;

async function capture(name, widths, anchor) {
  await page.evaluate(() => document.fonts.ready.then(() => true));
  for (const width of widths) {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 1000 });
    if (anchor) await page.getByText(anchor, { exact: true }).evaluate((element) => element.scrollIntoView({ block: 'start' }));
    await page.screenshot({ path: path.join(output, `${width}-${name}.png`), animations: 'disabled' });
    const dimensions = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
    assert.ok(dimensions.scroll <= dimensions.width, `${name} overflow at ${width}`);
    results.push({ name, ...dimensions });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  const text = await page.locator('main').innerText();
  assert.ok(!/NaN|Infinity/.test(text), `${name} rendered an invalid number`);
}

async function captureCard(name, widths, title) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: width < 500 ? 844 : 1000 });
    const card = page.locator('[data-slot=card]').filter({ has: page.getByText(title, { exact: true }) });
    await card.screenshot({ path: path.join(output, `${width}-${name}.png`), animations: 'disabled' });
    const dimensions = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
    assert.ok(dimensions.scroll <= dimensions.width, `${name} overflow at ${width}`);
    results.push({ name, ...dimensions });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
}

async function main() {
  assert.equal(new URL(baseURL).hostname, 'localhost');
  fs.mkdirSync(output, { recursive: true });
  browser = await chromium.launch({ channel: 'msedge' });
  page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  let studentSummaryRequests = 0;
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('response', (response) => {
    if (response.url().includes('/reports/students/summary')) studentSummaryRequests += 1;
    if (response.status() >= 400) errors.push(`${response.status()} ${response.url()}`);
  });
  await page.goto(baseURL);
  await page.locator('input[type=email]').fill(fixture.owner);
  await page.locator('input[type=password]').fill(fixture.password);
  await page.getByRole('button', { name: 'دخول', exact: true }).click();
  await page.locator('.app-header').waitFor();
  await page.getByRole('navigation').getByRole('button', { name: 'التقارير', exact: true }).click();
  await page.getByText('نطاقات إنجاز الطلاب', { exact: true }).waitFor();

  for (const [kind, title, widths] of reports) {
    await page.getByRole('combobox', { name: 'نوع التقرير', exact: true }).selectOption(kind);
    await page.getByText(title, { exact: true }).waitFor();
    assert.ok(await page.locator('main figure').count() >= 2, `${kind} did not render its charts`);
    await capture(`report-${kind}`, widths, title);
    if (kind === 'students') {
      const before = studentSummaryRequests;
      const tableResponse = page.waitForResponse((response) => {
        const url = new URL(response.url());
        return url.pathname.endsWith('/reports/students') && response.status() === 200;
      });
      await page.getByLabel('عدد الصفوف في الصفحة', { exact: true }).selectOption('20');
      await tableResponse;
      assert.equal(studentSummaryRequests, before, 'Table pagination refetched the chart summary');
      results.push({ name: 'table-page-size-keeps-summary', status: 'passed' });
    }
  }

  // Empty scopes must not leave a stale chart visible.
  await page.getByRole('combobox', { name: 'نوع التقرير', exact: true }).selectOption('students');
  await page.getByText('نطاقات إنجاز الطلاب', { exact: true }).waitFor();
  await page.getByLabel('من تاريخ', { exact: true }).fill('2030-01-01');
  await page.getByText('لا توجد بيانات في النطاق المحدد', { exact: true }).waitFor();
  assert.equal(await page.getByText('الملخص البصري', { exact: true }).count(), 0);
  await capture('report-empty', [1440, 390]);
  await page.getByLabel('من تاريخ', { exact: true }).fill('');
  await page.getByText('نطاقات إنجاز الطلاب', { exact: true }).waitFor();

  // Student 360 progress comparison from the complete profile payload.
  await page.getByRole('navigation').getByRole('button', { name: 'المدارس', exact: true }).click();
  await page.locator('main').getByRole('button', { name: 'مدرسة اختبار العمليات', exact: true }).click();
  await page.getByRole('tab', { name: 'الطلاب والصفوف', exact: true }).click();
  const memberSection = page.locator('section.page-section').filter({ has: page.getByRole('heading', { name: 'الطلاب', exact: true }) });
  await memberSection.getByLabel('عدد الصفوف في الصفحة', { exact: true }).selectOption('100');
  await page.locator('main').getByRole('button', { name: 'طالب الاختبار الأول', exact: true }).waitFor();
  await page.locator('main').getByRole('button', { name: 'طالب الاختبار الأول', exact: true }).click();
  await page.getByRole('tab', { name: 'الدورات والتقدّم', exact: true }).click();
  await page.getByText('مقارنة نسب الإنجاز الحالية بين دورات الطالب من كامل ملفه، وليست اتجاهاً زمنياً.', { exact: true }).waitFor();
  await capture('student-progress', [1440, 1024, 390, 320], 'الدورات والوصول');

  // Instructor 360 course workload and attendance comparisons.
  await page.getByRole('navigation').getByRole('button', { name: 'المحاضرون', exact: true }).click();
  const instructorRow = page.locator('main').getByRole('row').filter({ hasText: 'المحاضر التجريبي' });
  await instructorRow.getByRole('button', { name: 'ملف 360', exact: true }).click();
  await page.getByText('عدد اللقاءات المرتبطة بكل دورة في كامل ملف المحاضر.', { exact: true }).waitFor();
  await captureCard('instructor-courses', [1440, 1024, 390, 320], 'الدورات المسندة');

  assert.deepEqual(errors, []);
  results.push({ name: 'no-browser-or-api-errors', status: 'passed' });
  console.log(`Chart review passed: ${results.length} assertions/captures.`);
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
      try { await page.screenshot({ path: path.join(output, 'failure.png'), fullPage: true }); } catch { /* closed */ }
    }
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ results, errors }, null, 2));
    if (browser) await browser.close();
  });
