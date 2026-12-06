import { test, expect } from '@playwright/test';
import { openProfile } from './navigation-helpers.js';

async function fixtures(page, { anonymous = false, role = 'VISITOR', preference = 'BRIEF' } = {}) {
  const state = { role, preference };
  const rooms = [{ id: 7, code: 'A210', block: 'A', floor: 2 }, { id: 8, code: 'H001', block: 'H', floor: 0 }, { id: 9, code: 'I104', block: 'I', floor: 1 }];
  const lab = { id: 100, type: 'place', code: 'artificial-intelligence-lab', name: 'Artificial Intelligence Lab', category: 'LABORATORY', floor: 1,
    room_code: 'I104', location: 'I104', block: { code: 'I' }, map: { block_code: 'I', element: 'block:I' }, entrance: { code: null }, description: 'Research laboratory (acceptance fixture).', details: [] };
  await page.route('**/api/**', async route => {
    const url = new URL(route.request().url()), path = url.pathname;
    let data = {}, status = 200;
    if (path.endsWith('/me/')) { data = { email: 'acceptance@example.invalid', csrf_token: 'fixture', profile_type: state.role, directions_preference: state.preference }; if (anonymous) status = 401; }
    if (path.endsWith('/register/')) { data = route.request().method() === 'POST' ? { email: 'acceptance@example.invalid' } : { csrf_token: 'fixture', password_requirements: [] }; if (route.request().method() === 'POST') status = 201; }
    if (path.endsWith('/login/')) data = { csrf_token: 'fixture' };
    if (path.endsWith('/profile/')) {
      if (route.request().method() === 'PATCH') {
        const body = route.request().postDataJSON(); state.preference = body.directions_preference || state.preference; state.role = body.profile_type || state.role;
      }
      data = { email: 'acceptance@example.invalid', csrf_token: 'fixture', profile_type: state.role, directions_preference: state.preference,
        verified_affiliation: state.role === 'VISITOR' ? null : state.role, university_email: state.role === 'VISITOR' ? null : 'fixture@sdu.edu.kz',
        verification_available: true, profile_types: ['STUDENT','STAFF','VISITOR'].map(value => ({ value, label: value[0]+value.slice(1).toLowerCase() })) };
    }
    if (path.endsWith('/security/')) data = { email: 'acceptance@example.invalid', csrf_token: 'fixture', google_available: false, google_linked: false, has_password: true,
      two_factor_enabled: false, email_two_factor_enabled: false, email_code_pending: false, recovery_codes_remaining: 0, email_resend_in: 0 };
    if (path.endsWith('/catalog/')) data = { barrels: [], places: [], quick_places: [] };
    if (path.endsWith('/blocks/')) data = { blocks: [] };
    if (path.endsWith('/navigation/')) data = { rooms, directions_preference: state.preference };
    if (path.endsWith('/search/')) data = { count: 0, results: [], faculties: [] };
    if (path.endsWith('/photos/')) data = route.request().method() === 'POST' ? { id: 91, approved: false, detail: 'Photo uploaded. It will appear publicly after administrator approval.' } : { photos: [] };
    if (path.endsWith('/chat/')) data = { status: 'answered', reply: 'Artificial Intelligence Lab, I104 (acceptance fixture).', context: { type: 'place', id: 100 },
      results: [lab], navigation_targets: [{ type: 'place', id: 100, label: lab.name }] };
    if (path.endsWith('/location/')) {
      if (url.searchParams.get('type') === 'place') data = lab;
      else if (url.searchParams.get('type') === 'entrance') data = { id: 3, type: 'entrance', code: 'MAIN', name: 'Main entrance', map: { entrance_code: 'MAIN' } };
      else { const room = rooms.find(r => r.id === Number(url.searchParams.get('id')) || r.code === url.searchParams.get('code')) || rooms[0];
        data = { ...room, type: 'room', block: { code: room.block }, kind: 'STAFF_OFFICE', map: { block_code: room.block }, people: [], entrance: { code: null } }; }
    }
    return route.fulfill({ status, json: data });
  });
  return state;
}

test('US2 registration automatically opens login without signing in', async ({ page }) => {
  await fixtures(page, { anonymous: true }); await page.goto('/#register');
  await page.getByLabel('Email', { exact: true }).fill('acceptance@example.invalid');
  await page.getByLabel('Password', { exact: true }).fill('Acceptance-7x9!');
  await page.getByLabel('Confirm password', { exact: true }).fill('Acceptance-7x9!');
  await page.locator('form button[type=submit]').click();
  await expect(page).toHaveURL(/#login$/);
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByText('Your account is ready. Sign in to continue.')).toBeVisible();
});

