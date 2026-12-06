// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import HomePanel from './HomePanel.jsx';
import ChatPanel from './ChatPanel.jsx';
import PersonCard from './campus/PersonCard.jsx';
import { RoomDescription } from './campus/PlaceDetails.jsx';
import { apiRequest, chatRequest } from './auth.js';
vi.mock('./auth.js', () => ({ SESSION_EXPIRED: 'Expired', apiRequest: vi.fn(), chatRequest: vi.fn() }));
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
let root, host;
beforeEach(() => { vi.clearAllMocks(); host = document.createElement('div'); document.body.append(host); root = createRoot(host); apiRequest.mockResolvedValue({ response: { ok: true }, data: { quick_places: [] } }); });
afterEach(async () => { await act(async () => root.unmount()); host.remove(); });
test('home shortcuts adapt to the saved role without granting permissions', async () => {
  await act(async () => root.render(<HomePanel session={{ profile_type: 'STUDENT' }} />));
  expect(host.textContent).toContain('Student essentials');
  expect(host.querySelector('.home-grid a').getAttribute('href')).toBe('#search');
  await act(async () => root.render(<HomePanel session={{ profile_type: 'STAFF', can_view_directory: true }} />));
  expect(host.textContent).toContain('Staff workspace');
  expect(host.querySelector('.home-grid a').getAttribute('href')).toBe('#directory');
  await act(async () => root.render(<HomePanel session={{ profile_type: 'VISITOR' }} />));
  expect(host.textContent).toContain('Explore SDU');
  expect(host.querySelector('.home-grid a').getAttribute('href')).toBe('#tour');
  expect(host.querySelector('a[href="#directory"]')).toBeNull();
  expect(host.textContent).not.toContain('Find a teacher');
});
test('verified students see directory and a suggestion to connect their portal', async () => {
  await act(async () => root.render(<HomePanel session={{ profile_type: 'STUDENT', can_view_directory: true }} />));
  expect(host.textContent).toContain('Connect your student portal');
  expect(host.querySelector('a[href="#directory"]')).not.toBeNull();
  expect(host.querySelector('a[href="#student"]')).not.toBeNull();
});
test('chat hands an inventory destination to the route planner', async () => {
  chatRequest.mockResolvedValue({ response: { ok: true }, data: { status: 'answered', reply: 'A source-listed office.', context: { type: 'room', id: 7 },
    results: [{ type: 'room', id: 7, code: 'A210' }], navigation_targets: [{ type: 'room', id: 7, label: 'A210' }] } });
  await act(async () => root.render(<ChatPanel csrfToken="fixture" onSignedOut={() => {}} />));
  await act(async () => host.querySelector('.chat-suggestions button').click());
  const target = host.querySelector('[aria-label="Маршруты к найденным местам"] a');
  expect(target.getAttribute('href')).toBe('#/map?type=room&id=7&navigate=1');
});
test('staff contacts keep values readable without exposing source metadata', async () => {
  const person = { name: 'Synthetic staff fixture', role: 'STAFF', offices: [{ id: 1, source_room: 'F206', room: { id: 7, block: 'F', floor: 2 }, faculty: { code: 'BLOCK_F', name: 'Block F' }, position: 'Lecturer', map_available: true }] };
  await act(async () => root.render(<PersonCard person={person} />));
  expect(host.textContent).toContain('Contact details unavailable.');
  expect(host.textContent).toContain('F206');
  expect(host.textContent).not.toContain('BLOCK_F');
  await act(async () => root.render(<PersonCard person={{ ...person, contacts: [{ label: 'Email', value: 'office@example.invalid', source: 'Synthetic fixture' }] }} />));
  expect(host.textContent).toContain('office@example.invalid');
  expect(host.textContent).not.toContain('Source:');
  expect(host.textContent).not.toContain('Source: Synthetic fixture');
});
test('a single suggested teacher requires selection before showing a route', async () => {
  const person = { type: 'person', id: 296, name: 'Ali Baigelenov', offices: [{ source_room: 'I308' }] };
  chatRequest.mockResolvedValueOnce({ response: { ok: true }, data: { status: 'clarification', reply: 'Подтвердите имя.',
    context: null, results: [person], navigation_targets: [], data_sources: [{ label: 'Staff Directory: Ali Baigelenov', detail: 'Synthetic uploaded directory' }] } })
    .mockResolvedValueOnce({ response: { ok: true }, data: { status: 'answered', reply: 'Ali Baigelenov — I308.',
      context: { type: 'person', id: 296 }, results: [person], navigation_targets: [{ type: 'room', id: 7, label: 'Ali Baigelenov — I308' }] } });
  await act(async () => root.render(<ChatPanel csrfToken="fixture" onSignedOut={() => {}} />));
  await act(async () => host.querySelector('.chat-suggestions button').click());
  expect(host.textContent).not.toContain('Загруженные данные');
  expect(host.textContent).not.toContain('Synthetic uploaded directory');
  expect(host.querySelector('[aria-label="Маршруты к найденным местам"]')).toBeNull();
  const choice = host.querySelector('.chat-choices button');
  expect(choice.textContent).toContain('Ali Baigelenov · I308');
  await act(async () => choice.click());
  expect(chatRequest.mock.calls[1][1].selection).toEqual({ type: 'person', id: 296 });
  expect(host.querySelector('[aria-label="Маршруты к найденным местам"] a').getAttribute('href')).toContain('navigate=1');
  expect(host.querySelector('.chat-reference a').getAttribute('href')).toContain('Ali+Baigelenov');
});
test('Services replies keep useful facts and follow-ups without raw provenance', async () => {
  chatRequest.mockResolvedValue({ response: { ok: true }, data: { status: 'answered', reply: 'SSC: 09:00–18:00. fixture@example.invalid.',
    context: { type: 'place', id: 9 }, results: [{ type: 'place', id: 9, code: 'student-service-center', name: 'Student Service Center', is_service: true }],
    data_sources: [{ label: 'Services: Student Service Center', detail: 'Synthetic service card' }] } });
  await act(async () => root.render(<ChatPanel csrfToken="fixture" onSignedOut={() => {}} />));
  await act(async () => host.querySelector('.chat-suggestions button').click());
  expect(host.textContent).toContain('09:00–18:00');
  expect(host.textContent).not.toContain('Synthetic service card');
  expect([...host.querySelectorAll('.chat-suggestions button')].map(b => b.textContent)).toContain('Как связаться?');
});

test('generated room notes are omitted while real descriptions remain visible', async () => {
  const description = 'Room F206, Block F, floor 2. Listed in the provisional SDU 3D reconstruction; use and exact location require verification.';
  await act(async () => root.render(<RoomDescription place={{ type: 'room', description }} />));
  expect(host.textContent).toBe('');
  await act(async () => root.render(<RoomDescription place={{ type: 'room', description: 'A laboratory for 3D printing and student projects.' }} />));
  expect(host.textContent).toContain('A laboratory for 3D printing and student projects.');
});
