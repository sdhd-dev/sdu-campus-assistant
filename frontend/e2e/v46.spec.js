import { test, expect } from '@playwright/test';
import { writeFileSync } from 'node:fs';
async function apiFixtures(page) {
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url()); let data = {};
    if (url.pathname.endsWith('/me/')) data = { email: 'v46@example.com', csrf_token: 'test-token' };
    if (url.pathname.endsWith('/catalog/')) data = { barrels: [], places: [] };
    if (url.pathname.endsWith('/blocks/')) data = { blocks: [] };
    if (url.pathname.endsWith('/search/')) data = { count: 0, results: [] };
    if (url.pathname.endsWith('/photos/')) data = route.request().method() === 'POST' ? { id: 91, approved: false, detail: 'Photo uploaded. It will appear publicly after administrator approval.' } : { photos: [] };
    if (url.pathname.endsWith('/room-descriptions/')) data = route.request().method() === 'POST' ? { id: 92, detail: 'Description submitted for administrator review.' } : { pending: false };
    if (url.pathname.endsWith('/location/')) {
      const code = url.searchParams.get('code') || (url.searchParams.get('id') === '72' ? 'I201' : 'F107');
      data = { id: code === 'F107' ? 71 : 72, code, type: 'room', floor: code[1] === '2' ? 2 : 1, kind: 'CLASSROOM', block: { code: code[0] }, description: 'A classroom for lectures.', map: { block_code: code[0], entrance_code: 'MAIN' } };
    }
    return route.fulfill({ json: data });
  });
}
test('route endpoints update without another Show route click', async ({ page }) => {
  await apiFixtures(page); await page.goto('/#map?type=room&id=71');
  await expect(page.locator('.sdu-room-detail-panel h2')).toHaveText('Room F107');
  await page.getByRole('button', { name: 'Directions', exact: true }).click();
  await page.getByRole('combobox', { name: 'Destination room number' }).fill('I201');
  await page.getByRole('button', { name: 'Show route', exact: true }).click();
  const details = page.locator('.sdu-route-details');
  await expect(details).toContainText('F107 → I201');
  await expect.poll(async () => (await page.locator('#campus-map-view').boundingBox())?.y ?? Infinity).toBeLessThan(40);
  await page.getByRole('button', { name: 'Edit route', exact: true }).click();
  const line = page.locator('.sdu-route-overlay polyline').last(); const initial = await line.getAttribute('points');
  await page.getByRole('combobox', { name: 'Starting room number' }).fill('F108');
  await expect(details).toContainText('F108 → I201');
  await page.getByRole('combobox', { name: 'Destination room number' }).fill('I202');
  await expect(details).toContainText('F108 → I202');
  expect(await line.getAttribute('points')).not.toBe(initial);
  await expect(page.locator('.sdu-room-cell.destination')).toHaveAttribute('aria-label', /I202/);
  await page.route('**/campus/3d/index.html?embed=1', route => route.fulfill({ contentType: 'text/html', body: `<script>window.commands=[];addEventListener('message',e=>commands.push(e.data));parent.postMessage({source:'sdu-3d-viewer',type:'catalog'},location.origin)</script>` }));
  await page.getByRole('tab', { name: /Campus Tour/ }).click();
  await expect.poll(() => page.frameLocator('.sdu-3d-frame').locator('body').evaluate(() => window.commands?.filter(c => c.type === 'room-route').at(-1)?.to)).toBe('I202');
  await page.getByRole('tab', { name: /Navigator/ }).click();
  await expect(details).toContainText('F108 → I202');
  await page.getByRole('combobox', { name: 'Destination room number' }).fill('unknown');
  await expect(page.locator('.sdu-route-overlay')).toHaveCount(0);
  await expect(page.getByText('Destination room not found. Try I201.')).toBeVisible();
});
test('real v46 WebGL viewer loads, focuses a room, and supports entry and exit', async ({ page }) => {
  test.setTimeout(90000); await apiFixtures(page);
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => { window.viewerEvents = []; window.addEventListener('message', event => { if (event.data?.source === 'sdu-3d-viewer') window.viewerEvents.push(event.data); }); });
  await page.goto('/#map?type=room&id=71');
  await page.getByRole('tab', { name: /Campus Tour/ }).click();
  await expect(page.getByRole('heading', { name: 'Campus Tour', exact: true })).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.viewerEvents.some(e => e.type === 'catalog')), { timeout: 60000 }).toBe(true);
  const frame = page.frameLocator('iframe.sdu-3d-frame');
  await expect(frame.locator('canvas').first()).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.viewerEvents.some(e => e.type === 'room-focused' && e.id === 'F107' && e.hasGeometry)), { timeout: 20000 }).toBe(true);
  await page.getByRole('button', { name: 'Enter room →', exact: true }).click();
  await expect(page.getByRole('button', { name: '← Exit room', exact: true })).toBeVisible({ timeout: 15000 });
  await page.getByRole('button', { name: '← Exit room', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Enter room →', exact: true })).toBeVisible();
  await expectFloorOverview(frame, '1');
  // A second entry still works, and Escape uses the same overview exit.
  await page.getByRole('button', { name: 'Enter room →', exact: true }).click();
  await expect(page.getByRole('button', { name: '← Exit room', exact: true })).toBeVisible();
  await frame.locator('canvas').first().click({ position: { x: 30, y: 30 } });
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Enter room →', exact: true })).toBeVisible();
  await expectFloorOverview(frame, '1');
  expect(errors).toEqual([]);
  await page.screenshot({ path: `.local/playwright/v46-real-viewer-${page.viewportSize().width}.png` });
});

