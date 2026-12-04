// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import MapPanel from './MapPanel.jsx';
import { searchRequest, locationRequest } from './auth.js';
vi.mock('./auth.js', () => ({
  SESSION_EXPIRED: 'Session expired',
  apiRequest: vi.fn(async path => ({ response: { ok: true }, data: path.endsWith('catalog') ? { barrels: [], places: [] } : { blocks: [] } })),
  searchRequest: vi.fn(), locationRequest: vi.fn(),
}));
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let host, root;
const signedOut = vi.fn();
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const response = data => ({ response: { ok: true }, data });
const room = (id, code) => ({ id, code, type: 'room', floor: 2, kind: 'CLASSROOM', block: { code: code[0] }, map: { block_code: code[0], entrance_code: 'MAIN' } });
async function render(hash = '#/map') { await act(async () => root.render(<MapPanel hash={hash} onSignedOut={signedOut} />)); }
async function submit(query) {
  await act(async () => {
    const input = host.querySelector('input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, query);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => host.querySelector('form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
}
beforeEach(() => { vi.clearAllMocks(); host = document.createElement('div'); document.body.append(host); root = createRoot(host); window.location.hash = '/map'; });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
test('exact Red Hall opens automatically even when Mini Red Hall also matches', async () => {
  searchRequest.mockResolvedValue(response({ count: 2, results: [{ type: 'place', id: 7, exact_match: true }, { type: 'place', id: 8, exact_match: false }] }));
  await render(); await submit('Red Hall');
  expect(window.location.hash).toBe('#/map?type=place&id=7');
});
test('late search cannot override a block selected by the user', async () => {
  const pending = deferred(); searchRequest.mockReturnValue(pending.promise);
  await render(); await submit('E204');
  await act(async () => host.querySelector('[aria-label="Select Block H"]').click());
  expect(searchRequest.mock.calls[0][2].signal.aborted).toBe(true);
  await act(async () => pending.resolve(response({ count: 1, results: [{ type: 'room', id: 3 }] })));
  expect(window.location.hash).toBe('#/map?type=block&code=H');
});
test('a new search clears the old highlight and cancels an old location response', async () => {
  const pending = deferred(); locationRequest.mockReturnValue(pending.promise);
  searchRequest.mockResolvedValue(response({ count: 0, results: [] }));
  await render('#/map?type=room&id=3'); await submit('Unknown');
  expect(locationRequest.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => pending.resolve(response(room(3, 'E204'))));
  expect(host.querySelector('[data-block="E"]').getAttribute('aria-pressed')).toBe('false');
});
test('changing the selected hash ignores a late previous room response', async () => {
  const old = deferred(); locationRequest.mockReturnValueOnce(old.promise).mockResolvedValue(response(room(4, 'H204')));
  await render('#/map?type=room&id=3'); await render('#/map?type=room&id=4');
  await act(async () => old.resolve(response(room(3, 'E204'))));
  expect(host.querySelector('[data-block="H"]').getAttribute('aria-pressed')).toBe('true');
  expect(host.querySelector('[data-block="E"]').getAttribute('aria-pressed')).toBe('false');
});

test('external hash navigation cancels pending search and its loading indicator', async () => {
  const pending = deferred(); searchRequest.mockReturnValue(pending.promise);
  locationRequest.mockResolvedValue(response(room(4, 'H204')));
  await render(); await submit('E204'); await render('#/map?type=room&id=4');
  await act(async () => pending.resolve(response({ count: 1, results: [{ type: 'room', id: 3 }] })));
  expect(host.textContent).not.toContain('Searching campus inventory');
  expect(host.querySelector('[data-block="H"]').getAttribute('aria-pressed')).toBe('true');
});
