import { afterEach, expect, test, vi } from 'vitest';
import { apiRequest } from './auth.js';
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
function pendingFetch() {
  const fetch = vi.fn((url, { signal }) => new Promise((resolve, reject) => {
    if (signal.aborted) reject(new Error('aborted'));
    else signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
  }));
  vi.stubGlobal('fetch', fetch); return fetch;
}
test('request timeout works without AbortSignal.any or timeout', async () => {
  vi.useFakeTimers(); const fetch = pendingFetch();
  const task = apiRequest('campus/search', { timeout: 100 });
  const check = expect(task).rejects.toMatchObject({ kind: 'timeout' });
  await vi.advanceTimersByTimeAsync(100); await check;
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  expect(vi.getTimerCount()).toBe(0);
});
test('caller cancellation propagates and releases the timer', async () => {
  vi.useFakeTimers(); pendingFetch(); const controller = new AbortController();
  const task = apiRequest('campus/search', { signal: controller.signal });
  controller.abort(); await expect(task).rejects.toThrow('aborted');
  expect(vi.getTimerCount()).toBe(0);
});
test('private API responses remain uncached and same origin', async () => {
  vi.useFakeTimers(); const fetch = vi.fn(async () => ({ status: 200, json: async () => ({ ok: true }) })); vi.stubGlobal('fetch', fetch);
  await apiRequest('auth/me');
  expect(fetch.mock.calls[0][1]).toMatchObject({ cache: 'no-store', credentials: 'same-origin' });
  expect(vi.getTimerCount()).toBe(0);
});

test('empty proxy 502 and database 503 are service failures, not signed-out sessions', async () => {
  for (const status of [502, 503, 504]) {
    vi.stubGlobal('fetch', vi.fn(async () => ({ status, json: async () => { throw new Error('not JSON'); } })));
    await expect(apiRequest('auth/me')).rejects.toMatchObject({ kind: 'unavailable', status });
  }
});
test('401 JSON remains a real unauthenticated response', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 401, json: async () => ({ detail: 'Authentication required.' }) })));
  expect((await apiRequest('auth/me')).response.status).toBe(401);
});
test('HTML on a successful API URL is a protocol error and never authenticates', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ status: 200, json: async () => { throw Error('HTML'); } })));
  await expect(apiRequest('auth/me')).rejects.toMatchObject({ kind: 'protocol' });
});
