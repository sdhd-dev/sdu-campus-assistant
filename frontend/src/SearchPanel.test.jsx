// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import SearchPanel from './SearchPanel.jsx';
import { searchRequest } from './auth.js';
vi.mock('./auth.js', () => ({ SESSION_EXPIRED: 'Session expired', searchRequest: vi.fn() }));
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let host, root;
const signedOut = vi.fn();
const data = { count: 1, results: [{ type: 'place', id: 7, name: 'Red Hall', floor: null, exact_match: true, map_available: true }] };
beforeEach(() => { vi.clearAllMocks(); host = document.createElement('div'); document.body.append(host); root = createRoot(host); window.location.hash = 'search'; });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
async function render(hash) { await act(async () => root.render(<SearchPanel hash={hash} onSignedOut={signedOut} />)); }
test('campus search opens the mapped result automatically', async () => {
  searchRequest.mockResolvedValue({ response: { ok: true }, data });
  await render('#search?q=Red+Hall');
  expect(window.location.hash).toBe('#/map?type=place&id=7');
});
test('directory and later result pages do not trigger automatic map navigation', async () => {
  searchRequest.mockResolvedValue({ response: { ok: true }, data });
  await render('#directory?q=Red+Hall'); expect(window.location.hash).toBe('#search');
  await render('#search?q=Red+Hall&page=2'); expect(window.location.hash).toBe('#search');
});
test('a late search response cannot redirect after the user changes query', async () => {
  let resolve; const pending = new Promise(done => { resolve = done; });
  searchRequest.mockReturnValueOnce(pending).mockResolvedValue({ response: { ok: true }, data: { count: 0, results: [] } });
  await render('#search?q=Red+Hall'); await render('#search?q=unknown');
  await act(async () => resolve({ response: { ok: true }, data }));
  expect(window.location.hash).toBe('#search');
});
