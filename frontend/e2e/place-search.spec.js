import { test, expect } from '@playwright/test';
const room = (id, code, floor) => ({ id, code, type: 'room', name: `Room ${code}`, kind: 'CLASSROOM', floor, block: { code: code[0], faculty_name: 'Fixture Faculty' }, entrance: { code: 'MAIN', description: '' }, description: 'A classroom for lectures and group work.' });
const lab = { id: 300, type: 'place', category: 'LABORATORY', name: 'Computational Systems and Interdisciplinary Research Laboratory Fixture', location: 'Room I104, Block I', room_code: 'I104', block: { code: 'I' }, floor: 1,
  map_available: true, description: 'A laboratory for practical classes and research.', details: ['Practical classes', 'Research'], contacts: [{ label: 'Email', value: 'laboratory.fixture@example.invalid', source: 'people/fixture; PM DB.xlsx' }],
  photo: '/campus/places/student-service-center.png', photo_alt: 'Fixture photograph', service_staff: [{ name: 'Research Contact Fixture', role: 'Laboratory contact' }], entrance: { code: 'I', description: '' } };
const items = [
  { ...room(71, 'F107', 1), people: [{ id: 5, name: 'Teaching Fixture', source_room: 'F107', faculty: { code: 'BLOCK_F', name: 'Block F' }, position: 'Lecturer' }] }, lab,
  { id: 301, type: 'place', category: 'LABORATORY', name: 'Unmapped Laboratory Fixture', location: 'Location not recorded', block: null, floor: null, map_available: false, description: 'Laboratory fixture without a map binding.' },
  { id: 4, type: 'block', code: 'F', block: { code: 'F', faculty_name: 'Fixture Faculty' }, entrance: { code: 'MAIN', description: '' } },
  { ...room(75, 'F001', 0), kind: 'UNKNOWN', description: 'Listed in the provisional SDU 3D reconstruction; use and exact location require verification.' },
];
async function fixture(page) {
  let failed = false;
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    let data = {}, status = 200;
    if (path.endsWith('/me/')) data = { email: 'place-viewer@example.invalid', csrf_token: 'fixture' };
    if (path.endsWith('/catalog/')) data = { barrels: [], places: [], quick_places: [] };
    if (path.endsWith('/blocks/')) data = { blocks: [] };
    if (path.endsWith('/photos/')) data = { photos: [] };
    if (path.endsWith('/navigation/')) data = { rooms: [], directions_preference: 'BRIEF' };
    if (path.endsWith('/search/')) {
      const query = url.searchParams.get('q'), pageNumber = Number(url.searchParams.get('page') || 1);
      const staff = url.searchParams.get('faculty') || url.searchParams.get('type') === 'person';
      const empty = !query || query === 'Nobody123';
      const exact = query === 'E204' || query === 'Artificial Intelligence Lab';
      data = { count: empty ? 0 : staff || exact ? 1 : 6, page: pageNumber, next_page: !empty && !staff && !exact && pageNumber === 1 ? 2 : null,
        faculties: [{ code: 'BLOCK_F', name: 'Block F' }], results: empty ? [] : staff ? [{ id: 9, type: 'person', name: 'Teaching Fixture', role: 'TEACHER', offices: [], contacts: [] }]
          : exact ? [{ ...(query === 'E204' ? room(204, 'E204', 2) : { ...lab, name: 'Artificial Intelligence Lab' }), exact_match: true }]
          : pageNumber === 2 ? [room(204, 'E204', 2)] : items };
      if (query === 'fail' && !failed) { failed = true; status = 503; data = {}; }
    }
    if (path.endsWith('/location/')) data = url.searchParams.get('type') === 'place' ? { ...lab, map: { block_code: 'I', element: 'block:I' } }
      : { ...(url.searchParams.get('id') === '204' ? room(204, 'E204', 2) : room(71, 'F107', 1)), map: { block_code: url.searchParams.get('id') === '204' ? 'E' : 'F', entrance_code: 'MAIN' } };
    await route.fulfill({ status, json: data });
  });
}
async function search(page, query) {
  await page.getByRole('searchbox', { name: 'Room, block, place or staff name' }).fill(query);
  await page.getByRole('button', { name: 'Search', exact: true }).click();
}
async function noOverflow(page) { expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true); }

