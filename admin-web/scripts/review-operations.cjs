/* Visual review of actual operations screens on the isolated local fixture app.
 * ALIF_PLAYWRIGHT_MODULE: external Playwright module (no app dependency).
 * UI_REVIEW_FIXTURE_FILE: local JSON with owner/password/schoolId from setup.
 * UI_REVIEW_PHASE: before or after.
 * This visual pass does not submit forms.
 */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { chromium } = require(process.env.ALIF_PLAYWRIGHT_MODULE || 'playwright');
const fixture = JSON.parse(fs.readFileSync(process.env.UI_REVIEW_FIXTURE_FILE, 'utf8'));
const baseURL = process.env.UI_REVIEW_BASE_URL || 'http://localhost:5180';
const output = path.resolve(`screenshots/admin-operations-review/${process.env.UI_REVIEW_PHASE || 'after'}`);
const results = [];
const errors = [];
async function main() {
  assert.equal(new URL(baseURL).hostname, 'localhost', 'Use an isolated local app');
  const browser = await chromium.launch({ channel: 'msedge' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  page.on('pageerror', error => errors.push(error.message));
  fs.mkdirSync(output, { recursive: true });
  async function capture(name) {
    await page.waitForTimeout(350);
    await page.evaluate(() => document.fonts.ready.then(() => true));
    for (const width of [1440, 1024, 390, 320]) {
      await page.setViewportSize({ width, height: width < 500 ? 844 : 1000 });
      await page.screenshot({ path: path.join(output, `${width}-${name}.png`), animations: 'disabled' });
      const dimensions = await page.evaluate(() => ({ width: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth }));
      assert.ok(dimensions.scroll <= dimensions.width, `${name} overflow at ${width}`);
      results.push({ name, ...dimensions });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  async function close() {
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
  }
  async function dialog(button, name) {
    await button.click();
    await page.getByRole('dialog').waitFor();
    await capture(name);
    await close();
  }
  try {
    await page.goto(baseURL);
    await page.locator('input[type=email]').fill(fixture.owner);
    await page.locator('input[type=password]').fill(fixture.password);
    await page.getByRole('button', { name: 'دخول', exact: true }).click();
    await page.locator('.app-header').waitFor();
    await page.getByRole('navigation').getByRole('button', { name: 'المدارس', exact: true }).click();
    await page.locator('main').getByRole('button', { name: 'مدرسة اختبار العمليات', exact: true }).click();
    await page.getByRole('tab', { name: 'الطلاب والصفوف', exact: true }).click();
    await page.locator('main').getByRole('button', { name: 'طالب الاختبار الأول', exact: true }).waitFor();
    await capture('members');
    await dialog(page.getByRole('button', { name: 'صف جديد', exact: true }), 'class-create');
    await dialog(page.getByRole('button', { name: 'تعديل الصف التجريبي', exact: true }), 'class-edit');
    await dialog(page.getByRole('button', { name: 'ترقية الصف التجريبي', exact: true }), 'class-promotion');
    await dialog(page.getByRole('button', { name: 'عضو جديد', exact: true }), 'member-create');
    await dialog(page.getByRole('button', { name: 'استيراد CSV', exact: true }), 'member-import');
    await page.getByRole('checkbox', { name: 'تحديد طالب الاختبار الأول', exact: true }).check();
    await dialog(page.getByRole('button', { name: /عمليات جماعية/ }).first(), 'member-bulk');
    await dialog(page.getByRole('button', { name: 'ترقية طلاب', exact: true }), 'member-promotion');
    await page.getByRole('tab', { name: 'اللقاءات والنشاط', exact: true }).click();
    await page.locator('main').getByText('سجل النشاط', { exact: true }).waitFor();
    await page.locator('main').getByText('تسجيل دخول', { exact: true }).first().waitFor();
    assert.equal(await page.locator('main').getByText(/USER_LOGGED_IN/).count(), 0, 'Raw audit action leaked into the school timeline');
    await capture('school-activity');
    await page.getByRole('tab', { name: 'المجموعات التدريبية', exact: true }).click();
    await page.getByRole('button', { name: 'مجموعة جديدة', exact: true }).waitFor();
    await capture('runs');
    await dialog(page.getByRole('button', { name: 'مجموعة جديدة', exact: true }), 'run-create');
    await dialog(page.locator('main').getByRole('button', { name: 'تفاصيل', exact: true }).first(), 'run-detail');
    await page.getByRole('navigation').getByRole('button', { name: 'الفوترة والتراخيص', exact: true }).click();
    await page.locator('main').getByRole('button', { name: 'تفاصيل', exact: true }).first().waitFor();
    await capture('billing');
    await dialog(page.getByRole('button', { name: 'عرض اشتراك جديد', exact: true }), 'offer-create');
    await dialog(page.locator('main').getByRole('button', { name: 'تفاصيل', exact: true }).first(), 'invoice-detail');
    assert.deepEqual(errors, []);
    console.log(`Visual pass: ${results.length} captures; no document overflow or uncaught errors.`);
  } finally {
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ results, errors }, null, 2));
    await browser.close();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
