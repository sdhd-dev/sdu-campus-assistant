import { expect, test } from 'vitest';
import '../../public/campus/3d/floor-visibility.js';

const { normalize, matches } = globalThis.SduFloorVisibility;

test('wings, entrance and legacy floor tags use one floor filter', () => {
  for (const field of ['wing_level', 'entry_level', 'floor']) {
    expect(matches({ [field]: '2' }, '2')).toBe(true);
    expect(matches({ [field]: '2' }, '1')).toBe(false);
  }
});

test('basement zero is retained and third-floor shared parts match both subdivisions', () => {
  expect(normalize(0)).toBe('0');
  expect(matches({ wing_level: 0 }, '0')).toBe(true);
  expect(matches({ entry_level: '3' }, '3A')).toBe(true);
  expect(matches({ entry_level: 3 }, '3B')).toBe(true);
  expect(matches({ wing_level: '3A' }, '3B')).toBe(false);
});

test('shared structure remains available on every floor', () => {
  for (const floor of ['0', '1', '2', '3A', '3B', '4']) {
    expect(matches({}, floor)).toBe(true);
    expect(matches({ floor: 'all' }, floor)).toBe(true);
  }
});

test('All restores existing barrel parts and leaves metadata untouched', () => {
  const barrel = Object.freeze({ block: 'barrel_A', wing_level: '1' });
  expect(matches(barrel, '2')).toBe(false);
  expect(matches(barrel, 'all')).toBe(true);
  expect(matches(barrel, '1')).toBe(true);
  expect(barrel).toEqual({ block: 'barrel_A', wing_level: '1' });
});

test('invalid floor values are rejected instead of changing visibility', () => {
  for (const floor of [null, '', '9', 'basement']) expect(normalize(floor)).toBeNull();
});