test('place search presents rooms, labs and unknowns with accessible cards and photos', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await fixture(page); await page.goto('/#search');
  await expect(page.getByRole('heading', { name: 'Find a place', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Where do you want to go?' })).toBeVisible();
  await expect(page.getByLabel('Staff group', { exact: true })).toBeHidden();
  await noOverflow(page); await page.screenshot({ path: `.local/playwright/place-search-start-${page.viewportSize().width}.png`, fullPage: true });
  await search(page, 'Campus'); await expect(page.locator('.place-results > li')).toHaveCount(5);
  const cards = page.locator('.place-results > li'), a = await cards.nth(0).boundingBox(), b = await cards.nth(1).boundingBox();
  if (page.viewportSize().width <= 760) expect(b.y).toBeGreaterThan(a.y); else expect(b.y).toBe(a.y);
  const classroom = page.getByRole('article', { name: 'Room F107', exact: true });
  await expect(classroom.locator('.place-result-facts')).toContainText('Floor1');
  await classroom.locator('.place-result-extra > summary').click(); await expect(classroom).toContainText('Teaching Fixture');
  const laboratory = page.getByRole('article', { name: lab.name, exact: true });
  await expect(laboratory.locator('.place-result-kind')).toHaveText('Laboratory');
  await expect(laboratory.getByRole('link', { name: 'laboratory.fixture@example.invalid' })).toHaveAttribute('href', 'mailto:laboratory.fixture@example.invalid');
  for (const text of ['people/', 'PM DB.xlsx', 'BLOCK_F', 'Listed in the provisional']) await expect(page.locator('.place-results')).not.toContainText(text);
  await expect(page.getByRole('article', { name: 'Room F001', exact: true })).toContainText('Basement');
  const unknown = page.getByRole('article', { name: 'Unmapped Laboratory Fixture', exact: true });
  await expect(unknown.locator('.place-result-facts')).toContainText('FloorNot recorded');
  await expect(unknown.getByRole('link', { name: 'Directions', exact: true })).toHaveCount(0);
  await expect(unknown).toContainText('Map location unavailable.');
  await noOverflow(page);
  for (const link of await page.locator('.place-result-actions a').all()) expect((await link.boundingBox()).height).toBeGreaterThanOrEqual(44);
  await page.screenshot({ path: `.local/playwright/place-search-results-${page.viewportSize().width}.png`, fullPage: true });
  await laboratory.locator('summary').filter({ hasText: 'Photos' }).click();
  await laboratory.getByRole('button', { name: `Open full photo of ${lab.name}`, exact: true }).click();
  await expect(page.getByRole('dialog')).toBeVisible(); await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toBeHidden();
  await classroom.getByRole('link', { name: 'Directions', exact: true }).click();
  await expect(page).toHaveURL(/type=room&id=71&navigate=1/);
  await expect(page.locator('.map-active-route')).toContainText('Main entrance → Block F');
  await expect.poll(async () => (await page.locator('#campus-map-view').boundingBox())?.y ?? Infinity).toBeLessThan(40);
  expect(errors).toEqual([]);
});

test('place search retains query, pagination and optional staff filters across refresh', async ({ page }) => {
  await fixture(page); await page.goto('/#search?q=Campus&page=1');
  await page.getByRole('link', { name: 'Next →', exact: true }).click();
  await expect(page).toHaveURL(/q=Campus&page=2/); await expect(page.getByRole('heading', { name: 'Room E204' })).toBeVisible();
  await page.reload(); await expect(page.getByRole('searchbox')).toHaveValue('Campus'); await expect(page.getByText('Page 2', { exact: true })).toBeVisible();
  await page.locator('.place-staff-filter > summary').click();
  await page.getByLabel('Staff group', { exact: true }).selectOption('BLOCK_F');
  await expect(page).toHaveURL(/q=Campus&page=1&faculty=BLOCK_F/); await expect(page.getByRole('heading', { name: 'Teaching Fixture' })).toBeVisible();
  await page.reload(); await expect(page.getByLabel('Staff group', { exact: true })).toHaveValue('BLOCK_F');
  await page.getByRole('link', { name: 'Clear search', exact: true }).click(); await expect(page.getByRole('heading', { name: 'Where do you want to go?' })).toBeVisible();
  await page.getByRole('searchbox').fill('Teaching Fixture');
  await expect(page.getByRole('link', { name: 'Looking for a teacher?' })).toHaveAttribute('href', /directory\?q=Teaching\+Fixture/);
  await noOverflow(page);
});

test('place search handles no matches, retries and exact room or laboratory navigation', async ({ page }) => {
  await fixture(page); await page.goto('/#search?q=Nobody123');
  await expect(page.getByRole('heading', { name: 'No places found' })).toBeVisible(); await expect(page.locator('.place-results > li')).toHaveCount(0);
  await search(page, 'fail'); await expect(page.getByRole('alert')).toContainText('Search unavailable.');
  await page.getByRole('button', { name: 'Retry search', exact: true }).click(); await expect(page.locator('.place-results > li')).toHaveCount(5);
  await page.goto('/#search'); await page.getByRole('link', { name: 'E204', exact: true }).click();
  await expect(page).toHaveURL(/#\/map\?type=room&id=204/); await expect(page.getByRole('complementary', { name: 'Selected location' })).toContainText('E204');
  await page.goto('/#search'); await page.getByRole('link', { name: 'Artificial Intelligence Lab', exact: true }).click();
  await expect(page).toHaveURL(/#\/map\?type=place&id=300/);
});