async function expectFloorOverview(frame, floor) {
  await expect.poll(() => frame.locator('#scene').evaluate(() => ({
    walking: walkMode,
    block: selected,
    isolated: document.getElementById('isolate').checked,
    floor: document.getElementById('wingfloor').value,
    visibleBlocks: new Set(currentRooms().map(room => room.block)).size,
    wideView: zoom > 20,
  }))).toEqual({ walking: false, block: '', isolated: false, floor, visibleBlocks: expect.any(Number), wideView: true });
  expect(await frame.locator('#scene').evaluate(() => new Set(currentRooms().map(room => room.block)).size)).toBeGreaterThan(1);
}

test('leaving a second-floor room returns to that whole floor', async ({ page }) => {
  test.setTimeout(90000); await apiFixtures(page);
  await page.addInitScript(() => { window.viewerEvents = []; addEventListener('message', event => { if (event.data?.source === 'sdu-3d-viewer') window.viewerEvents.push(event.data); }); });
  await page.goto('/#tour?type=room&id=72');
  await expect.poll(() => page.evaluate(() => window.viewerEvents.some(event => event.type === 'room-focused' && event.id === 'I201')), { timeout: 60000 }).toBe(true);
  const frame = page.frameLocator('iframe.sdu-3d-frame');
  await expect.poll(() => frame.locator('#scene').evaluate(() => selectedRoom), { timeout: 60000 }).toBe('I201');
  await page.getByRole('button', { name: 'Enter room →', exact: true }).click();
  await expect(page.getByRole('button', { name: '← Exit room', exact: true })).toBeVisible({ timeout: 15000 });
  await page.getByRole('button', { name: '← Exit room', exact: true }).click();
  await expectFloorOverview(frame, '2');
  await expect(page.locator('#sdu-floor-select')).toHaveValue('2');
  // Capture the rendered WebGL buffer directly: scrolling an iframe for a
  // locator screenshot can include the host's fixed mobile navigation.
  const image = await frame.locator('#scene').evaluate(canvas => { draw(); return canvas.toDataURL('image/png'); });
  writeFileSync(`.local/playwright/tour-floor-overview-${page.viewportSize().width}.png`, Buffer.from(image.split(',')[1], 'base64'));
});