test('US4 and US16 role shortcuts and saved detailed preference survive reload', async ({ page }) => {
  const state = await fixtures(page, { role: 'STAFF' }); await page.goto('/#home');
  await expect(page.getByRole('heading', { name: 'Staff workspace' })).toBeVisible();
  await openProfile(page);
  await page.getByLabel('Navigation instructions').selectOption('DETAILED');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect.poll(() => state.preference).toBe('DETAILED');
  await page.reload();
  await expect(page.getByLabel('Navigation instructions')).toHaveValue('DETAILED');
  await page.goto('/#map?type=room&id=7&navigate=1');
  await expect(page.getByText('Saved instruction style:', { exact: false })).toContainText('Detailed');
});

test('US15 new source-listed rooms route to the building without invented door positions', async ({ page }) => {
  await fixtures(page); await page.goto('/#map');
  await page.getByRole('button', { name: 'Directions', exact: true }).click();
  await page.getByRole('combobox', { name: 'Starting room number' }).fill('A210');
  await page.getByRole('combobox', { name: 'Destination room number' }).fill('H001');
  await page.getByRole('button', { name: 'Show route', exact: true }).click();
  await expect(page.locator('.sdu-route-details')).toContainText('A210 → H001');
  await expect(page.locator('.sdu-route-details')).toContainText('path to the room door is not recorded');
  await page.getByRole('combobox', { name: 'Destination room number' }).fill('A999');
  await expect(page.locator('.sdu-route-overlay')).toHaveCount(0);
  await expect(page.getByText('Destination room not found. Try I201.')).toBeVisible();
});

test('search puts the map and description before optional directions', async ({ page }) => {
  await fixtures(page); await page.goto('/#map?type=room&id=7');
  const planner = page.locator('#campus-route-planner');
  const directions = page.getByRole('button', { name: 'Directions', exact: true });
  await expect(page.getByRole('heading', { name: 'A210', exact: true })).toBeVisible();
  await expect(directions).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('combobox', { name: 'Starting room number' })).toBeHidden();
  const map = await page.locator('.map-columns').boundingBox();
  const panel = await planner.boundingBox();
  expect(panel.y).toBeGreaterThanOrEqual(map.y + map.height);
  await page.screenshot({ path: `.local/playwright/map-first-${page.viewportSize().width}.png`, fullPage: true });
  await directions.click();
  await expect(directions).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByRole('combobox', { name: 'Destination room number' })).toHaveValue('A210');
  await page.getByRole('combobox', { name: 'Starting room number' }).fill('H001');
  await page.getByRole('button', { name: 'Show route', exact: true }).click();
  await expect(page.locator('.sdu-route-details')).toContainText('H001 → A210');
  await expect.poll(async () => (await page.locator('#campus-map-view').boundingBox())?.y ?? Infinity).toBeLessThan(40);
  await expect(page.locator('#campus-map-view')).toBeFocused();
  await expect(directions).toHaveAttribute('aria-controls', 'campus-map-view');
  await planner.locator('summary').click();
  await expect(planner).not.toHaveAttribute('open', '');
  await directions.click();
  await expect.poll(async () => (await page.locator('#campus-map-view').boundingBox())?.y ?? Infinity).toBeLessThan(40);
  await expect(planner).not.toHaveAttribute('open', '');
  await page.getByRole('button', { name: 'Edit route', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Starting room number' })).toHaveValue('H001');
  await page.getByRole('button', { name: 'Clear', exact: true }).click();
  await expect(page.locator('.sdu-route-details')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.goto('/#map?type=place&id=100');
  await expect(page.getByRole('heading', { name: 'Artificial Intelligence Lab', exact: true })).toBeVisible();
  await expect(directions).toHaveAttribute('aria-expanded', 'false');
  await directions.click();
  await expect(page.getByRole('combobox', { name: 'Starting point type' })).toHaveValue('entrance');
  await page.getByRole('button', { name: 'Show route', exact: true }).click();
  await expect(page.locator('.sdu-route-details')).toContainText('Main entrance → Block I');
});

test('US19 chat starts navigation with the selected destination and starting point', async ({ page }) => {
  await fixtures(page, { preference: 'DETAILED' }); await page.goto('/#chat');
  await page.getByLabel('Ваш вопрос').fill('Где Artificial Intelligence Lab?');
  await page.getByRole('button', { name: 'Отправить', exact: true }).click();
  await page.getByRole('link', { name: /Построить маршрут: Artificial Intelligence Lab/ }).click();
  await expect(page).toHaveURL(/type=place&id=100&navigate=1/);
  await expect(page.locator('.sdu-route-details')).toContainText('Main entrance → Block I');
  await expect.poll(async () => (await page.locator('#campus-map-view').boundingBox())?.y ?? Infinity).toBeLessThan(40);
  await page.getByRole('combobox', { name: 'Starting location', exact: true }).selectOption('ENTRANCE_G');
  await expect(page.locator('.sdu-route-details')).toContainText('Entrance G → Block I');
  await expect(page.getByText('Saved instruction style:', { exact: false })).toContainText('Detailed');
});

test('US13 a laboratory without 3D geometry focuses its known block', async ({ page }) => {
  test.setTimeout(90000); await fixtures(page);
  await page.addInitScript(() => { window.viewerEvents=[]; addEventListener('message', e => { if(e.data?.source==='sdu-3d-viewer')window.viewerEvents.push(e.data); }); });
  await page.goto('/#tour?type=place&id=100');
  await expect.poll(() => page.evaluate(() => window.viewerEvents.some(e => e.type === 'selected' && e.location?.id === 'I')), { timeout: 60000 }).toBe(true);
  await expect(page.getByText('Showing Block I. Artificial Intelligence Lab is not available in 3D.')).toBeVisible();
  expect(await page.evaluate(() => window.viewerEvents.some(e => e.type === 'unavailable'))).toBe(false);
  await page.screenshot({ path: `.local/playwright/story-laboratory-block-${page.viewportSize().width}.png` });
});

test('US14 entrances show missing photos explicitly and accept moderated uploads', async ({ page }) => {
  await fixtures(page); await page.goto('/#map?type=entrance&code=MAIN');
  const photos = page.getByRole('region', { name: 'Campus photos' });
  await expect(photos.getByText('No published photos for this location.')).toBeVisible();
  await photos.locator('input[type=file]').setInputFiles({ name: 'fixture.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/L9sAAAAASUVORK5CYII=', 'base64') });
  const upload = page.waitForRequest(r => r.url().includes('/photos/') && r.method() === 'POST');
  await photos.getByRole('button', { name: 'Upload photo', exact: true }).click();
  expect((await upload).postDataBuffer().toString()).toMatch(/name="type"\r\n\r\nentrance/);
  await expect(photos.getByText('Photo uploaded. It will appear publicly after administrator approval.')).toBeVisible();
});

