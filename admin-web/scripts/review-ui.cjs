/* Read-only visual smoke review against a running local app and real API.
 * From repo root:
 * node --env-file=server/.env admin-web/scripts/review-ui.cjs
 * Supply ALIF_PLAYWRIGHT_MODULE if Playwright is installed outside this repo.
 * No production dependency or lockfile changes are required.
 */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require(process.env.ALIF_PLAYWRIGHT_MODULE || 'playwright');
const baseURL = process.env.UI_REVIEW_BASE_URL || 'http://localhost:5173';
const output = path.resolve(process.env.UI_REVIEW_OUTPUT || 'screenshots/admin-v2-review/continuation-after');
const widths = [1440, 1024, 390, 320];
const routes = [
  ['overview', 'نظرة عامة'], ['schools', 'المدارس'], ['billing', 'الفوترة والتراخيص'],
  ['announcements', 'الإعلانات'], ['staff', 'فريق المنصة'], ['instructors', 'المحاضرون'],
  ['audit', 'سجل التدقيق'], ['reports', 'التقارير'], ['library', 'مكتبة الدورات'], ['live', 'اللقاءات'],
].filter(([name]) => !process.env.UI_REVIEW_TARGETS || process.env.UI_REVIEW_TARGETS.split(',').includes(name));
const results = [];
const runtimeErrors = [];
const apiErrors = [];

