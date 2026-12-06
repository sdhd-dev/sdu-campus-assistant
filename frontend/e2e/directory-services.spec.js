import { test, expect } from '@playwright/test';
// Synthetic records cover long names and addresses, multiple offices and missing data.
const office = (id, code, block, floor) => ({ id, source_room: code, room: { id, code, block, floor }, map_available: true, faculty: { code: `BLOCK_${block}`, name: `Block ${block}` }, position: 'Associate Professor' });
const people = [
  { id: 1, type: 'person', name: 'Alexandra Longfamilyname Teaching Fixture', role: 'TEACHER', offices: [office(71, 'I308', 'I', 3), office(72, 'F107', 'F', 1)], contacts: [
    { label: 'University email', value: 'alexandra.longfamilyname.teaching.fixture@example.invalid', source: 'people/fixture; PM DB.xlsx' }, { label: 'Email', value: 'a.fixture@example.invalid' }] },
  { id: 2, type: 'person', name: 'Contact Unavailable Fixture', role: 'STAFF', offices: [], contacts: [] },
];
const services = [
  { id: 11, type: 'place', code: 'student-service-center', name: 'Student Service Center', aliases: ['SSC'], room_code: 'D109', location: 'Room D109, Block D', map_available: true, block: { code: 'D' }, floor: 1,
    photo: '/campus/places/student-service-center.png', photo_alt: 'Service entrance', description: 'Student services in Block D.', contacts: [{ label: 'Email', value: 'ssc@example.invalid' }, { label: 'Phone', value: '+7 727 123 45 67' }],
    weekly_hours: { MON: { opens: '09:00', closes: '18:00' }, SAT: { opens: '09:00', closes: '13:00' }, SUN: { closed: true } }, service_staff: [{ name: 'Service Contact Fixture', role: 'Service specialist' }] },
  { id: 12, type: 'place', code: 'advising-desk', name: 'Advising Desk', location: 'Opposite Student Service Center D109', room_code: null, block: null, floor: null, map_available: false,
    document_collection_hours: '13:00–15:00', schedule_note: 'Availability from 13:00 to 13:30 requires clarification.', contacts: [{ label: 'Email', value: 'advising@example.invalid' }] },
  { id: 13, type: 'place', code: 'international-relations', name: 'International Relations Department', room_code: 'E109', location: 'Room E109, Block E', map_available: true, block: { code: 'E' }, floor: 1, contacts: [{ label: 'Email', value: 'iro@example.invalid' }] },
  { id: 14, type: 'place', code: 'medical-center', name: 'Medical Center — CK-MED', room_code: 'G109', location: 'Room G109, Block G', map_available: true, block: { code: 'G' }, floor: 1, contacts: [{ label: 'Email', value: 'medical@example.invalid' }] },
].map(place => ({ is_service: true, opening_hours: '09:00–18:00', working_days: 'Monday–Friday', lunch_break: '12:30–13:30', details: [], map: { block_code: place.block?.code }, ...place }));
async function fixture(page, { failServices = false } = {}) {
  let first = failServices;
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    let data = {}, status = 200;
    if (path.endsWith('/me/')) data = { email: 'viewer@example.invalid', csrf_token: 'fixture' };
    if (path.endsWith('/catalog/')) data = { barrels: [], places: [], quick_places: [] };
    if (path.endsWith('/blocks/')) data = { blocks: [] };
    if (path.endsWith('/navigation/')) data = { rooms: [], directions_preference: 'BRIEF' };
    if (path.endsWith('/photos/')) data = { photos: [] };
    if (path.endsWith('/search/')) {
      const query = url.searchParams.get('q'), filtered = !!url.searchParams.get('faculty'), later = url.searchParams.get('page') === '2';
      data = { count: query && query !== 'Nobody' ? filtered ? 1 : 3 : 0, page: later ? 2 : 1, next_page: query && query !== 'Nobody' && !filtered && !later ? 2 : null,
        results: query && query !== 'Nobody' ? filtered ? [people[0]] : later ? [{ ...people[1], id: 3, name: 'Next Page Fixture' }] : people : [], faculties: [{ code: 'BLOCK_I', name: 'Block I' }] };
    }
    if (path.endsWith('/services/')) {
      if (first) { first = false; status = 503; data = {}; }
      else data = url.searchParams.has('slug') ? services.find(p => p.code === url.searchParams.get('slug')) : { services };
    }
    if (path.endsWith('/location/')) data = url.searchParams.get('type') === 'place' ? services.find(p => p.id === Number(url.searchParams.get('id'))) : { id: 71, type: 'room', code: 'I308', floor: 3, kind: 'STAFF_OFFICE', block: { code: 'I' }, map: { block_code: 'I', entrance_code: 'MAIN' }, people: [] };
    await route.fulfill({ status, json: data });
  });
}
async function checkLayout(page, cards) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  for (const link of await page.locator('.directory-action, .contact-row a').all()) if (await link.isVisible()) expect((await link.boundingBox()).height).toBeGreaterThanOrEqual(44);
  if (cards) {
    const a = await cards.nth(0).boundingBox(), b = await cards.nth(1).boundingBox();
    if (page.viewportSize().width <= 760) expect(b.y).toBeGreaterThan(a.y); else expect(b.y).toBe(a.y);
  }
}
test('staff cards retain emails, offices, filters, pagination and navigation', async ({ page }) => {
  await fixture(page); await page.goto('/#directory');
  await expect(page.getByRole('heading', { name: 'Who are you looking for?' })).toBeVisible();
  await page.getByRole('searchbox', { name: 'Staff name' }).fill('Fixture');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  const person = page.getByRole('article', { name: people[0].name, exact: true }); await expect(person).toBeVisible();
  await expect(person.locator('a[href^="mailto:"]')).toHaveCount(2);
  await expect(person.locator('a[href^="mailto:"]').first()).toHaveAttribute('href', `mailto:${people[0].contacts[0].value}`);
  await expect(person.getByRole('link', { name: 'Show on map', exact: true })).toHaveCount(2);
  for (const text of ['people/', 'PM DB.xlsx', 'BLOCK_I']) await expect(person).not.toContainText(text);
  await expect(page.getByRole('article', { name: people[1].name })).toContainText('Contact details unavailable.');
  await checkLayout(page, page.locator('.directory-results > li'));
  await page.screenshot({ path: `.local/playwright/directory-cards-${page.viewportSize().width}.png`, fullPage: true });
  await page.getByRole('link', { name: 'Next →', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Next Page Fixture' })).toBeVisible();
  await page.getByLabel('Staff group', { exact: true }).selectOption('BLOCK_I');
  await expect(page).toHaveURL(/q=Fixture&page=1&faculty=BLOCK_I/); await expect(page.locator('.person-card')).toHaveCount(1);
  await page.reload(); await expect(page.getByLabel('Staff group', { exact: true })).toHaveValue('BLOCK_I');
  await person.getByRole('link', { name: 'Directions', exact: true }).first().click();
  await expect(page).toHaveURL(/type=room&id=71&navigate=1/); await expect(page.locator('.sdu-route-details')).toContainText('Main entrance → Block I');
  await page.goto('/#directory?q=Nobody'); await expect(page.getByText('No staff found.', { exact: false })).toBeVisible();
  await page.getByRole('link', { name: 'Clear search', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Who are you looking for?' })).toBeVisible();
});
test('service cards preserve search, schedule, contacts, photos and map actions', async ({ page }) => {
  await fixture(page); await page.goto('/#services');
  const cards = page.locator('.service-grid > li'); await expect(cards).toHaveCount(4);
  await expect(cards.first()).toContainText('12:30–13:30'); await checkLayout(page, cards);
  await page.screenshot({ path: `.local/playwright/service-cards-${page.viewportSize().width}.png`, fullPage: true });
  await page.getByRole('searchbox', { name: 'Service name or office number' }).fill('SSC');
  await page.getByRole('button', { name: 'Search', exact: true }).click(); await expect(cards).toHaveCount(1);
  await cards.first().getByRole('link', { name: 'View details', exact: true }).click(); await expect(page).toHaveURL(/slug=student-service-center&q=SSC/);
  const service = page.getByRole('article', { name: 'Student Service Center', exact: true });
  await expect(service.getByRole('link', { name: 'ssc@example.invalid' })).toHaveAttribute('href', 'mailto:ssc@example.invalid');
  await expect(service.getByRole('link', { name: '+7 727 123 45 67' })).toHaveAttribute('href', 'tel:+77271234567');
  await expect(service.getByText('Service Contact Fixture', { exact: true })).toBeVisible();
  await service.locator('.service-weekly summary').click();
  await expect(service.locator('.service-facts').last()).toContainText('09:00–13:00'); await expect(service.locator('.service-facts').last()).toContainText('SundayClosed');
  await service.locator('.service-photos > summary').click();
  await service.getByRole('button', { name: 'Open full photo of Student Service Center', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Full photo of Student Service Center' })).toBeVisible();
  await page.keyboard.press('Escape'); await expect(page.getByRole('dialog')).toBeHidden(); await checkLayout(page);
  await page.screenshot({ path: `.local/playwright/service-detail-${page.viewportSize().width}.png`, fullPage: true });
  await page.getByRole('link', { name: '← All services', exact: true }).click(); await expect(page).toHaveURL(/#services\?q=SSC$/); await expect(cards).toHaveCount(1);
  await page.getByRole('link', { name: 'Clear search', exact: true }).click(); await expect(cards).toHaveCount(4);
  await page.getByRole('article', { name: 'Advising Desk', exact: true }).getByRole('link', { name: 'View details', exact: true }).click();
  await expect(page.getByText('13:00–15:00', { exact: true })).toBeVisible(); await expect(page.getByText('Availability from 13:00 to 13:30 requires clarification.', { exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Directions', exact: true })).toHaveCount(0); await expect(page.getByText('Map location unavailable.', { exact: true })).toBeVisible();
  await page.goto('/#services?slug=student-service-center'); await page.getByRole('link', { name: 'Directions', exact: true }).click();
  await expect(page.locator('.sdu-route-details')).toContainText('Main entrance → Block D');
});
test('services retry failed requests and show an empty search honestly', async ({ page }) => {
  await fixture(page, { failServices: true }); await page.goto('/#services'); await expect(page.getByRole('alert')).toContainText('Services unavailable.');
  await page.getByRole('button', { name: 'Retry services', exact: true }).click(); await expect(page.locator('.service-grid > li')).toHaveCount(4);
  await page.getByRole('searchbox').fill('Unlisted service fixture'); await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(page.getByText('No services found.', { exact: false })).toBeVisible(); await expect(page.locator('.service-grid > li')).toHaveCount(0);
});
