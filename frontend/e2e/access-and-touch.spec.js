import {test, expect} from '@playwright/test';

async function fixture(page, session = {}) {
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    let data = {};
    if (url.pathname.endsWith('/me/')) data = {email: 'visitor@example.invalid', csrf_token: 'fixture', profile_type: 'VISITOR', can_view_directory: false, ...session};
    if (url.pathname.endsWith('/catalog/')) data = {barrels: [], places: [], quick_places: []};
    if (url.pathname.endsWith('/blocks/')) data = {blocks: []};
    if (url.pathname.endsWith('/navigation/')) data = {rooms: [], directions_preference: 'BRIEF'};
    if (url.pathname.endsWith('/status/')) data = {available: true, connected: false};
    if (url.pathname.endsWith('/photos/')) data = {photos: []};
    if (url.pathname.endsWith('/location/')) {
      const code = url.searchParams.get('code') || 'I201';
      data = {id: 1, type: 'room', code, floor: Number(code[1]), block: {code: code[0]}, people: [], map: {block_code: code[0]}};
    }
    return route.fulfill({json: data});
  });
}

test('visitors have no teacher links and a direct directory link explains verification', async ({page}) => {
  await fixture(page);
  await page.goto('/#home');
  await expect(page.getByRole('heading', {name: 'Where do you need to go?'})).toBeVisible();
  await expect(page.locator('a[href="#directory"]')).toHaveCount(0);
  await expect(page.getByText('Find a teacher', {exact: true})).toHaveCount(0);
  await page.goto('/#directory');
  await expect(page.getByText('Confirm your SDU email to view teachers, their contacts and offices.')).toBeVisible();
  await expect(page.getByRole('link', {name: 'Verify SDU email'})).toBeVisible();
});

test('a verified student is invited to connect the portal', async ({page}) => {
  await fixture(page, {profile_type: 'STUDENT', can_view_directory: true});
  await page.goto('/#home');
  await expect(page.getByRole('heading', {name: 'Connect your student portal'})).toBeVisible();
  await expect(page.getByRole('link', {name: 'Connect SDU', exact: true})).toBeVisible();
});

test('real 3D viewer supports pinch and buttons, and retains the route between views', async ({page}) => {
  test.setTimeout(90000);
  await fixture(page);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/#tour');
  const canvas = page.frameLocator('.sdu-3d-frame').locator('#scene');
  await expect(page.getByRole('button', {name: 'Zoom in 3D', exact: true})).toBeEnabled({timeout: 60000});
  const initial = await canvas.evaluate(() => zoom);
  await page.getByRole('button', {name: 'Zoom in 3D', exact: true}).click();
  await expect.poll(() => canvas.evaluate(() => zoom)).toBeLessThan(initial);
  const zoomed = await canvas.evaluate(() => zoom);
  await canvas.evaluate(el => {
    const event = (type, pointerId, clientX) => el.dispatchEvent(new PointerEvent(type, {pointerId, pointerType: 'touch', clientX, clientY: 200, bubbles: true, button: 0}));
    // Synthetic DOM pointer events exercise the same multi-pointer handlers;
    // native browser touch is checked below when the device supports it.
    const capture = el.setPointerCapture;
    el.setPointerCapture = () => {};
    event('pointerdown', 31, 100); event('pointerdown', 32, 200);
    event('pointermove', 32, 280);
    event('pointerup', 31, 100); event('pointerup', 32, 280);
    el.setPointerCapture = capture;
  });
  await expect.poll(() => canvas.evaluate(() => zoom)).toBeLessThan(zoomed);
  await expect.poll(() => canvas.evaluate(() => scenePointers.size)).toBe(0);
  if (page.viewportSize().width < 650) {
    await canvas.scrollIntoViewIfNeeded();
    const box = await canvas.boundingBox();
    const centerX = box.x + box.width / 2, centerY = box.y + box.height / 2;
    const before = await canvas.evaluate(() => zoom);
    const cdp = await page.context().newCDPSession(page);
    const points = distance => [{id: 1, x: centerX - distance, y: centerY}, {id: 2, x: centerX + distance, y: centerY}];
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: points(30)});
    for (const distance of [40, 50, 60]) await cdp.send('Input.dispatchTouchEvent', {type: 'touchMove', touchPoints: points(distance)});
    await cdp.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await expect.poll(() => canvas.evaluate(() => zoom)).toBeLessThan(before);
    await cdp.detach();
  }
  await page.getByText('Plan a route', {exact: true}).click();
  await page.getByRole('combobox', {name: 'Starting room number'}).fill('F107');
  await page.getByRole('combobox', {name: 'Destination room number'}).fill('I201');
  await page.getByRole('button', {name: 'Show route', exact: true}).click();
  const line = page.frameLocator('.sdu-3d-frame').locator('#sdu-route-layer polyline');
  await expect(line).toHaveCount(2);
  await expect.poll(() => line.first().getAttribute('points')).toMatch(/\d/);
  const box = await canvas.boundingBox();
  const points = (await line.first().getAttribute('points')).split(' ').map(pair => pair.split(',').map(Number));
  expect(points.every(([x,y]) => x >= 0 && y >= 0 && x <= box.width && y <= box.height)).toBe(true);
  await page.getByRole('tab', {name: /Navigator/}).click();
  await expect(page.locator('.sdu-route-details')).toContainText('F107 → I201');
  await page.getByRole('tab', {name: /Campus Tour/}).click();
  await expect(page.frameLocator('.sdu-3d-frame').locator('#sdu-route-layer polyline')).toHaveCount(2, {timeout: 60000});
  expect(errors).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({path: `.local/playwright/route-and-zoom-${page.viewportSize().width}.png`});
});

test('unverified university accounts are prompted with their detected role and email', async ({page}) => {
  await fixture(page, {email: '240000001@sdu.edu.kz', suggested_role: 'STUDENT', verification_available: true});
  await page.route('**/api/profile/verification/', route => route.fulfill({json: {
    profile_type: 'VISITOR', verified_affiliation: null, university_email: null, verified_at: null,
    pending_email: null, pending_role: null, resend_in: 0,
    student_domains: ['sdu.edu.kz'], staff_domains: ['sdu.edu.kz'], csrf_token: 'fixture',
  }}));
  await page.goto('/#home');
  await expect(page.getByRole('dialog', {name: 'Verify your role'})).toBeVisible();
  await expect(page.getByRole('dialog')).toContainText('Student');
  await expect(page.getByRole('dialog').getByRole('textbox')).toHaveValue('240000001@sdu.edu.kz');
  await page.getByRole('button', {name: 'Close', exact: true}).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('a[href="#directory"]')).toHaveCount(0);
  await expect(page.getByRole('link', {name: 'Verify email', exact: true})).toBeVisible();
});
