import { expect, test } from 'vitest';
import atlas from './roomAtlas.json';
import { roomByCode, findSchematicRoute, findRoomToRoomRoute } from './routeGraph.js';
test('room identity and known coordinates remain available without alias collisions', () => {
  expect(new Set(atlas.map(r => r.id)).size).toBe(atlas.length);
  for (const room of atlas) expect(roomByCode(room.id)).toBe(room);
  expect(roomByCode(' f-107 ')).toBe(roomByCode('F107'));
});
test('routes recalculate both endpoints and handle invalid and identical rooms', () => {
  const route = findRoomToRoomRoute('F107', 'I201');
  expect(route.fromRoom.id).toBe('F107'); expect(route.toRoom.id).toBe('I201');
  expect(route.floorChange).toBeTruthy();
  expect(findRoomToRoomRoute('F108', 'I202').points).not.toEqual(route.points);
  expect(findRoomToRoomRoute('invalid', 'I201')).toBeNull();
  expect(findRoomToRoomRoute('F107', 'F107').fromRoom.id).toBe('F107');
  expect(findSchematicRoute('invalid', 'I')).toBeNull();
});
test('D201-D204 remain explicitly provisional without invented world coordinates', () => {
  for (const id of ['D201','D202','D203','D204']) {
    expect(roomByCode(id).provisional).toBe(true);
    expect(roomByCode(id).world).toBeNull();
  }
});
