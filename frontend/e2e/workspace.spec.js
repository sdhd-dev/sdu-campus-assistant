import { test, expect } from '@playwright/test';
import { openNavigation, openProfile } from './navigation-helpers.js';

async function fixture(page) {
  const state = { preference: 'BRIEF', role: 'VISITOR', token: 'current-csrf', signedOut: false };
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    let data = {}, status = 200;
    if (path.endsWith('/me/')) { data = { email: 'visitor@example.invalid', csrf_token: state.token, profile_type: state.role, directions_preference: state.preference }; if (state.signedOut) status = 401; }
    if (path.endsWith('/catalog/')) data = { quick_places: [{ id: 4, type: 'block', code: 'F' }] };
    if (path.endsWith('/profile/')) {
      if (route.request().method() === 'PATCH') {
        const body = route.request().postDataJSON(); state.preference = body.directions_preference; state.role = body.profile_type;
      }
      data = { email: 'visitor@example.invalid', csrf_token: state.token, profile_type: state.role, directions_preference: state.preference,
        profile_types: ['STUDENT', 'STAFF', 'VISITOR'].map(value => ({ value, label: value[0] + value.slice(1).toLowerCase() })),
        verified_affiliation: null, university_email: null, verification_available: true };
    }
    if (path.endsWith('/security/')) data = { email: 'visitor@example.invalid', csrf_token: state.token, google_available: false, google_linked: false, has_password: true,
      two_factor_enabled: false, email_two_factor_enabled: false, email_code_pending: false, recovery_codes_remaining: 0, email_resend_in: 0 };
    if (path.endsWith('/logout/')) {
      expect(route.request().headers()['x-csrftoken']).toBe(state.token);
      state.signedOut = true; return route.fulfill({ status: 204 });
    }
    if (path.endsWith('/login/')) data = { csrf_token: state.token };
    if (path.endsWith('/google/')) data = { available: false };
    await route.fulfill({ status, json: data });
  });
  return state;
}

async function noOverflow(page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test('workspace navigation reaches every section and closes safely on the current page', async ({ page }) => {
  const errors = []; page.on('pageerror', error => errors.push(error.message));
  await fixture(page); await page.goto('/#home');
  await expect(page.getByRole('heading', { name: 'Where do you need to go?' })).toBeVisible();
  await expect(page.locator('.campus-photo')).toHaveCount(1);
  await expect(page.getByRole('searchbox', { name: 'Search the campus' })).toBeVisible();
  const navigation = await openNavigation(page);
  for (const key of ['home', 'search', 'map', 'directory', 'services', 'chat', 'tour']) {
    const link = navigation.locator(`a[href="#${key}"]`);
    await expect(link).toBeVisible();
    const box = await link.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(44);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(page.viewportSize().width);
  }
  await noOverflow(page);
  await navigation.getByRole('link', { name: 'Home', exact: true }).click();
  if (page.viewportSize().width <= 900) {
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'More sections' }).click();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'More sections' })).toBeFocused();
  }
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Account menu' })).toBeFocused();
  await expect(page.locator('#account-popover')).toHaveCount(0);
  await page.screenshot({ path: `.local/playwright/workspace-home-${page.viewportSize().width}.png`, fullPage: true });
  expect(errors).toEqual([]);
});

test('account preferences, affiliation and security remain accessible and save across reload', async ({ page }) => {
  await fixture(page); await page.goto('/#home'); await openProfile(page);
  await expect(page.getByRole('heading', { name: 'Your campus profile' })).toBeVisible();
  await page.getByLabel('Navigation instructions').selectOption('DETAILED');
  await page.getByRole('button', { name: 'Save profile', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Saved', exact: true })).toBeDisabled();
  await page.reload(); await expect(page.getByLabel('Navigation instructions')).toHaveValue('DETAILED');
  await page.locator('.profile-affiliation-details summary').click();
  await expect(page.getByRole('radio', { name: /Student Enrolled/ })).toBeVisible();
  await expect(page.getByRole('radio', { name: /Staff Teaching/ })).toBeVisible();
  await expect(page.getByRole('radio', { name: /Visitor Guest/ })).toBeChecked();
  await expect(page.getByRole('region', { name: 'Sign-in and security', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Turn on', exact: true })).toBeVisible();
  await noOverflow(page);
  await page.locator('.profile-affiliation-details summary').click();
  await page.screenshot({ path: `.local/playwright/workspace-profile-${page.viewportSize().width}.png`, fullPage: true });
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('link', { name: 'Navigation preferences', exact: true }).click();
  await expect(page).toHaveURL(/#profile\?section=preferences$/);
  await expect(page.locator('#account-popover')).toHaveCount(0);
  await expect(page.locator('#profile-preferences')).toBeFocused();
  await page.getByRole('link', { name: 'Skip to content', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#authentication')).toBeFocused();
  await expect(page).toHaveURL(/#profile\?section=preferences$/);
});

test('account menu signs out using a refreshed CSRF token', async ({ page }) => {
  const state = await fixture(page); await page.goto('/#home');
  await expect(page.getByRole('heading', { name: 'Where do you need to go?' })).toBeVisible();
  state.token = 'rotated-by-another-account-action';
  await page.getByRole('button', { name: 'Account menu' }).click();
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Mobile navigation' })).toHaveCount(0);
  expect(state.signedOut).toBe(true);
});