async function main() {
  assert.ok(process.env.PLATFORM_OWNER_EMAIL && process.env.PLATFORM_OWNER_PASSWORD, 'Provide local owner credentials in the environment.');
  const browser = await chromium.launch({ channel: process.env.UI_REVIEW_BROWSER || 'msedge' });
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce' });
  page.on('pageerror', error => runtimeErrors.push(error.message));
  page.on('response', response => {
    if (response.url().includes('/api/v1/') && response.status() >= 400) {
      apiErrors.push({ endpoint: new URL(response.url()).pathname, status: response.status() });
    }
  });
  fs.mkdirSync(output, { recursive: true });

  async function capture(name) {
    await page.waitForFunction(() => !document.querySelector('main [aria-busy="true"]'));
    // One signed-in page is resized in place: no login loops or repeated API
    // fetching per viewport, respecting the server's normal rate limits.
    for (const width of widths) {
      await page.setViewportSize({ width, height: width < 500 ? 844 : 1000 });
      if (name === 'course-authoring') await page.locator('#course-authoring').scrollIntoViewIfNeeded();
      await page.evaluate(() => document.fonts.ready.then(() => true));
      await page.screenshot({ path: path.join(output, `${width}-${name}.png`), animations: 'disabled' });
      const metrics = await page.evaluate(() => ({
        width: document.documentElement.clientWidth,
        scrollWidth: document.documentElement.scrollWidth,
        direction: getComputedStyle(document.documentElement).direction,
        fontFamily: getComputedStyle(document.body).fontFamily,
        primary: getComputedStyle(document.documentElement).getPropertyValue('--primary').trim(),
      }));
      results.push({ name, ...metrics });
      assert.ok(metrics.scrollWidth <= metrics.width, `${name} overflows at ${width}`);
      assert.equal(metrics.direction, 'rtl');
      assert.ok(metrics.fontFamily.startsWith('Tajarib'));
      assert.equal(metrics.primary.toLowerCase(), '#4338f2');
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
  async function navigate(label) {
    await page.getByRole('navigation', { name: 'القائمة الرئيسية' })
      .getByRole('button', { name: label, exact: true }).click();
    await page.locator('main').getByRole('heading', { level: 1 }).waitFor();
    await page.waitForTimeout(700); // settle real responses before screenshots
  }
  try {
    await page.goto(baseURL);
    await page.locator('input[type=email]').waitFor();
    await capture('login');
    await page.locator('input[type=email]').fill(process.env.PLATFORM_OWNER_EMAIL);
    await page.locator('input[type=password]').fill(process.env.PLATFORM_OWNER_PASSWORD);
    await page.getByRole('button', { name: 'دخول', exact: true }).click();
    await page.locator('.app-header').waitFor();
    const sidebar = page.locator('aside');
    const footer = sidebar.locator('[data-slot="sidebar-footer"]');
    const sidebarBox = await sidebar.boundingBox();
    const footerBox = await footer.boundingBox();
    assert.ok(Math.abs(sidebarBox.y + sidebarBox.height - footerBox.y - footerBox.height) < 2, 'Collapse control belongs at the bottom of the sidebar');
    for (const [name, label] of routes) {
      await navigate(label);
      assert.equal(await page.locator('aside nav > [data-slot="badge"]').count(), 0, 'Sidebar must not repeat the header role badge');
      if (name === 'overview') {
        const padding = await page.locator('main').getByRole('button', { name: 'عرض الدورات', exact: true }).evaluate(el => ({
          start: parseFloat(getComputedStyle(el).paddingInlineStart),
          end: parseFloat(getComputedStyle(el).paddingInlineEnd),
          block: parseFloat(getComputedStyle(el).paddingBlockStart),
        }));
        assert.ok(padding.start >= 12 && padding.end >= 12 && padding.block >= 8, 'Widget links need inset padding on both sides');
      }
      await capture(name);
      if (name === 'schools') {
        const create = page.locator('main').getByRole('button', { name: 'مدرسة جديدة', exact: true }).first();
        await create.click();
        await page.getByRole('dialog').waitFor();
        const input = page.getByRole('dialog').getByRole('textbox', { name: 'اسم المدرسة', exact: true });
        await input.fill('اختبار لا يتم حفظه');
        const style = await input.evaluate(el => ({
          border: getComputedStyle(el).borderTopWidth,
          label: document.querySelector(`label[for="${el.id}"]`)?.textContent,
        }));
        assert.equal(style.border, '0px', 'Integrated input must not have a second outline');
        assert.ok(style.label, 'A persistent associated label is required');
        for (let index = 0; index < 12; index++) {
          await page.keyboard.press('Tab');
          assert.ok(await page.getByRole('dialog').evaluate(el => el.contains(document.activeElement)), 'Tab must stay inside the modal');
        }
        await capture('school-create');
        await page.keyboard.press('Escape');
        await page.getByRole('dialog').waitFor({ state: 'hidden' });
        assert.ok(await create.evaluate(el => el === document.activeElement), 'Dialog must return focus to its opener');
        const school = page.locator('main').getByRole('button', { name: 'إدارة المدرسة', exact: true }).first();
        if (await school.count()) {
          await school.click();
          await page.getByRole('tab', { name: 'نظرة عامة', exact: true }).waitFor();
          await page.getByRole('tab', { name: 'نظرة عامة', exact: true }).click();
          const tabsRoot = page.locator('[data-slot="tabs"]').first();
          assert.equal(await tabsRoot.getAttribute('dir'), 'rtl', 'Radix tabs must receive RTL, not only CSS direction');
          const firstTab = page.getByRole('tab', { name: 'نظرة عامة', exact: true });
          const secondTab = page.getByRole('tab', { name: 'الفريق المدرسي', exact: true });
          const firstBox = await firstTab.boundingBox();
          const secondBox = await secondTab.boundingBox();
          assert.ok(firstBox.x > secondBox.x, 'The first tab must be on the right');
          await firstTab.focus();
          await firstTab.press('ArrowLeft');
          assert.ok(await secondTab.evaluate(el => el === document.activeElement), 'ArrowLeft moves forward through RTL tabs');
          await secondTab.press('ArrowRight');
          assert.ok(await firstTab.evaluate(el => el === document.activeElement), 'ArrowRight moves back through RTL tabs');
          await capture('school360');
        }
      }
      if (name === 'reports') {
        const picker = page.locator('main').getByRole('button', { name: 'المدرسة', exact: true });
        await picker.click();
        const search = page.getByRole('combobox', { name: 'ابحث عن مدرسة...' });
        await search.waitFor();
        await search.press('End');
        const active = await search.getAttribute('aria-activedescendant');
        const last = await page.getByRole('listbox').getByRole('option').last().getAttribute('id');
        assert.equal(active, last, 'End selects the final available option');
        await search.press('Escape');
      }
      if (name === 'library') {
        const course = page.locator('main').getByRole('button', { pressed: false }).filter({ has: page.locator('strong') }).first();
        if (await course.count()) {
          await course.click();
          await page.locator('#course-authoring').getByText(/وحدات ·/).waitFor();
          await capture('course-authoring');
        }
      }
    }
    await page.getByRole('button', { name: 'فتح حسابي', exact: true }).click();
    await page.locator('main').getByRole('heading', { level: 1 }).waitFor();
    await capture('account');
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileMenu = page.getByRole('button', { name: 'فتح القائمة الرئيسية', exact: true });
    await mobileMenu.focus();
    await page.keyboard.press('Enter');
    const drawer = page.getByRole('dialog');
    await drawer.waitFor();
    await page.screenshot({ path: path.join(output, '390-navigation.png') });
    await page.keyboard.press('Escape');
    await drawer.waitFor({ state: 'hidden' });
    assert.ok(await mobileMenu.evaluate(el => el === document.activeElement), 'Drawer must return focus');
    await page.setViewportSize({ width: 1440, height: 1000 });
    // Exercise a real transport failure without substituting any fake data.
    await page.route('**/api/v1/schools?*', route => route.abort());
    await navigate('المدارس');
    await page.locator('main').getByRole('alert').waitFor();
    assert.ok(!await page.locator('main').getByText('لا توجد مدارس لعرضها.', { exact: true }).count(), 'Failed requests are not empty results');
    await capture('schools-error');
    await page.unroute('**/api/v1/schools?*');
    await page.locator('main').getByRole('button', { name: 'إعادة المحاولة', exact: true }).click();
    await page.locator('main').getByRole('table').waitFor();
    assert.deepEqual(runtimeErrors, [], 'No uncaught browser errors');
    console.log(JSON.stringify({ screenshots: results.length, checks: results, runtimeErrors, apiErrors }, null, 2));
  } finally {
    fs.writeFileSync(path.join(output, 'results.json'), JSON.stringify({ results, runtimeErrors, apiErrors }, null, 2));
    await browser.close();
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
