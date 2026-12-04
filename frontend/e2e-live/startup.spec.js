import { test, expect } from '@playwright/test';
import { randomUUID } from 'node:crypto';
// Real requests to the local Vite -> Django -> isolated development PostgreSQL stack.
// Creates a new synthetic user; never touches an existing account or deletes data.
test('real signed-out registration, cookie login, campus APIs and logout work through Vite', async ({ page }) => {
  const initial = await page.request.get('/api/auth/me/'); expect(initial.status()).toBe(401);
  await page.goto('/#register');
  await expect(page.getByRole('heading', { name: 'Create your account', exact: true })).toBeVisible();
  const email = `startup-smoke-${randomUUID()}@example.invalid`;
  const password = `${randomUUID()}-Aa7!`;
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Confirm password', { exact: true }).fill(password);
  await page.locator('form button[type=submit]').click();
  await expect(page.getByRole('heading', { name: 'Your account is ready' })).toBeVisible();
  expect((await page.request.get('/api/auth/me/')).status()).toBe(401);
  await page.getByRole('link', { name: 'Sign in to your account' }).click();
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Where do you need to go?' })).toBeVisible();
  const session = await page.request.get('/api/auth/me/'); expect(session.status()).toBe(200);
  const csrf = (await session.json()).csrf_token;
  expect((await page.request.get('/api/profile/')).status()).toBe(200);
  const roomSearch = await page.request.get('/api/campus/search/?q=F107');
  const room = (await roomSearch.json()).results.find(r => r.code === 'F107'); expect(room.id).toBeTruthy();
  expect((await page.request.get(`/api/campus/location/?type=room&id=${room.id}`)).status()).toBe(200);
  expect((await page.request.get(`/api/campus/photos/?type=room&id=${room.id}`)).status()).toBe(200);
  expect((await page.request.get(`/api/campus/room-descriptions/?room=${room.id}`)).status()).toBe(200);
  expect((await page.request.get('/api/campus/search/?q=Aleksei&type=person')).status()).toBe(200);
  const services = await page.request.get('/api/campus/services/'); expect((await services.json()).services.length).toBeGreaterThan(0);
  expect((await page.request.patch('/api/profile/', { headers: { 'X-CSRFToken': csrf }, data: { profile_type: 'VISITOR' } })).status()).toBe(200);
  await page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Profile', exact: true }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
  expect((await page.request.get('/api/auth/me/')).status()).toBe(401);
  await page.screenshot({ path: '.local/playwright-live/signed-out-login.png' });
});
