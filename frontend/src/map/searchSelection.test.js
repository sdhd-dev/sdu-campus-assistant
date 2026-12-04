import { expect, test } from 'vitest';
import { automaticSelection } from './searchSelection.js';
test('ambiguous exact locations require a choice', () => {
  expect(automaticSelection({ count: 2, results: [{ type: 'room', exact_match: true }, { type: 'place', exact_match: true }] })).toBeNull();
});
test('people and unmapped facilities cannot be auto-selected', () => {
  for (const item of [{ type: 'person' }, { type: 'place', map_available: false }]) expect(automaticSelection({ count: 1, results: [item] })).toBeNull();
});
test('partial matches and incomplete exact groups require a choice', () => {
  expect(automaticSelection({ count: 2, results: [{ type: 'room' }, { type: 'room' }] })).toBeNull();
  expect(automaticSelection({ count: 2, next_page: 2, results: [{ type: 'room', exact_match: true }] })).toBeNull();
});