test('tour puts the model in view with large floor controls and preserves room selection', async ({ page }) => {
  test.setTimeout(90000); await apiFixtures(page);
  await page.addInitScript(() => { window.viewerEvents = []; addEventListener('message', event => { if (event.data?.source === 'sdu-3d-viewer') window.viewerEvents.push(event.data); }); });
  await page.goto('/#tour?type=room&id=71');
  const viewer = page.locator('iframe.sdu-3d-frame');
  const floor = page.getByLabel('Floor', { exact: true });
  await expect.poll(() => page.evaluate(() => window.viewerEvents.some(event => event.type === 'room-focused' && event.id === 'F107')), { timeout: 60000 }).toBe(true);
  const modelBox = await viewer.boundingBox();
  expect(modelBox.y).toBeLessThan(380);
  expect(Math.min(modelBox.y + modelBox.height, page.viewportSize().height - 80) - modelBox.y).toBeGreaterThan(300);
  expect((await floor.boundingBox()).height).toBeGreaterThanOrEqual(52);
  const enter = page.getByRole('button', { name: 'Enter room →', exact: true });
  expect((await enter.boundingBox()).height).toBeGreaterThanOrEqual(52);
  await floor.selectOption('2');
  await expect(enter).toBeDisabled();
  await expect.poll(() => viewer.contentFrame().locator('#scene').evaluate(() => document.getElementById('wingfloor').value)).toBe('2');
  await page.getByRole('searchbox', { name: 'Room, block, place or staff name' }).fill('I201');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await expect(enter).toBeEnabled();
  await expect(floor).toHaveValue('2');
  await expect(page.locator('.map-search-results')).toHaveCount(0);
  await enter.click();
  await expect(page.getByRole('button', { name: '← Exit room', exact: true })).toBeVisible();
  await page.getByRole('button', { name: '← Exit room', exact: true }).click();
  await page.getByRole('button', { name: 'Reset 3D view', exact: true }).click();
  await expectFloorOverview(viewer.contentFrame(), '2');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await viewer.contentFrame().locator('#scene').evaluate(() => draw());
  await page.screenshot({ path: `.local/playwright/tour-workspace-${page.viewportSize().width}.png` });
});

test('room descriptions and photos submit to moderation for the selected database room', async ({ page }) => {
  await apiFixtures(page); await page.goto('/#map?type=room&id=71');
  const panel = page.locator('.sdu-room-detail-panel');
  const description = page.getByRole('complementary', { name: 'Selected location' });
  await expect(page.getByText('A classroom for lectures.', { exact: true })).toHaveCount(1);
  await description.getByRole('button', { name: 'Suggest description', exact: true }).click();
  await description.getByRole('textbox', { name: 'Describe what this room is used for (English)' }).fill('Classroom used for lectures and group activities.');
  const suggested = page.waitForRequest(r => r.url().includes('/room-descriptions/') && r.method() === 'POST');
  await description.getByRole('button', { name: 'Send for review', exact: true }).click();
  expect((await suggested).postDataJSON().room).toBe('71');
  await expect(description.getByText('Your description suggestion is awaiting administrator review.')).toBeVisible();
  await panel.locator('input[type=file]').setInputFiles({ name: 'campus.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/L9sAAAAASUVORK5CYII=', 'base64') });
  const uploaded = page.waitForRequest(r => r.url().includes('/photos/') && r.method() === 'POST');
  await panel.getByRole('button', { name: 'Upload photo', exact: true }).click();
  const request = await uploaded;
  expect(request.headers()['x-csrftoken']).toBe('test-token');
  expect(request.postDataBuffer().toString()).toMatch(/name="id"\r\n\r\n71/);
  await expect(panel.getByText('Photo uploaded. It will appear publicly after administrator approval.')).toBeVisible();
});
