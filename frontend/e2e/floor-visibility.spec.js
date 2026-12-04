import { test, expect } from '@playwright/test';

async function openCampus(page, withRoute = false) {
  await page.route('**/api/**', route => {
    const url = new URL(route.request().url());
    let data = {};
    if (url.pathname.endsWith('/me/')) data = { email: 'floors@example.invalid', csrf_token: 'test-token' };
    if (url.pathname.endsWith('/catalog/')) data = { barrels: [], places: [] };
    if (url.pathname.endsWith('/blocks/')) data = { blocks: [] };
    if (url.pathname.endsWith('/photos/')) data = { photos: [] };
    if (url.pathname.endsWith('/location/')) {
      const code = url.searchParams.get('code') || 'F107';
      data = { id: code === 'F107' ? 71 : code === 'F108' ? 73 : 72, code, type: 'room', floor: Number(code[1]), kind: 'CLASSROOM', block: { code: code[0] }, map: { block_code: code[0] } };
    }
    return route.fulfill({ json: data });
  });
  await page.addInitScript(() => {
    window.floorEvents = [];
    addEventListener('message', event => { if (event.data?.source === 'sdu-3d-viewer') window.floorEvents.push(event.data); });
  });
  await page.goto('/#map?type=room&id=71');
  await expect(page.locator('.sdu-room-detail-panel h2')).toHaveText('Room F107');
  if (withRoute) {
    await page.getByRole('combobox', { name: 'Destination room number' }).fill('I201');
    await page.getByRole('button', { name: 'Show route', exact: true }).click();
  }
  await page.getByRole('tab', { name: /Campus Tour/ }).click();
  await expect.poll(() => page.evaluate(() => window.floorEvents.some(e => e.type === 'catalog')), { timeout: 60000 }).toBe(true);
  const viewer = page.frames().find(frame => frame.url().includes('/campus/3d/index.html'));
  await expect.poll(() => viewer.evaluate(() => selectedRoom)).toBe(withRoute ? 'I201' : 'F107');
  return viewer;
}

async function scene(viewer) {
  return viewer.evaluate(() => {
    const floor = document.getElementById('wingfloor').value;
    const visible = orderedBuffers.filter(([id]) => sduPartIsVisible(DATA.part_info[id], id));
    const blocks = {};
    const mismatched = [];
    for (const [id] of visible) {
      const info = DATA.part_info[id];
      blocks[info.block] = (blocks[info.block] || 0) + 1;
      const supplied = String(info.wing_level ?? info.entry_level ?? info.floor ?? 'all');
      if (floor !== 'all' && supplied !== 'all' && supplied !== floor && !(supplied === '3' && ['3A', '3B'].includes(floor))) mismatched.push(id);
    }
    return { floor, entranceFloor: document.getElementById('entrylevel').value, hFloor: document.getElementById('hlevel').value,
      isolated: document.getElementById('isolate').checked, blocks, mismatched,
      ids: visible.map(([id]) => id), rooms: currentRooms().map(room => room.id),
      selectedRoom, walkMode, yaw, tilt, target, partCount: Object.keys(DATA.parts).length,
      route: sduActiveRoomRoute && { from: sduActiveRoomRoute.from, to: sduActiveRoomRoute.to } };
  });
}