test('US11 and US12 the real model rotates, zooms and focuses a recorded entrance', async ({ page }) => {
  test.setTimeout(90000); await fixtures(page);
  await page.addInitScript(() => { window.viewerEvents=[]; addEventListener('message', e => { if(e.data?.source==='sdu-3d-viewer')window.viewerEvents.push(e.data); }); });
  await page.goto('/#tour?type=entrance&code=MAIN');
  await expect.poll(() => page.evaluate(() => window.viewerEvents.some(e => e.type === 'selected' && e.location?.id === 'entry-main')), { timeout: 60000 }).toBe(true);
  const canvas = page.frameLocator('iframe.sdu-3d-frame').locator('canvas').first();
  await page.locator('iframe.sdu-3d-frame').evaluate(el => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
  const before = await canvas.evaluate(() => ({ yaw, zoom }));
  const box = await canvas.boundingBox();
  const points = await canvas.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const result = [];
    for (const x of [.2,.4,.7]) for (const y of [.05,.15,.3,.5,.7]) {
      if (document.elementFromPoint(rect.left+rect.width*x,rect.top+rect.height*y) === el) result.push({ x: rect.width*x, y: rect.height*y });
    }
    return result;
  });
  let point;
  for (const candidate of points) {
    if (await page.evaluate(({x,y}) => document.elementFromPoint(x,y) === document.querySelector('iframe.sdu-3d-frame')
      && document.elementFromPoint(x+45,y+20) === document.querySelector('iframe.sdu-3d-frame'), {x:box.x+candidate.x,y:box.y+candidate.y})) { point=candidate; break; }
  }
  expect(point, 'A visible unobstructed point in the embedded model').toBeTruthy();
  await page.mouse.move(box.x + point.x, box.y + point.y);
  await page.mouse.down();
  await page.mouse.move(box.x + point.x + 45, box.y + point.y + 20, { steps: 5 });
  await page.mouse.up();
  await page.mouse.wheel(0, 120);
  await expect.poll(async () => (await canvas.evaluate(() => yaw)) !== before.yaw).toBe(true);
  await expect.poll(async () => (await canvas.evaluate(() => zoom)) !== before.zoom).toBe(true);
});
