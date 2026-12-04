// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import AuthPanel from './AuthPanel.jsx';
vi.mock('./LoginForm.jsx', () => ({ default: () => <h1>Sign in form</h1> }));
vi.mock('./RegistrationForm.jsx', () => ({ default: () => <h1>Registration form</h1> }));
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root, host; const onView = vi.fn();
beforeEach(() => { host = document.createElement('div'); document.body.append(host); root = createRoot(host); window.location.hash = 'map'; });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); vi.unstubAllGlobals(); });
async function render() { await act(async () => root.render(<AuthPanel onView={onView} />)); }
test('unavailable proxy stays an error; Retry recovers to genuine anonymous login', async () => {
  const fetch = vi.fn().mockResolvedValueOnce({ status: 502 }).mockResolvedValueOnce({ status: 401, json: async () => ({ detail: 'Authentication required.' }) });
  vi.stubGlobal('fetch', fetch); await render();
  expect(host.querySelector('[role=alert]').textContent).toContain('campus service is unavailable');
  expect(host.textContent).not.toContain('Sign in form');
  await act(async () => host.querySelector('button').click());
  expect(host.textContent).toContain('Sign in form'); expect(window.location.hash).toBe('#login');
});
test('loading remains visible until the real session response arrives', async () => {
  let resolve; vi.stubGlobal('fetch', vi.fn(() => new Promise(done => { resolve = done; })));
  await render(); expect(host.textContent).toContain('Checking your session');
  await act(async () => resolve({ status: 401, json: async () => ({ detail: 'Authentication required.' }) }));
  expect(host.textContent).toContain('Sign in form');
});
test('development preview hash never bypasses an anonymous session', async () => {
  window.location.hash = 'preview-home';
  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 401, json: async () => ({ detail: 'Authentication required.' }) })));
  await render(); expect(host.textContent).toContain('Registration form');
  expect(host.querySelector('[aria-label="Main navigation"]')).toBeNull();
});

test('malformed successful JSON cannot establish an authenticated session', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, ok: true, json: async () => ({ email: 'invalid@example.invalid' }) })));
  await render(); expect(host.querySelector('[role=alert]').textContent).toContain('unexpected response');
  expect(host.querySelector('[aria-label="Main navigation"]')).toBeNull();
});