test('floor cycles restore complete existing geometry, shared corridors and all four barrels', async ({ page }) => {
  test.setTimeout(120000);
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  const viewer = await openCampus(page);
  await page.getByRole('button', { name: 'Show All Floors', exact: true }).click();
  await expect(page.locator('#sdu-floor-select')).toHaveValue('all');
  const complete = await scene(viewer);
  expect(complete.partCount).toBe(8709);
  for (const block of ['barrel_A', 'barrel_B', 'barrel_C', 'barrel_D']) expect(complete.blocks[block]).toBeGreaterThan(0);
  for (const floor of ['0', '1', '2', '3A', '3B', '4', '2', '1']) {
    await page.getByRole('combobox', { name: '3D floor', exact: true }).selectOption(floor);
    await expect.poll(() => scene(viewer).then(state => state.floor)).toBe(floor);
    const state = await scene(viewer);
    expect(state.entranceFloor).toBe(floor);
    expect(state.hFloor).toBe(floor);
    expect(state.mismatched).toEqual([]);
    expect(state.blocks.spine).toBeGreaterThan(0);
    expect(state.isolated).toBe(false);
    expect(state.rooms.includes('F107')).toBe(floor === '1');
    expect(state.rooms.includes('I201')).toBe(floor === '2');
  }
  // Previously independent filters cannot remain latched after global recovery.
  await viewer.evaluate(() => { document.getElementById('hlevel').value = '0'; document.getElementById('isolate').checked = true; draw(); });
  await page.getByRole('combobox', { name: '3D floor', exact: true }).selectOption('all');
  await expect.poll(() => scene(viewer).then(state => state.ids)).toEqual(complete.ids);
  await viewer.evaluate(() => window.parent.postMessage({ source: 'irrelevant', type: 'ignored' }, location.origin));
  await page.evaluate(() => document.querySelector('.sdu-3d-frame').contentWindow.postMessage({ source: 'sdu-campus-assistant', type: 'floor', floor: '99' }, location.origin));
  expect((await scene(viewer)).floor).toBe('all');
  expect(errors).toEqual([]);
});

test('floor changes and Reset View retain highlighting, route endpoints and room entry', async ({ page }) => {
  test.setTimeout(120000);
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  const viewer = await openCampus(page, true);
  const enter = page.getByRole('button', { name: 'Enter room →', exact: true });
  await page.getByRole('combobox', { name: '3D floor', exact: true }).selectOption('1');
  await expect(enter).toBeDisabled();
  expect((await scene(viewer)).selectedRoom).toBe('I201');
  expect(await viewer.locator('#sdu-route-layer > polygon').count()).toBe(0);
  await page.getByRole('combobox', { name: '3D floor', exact: true }).selectOption('2');
  await expect(enter).toBeEnabled();
  await expect(viewer.locator('#sdu-route-layer > polygon')).toHaveCount(1);
  await enter.click();
  await expect(page.getByRole('button', { name: '← Exit room', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Reset View', exact: true }).click();
  await expect(enter).toBeEnabled();
  await expect(page.locator('#sdu-floor-select')).toHaveValue('all');
  const state = await scene(viewer);
  expect(state.walkMode).toBe(false);
  expect(state.route).toEqual({ from: 'F107', to: 'I201' });
  expect(state.selectedRoom).toBe('I201');
  expect(state.yaw).toBe(.12); expect(state.tilt).toBe(.88);
  for (const block of ['barrel_A', 'barrel_B', 'barrel_C', 'barrel_D']) expect(state.blocks[block]).toBeGreaterThan(0);
  // An explicit model-room click must enter the highlighted room, not a stale API selection.
  await viewer.evaluate(() => chooseRoom('F108', true));
  await expect(page.locator('.sdu-room-detail-panel h2')).toHaveText('Room F108');
  await enter.click();
  await expect.poll(() => viewer.evaluate(() => walkRoom?.id)).toBe('F108');
  await page.getByRole('button', { name: '← Exit room', exact: true }).click();
  await page.getByRole('button', { name: 'Reset View', exact: true }).click();
  const renderedSamples = await viewer.evaluate(() => {
    draw(); gl.finish();
    const pixels = new Uint8Array(cv.width * cv.height * 4);
    gl.readPixels(0, 0, cv.width, cv.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    let geometry = 0;
    const stride = Math.max(1, Math.floor(cv.width * cv.height / 12000));
    for (let i = 0; i < pixels.length; i += stride * 4) {
      if (Math.abs(pixels[i] - 11) + Math.abs(pixels[i + 1] - 17) + Math.abs(pixels[i + 2] - 25) > 20) geometry++;
    }
    return geometry;
  });
  expect(renderedSamples).toBeGreaterThan(100);
  await page.locator('.sdu-3d-frame').screenshot({ path: `.local/playwright/floors-restored-${page.viewportSize().width}.png` });
  await page.getByRole('tab', { name: /Navigator/ }).click();
  await expect(page.locator('.sdu-route-details')).toContainText('F107 → I201');
  expect(errors).toEqual([]);
});
