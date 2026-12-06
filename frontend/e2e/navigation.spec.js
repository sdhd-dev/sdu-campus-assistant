import { test, expect } from '@playwright/test';
import { openNavigation, openSection } from './navigation-helpers.js';
// Browser rendering against deterministic API fixtures. Live API semantics are covered by Django tests.
test('Navigator selection and Campus Tour stay separate at phone and desktop widths', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    let data = {};
    if (url.pathname.endsWith('/me/')) data = { email: 'test@example.com', csrf_token: 'test-token' };
    if (url.pathname.endsWith('/catalog/')) data = { barrels: [], places: [], quick_places: [] };
    if (url.pathname.endsWith('/blocks/')) data = { blocks: [{ code: 'H', faculty_name: 'MDE Faculty' }] };
    if (url.pathname.endsWith('/search/')) data = { count: 2, results: [
      { type: 'place', id: 7, name: 'Red Hall', exact_match: true, map_available: true },
      { type: 'place', id: 8, name: 'Mini Red Hall', exact_match: false, map_available: true },
    ] };
    if (url.pathname.endsWith('/location/')) data = { type: 'place', id: 7, name: 'Red Hall', category: 'AUDITORIUM', floor: null, block: null,
      location: 'Block A', description: 'A large auditorium in Block A.', details: [], map: { block_code: 'A', element: 'block:A' } };
    return route.fulfill({ json: data });
  });
  await page.route('**/campus/3d/index.html?embed=1', route => route.fulfill({ contentType: 'text/html', body: '<html lang="en"><body>Viewer transport fixture</body></html>' }));
  await page.goto('/#home');
  await page.getByRole('searchbox').fill('Red Hall');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Navigator', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Red Hall', exact: true })).toBeVisible();
  await expect(page.locator('[data-block="A"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page).toHaveURL(/type=place&id=7/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const navigation = await openNavigation(page);
  for (const link of await navigation.getByRole('link').all()) {
    const box = await link.boundingBox(); expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);
    if (page.viewportSize().width < 650) expect(box.height).toBeGreaterThanOrEqual(44);
  }
  if (page.viewportSize().width <= 900) await page.getByRole('button', { name: 'Close sections', exact: true }).click();
  if (page.viewportSize().width < 650) {
    const map = await page.locator('.map-scroll').boundingBox();
    const detail = await page.getByRole('complementary', { name: 'Selected location' }).boundingBox();
    expect(detail.y).toBeGreaterThan(map.y);
  }
  await page.screenshot({ path: `.local/playwright/navigator-${page.viewportSize().width}.png`, fullPage: true });
  await openSection(page, 'Campus Tour');
  await expect(page.getByRole('heading', { name: 'Campus Tour', exact: true })).toBeVisible();
  await expect(page.getByTitle('Interactive SDU campus 3D model')).toBeVisible();
  await expect(page.getByText('This feature is planned and is not available yet.')).toHaveCount(0);
  expect(errors).toEqual([]);
});
