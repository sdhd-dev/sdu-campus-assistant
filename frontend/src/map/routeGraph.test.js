import { expect, test } from 'vitest';
import atlas from './roomAtlas.json';
import { roomByCode, findSchematicRoute, findRoomToRoomRoute, navigationSteps, targetNode } from './routeGraph.js';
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
test('source-listed rooms without geometry route only to known buildings', () => {
  const inventory = [{ code: 'A210', block: 'A', floor: 2 }, { code: 'H001', block: 'H', floor: 0 }, { code: 'I104', block: 'I', floor: 1 }];
  const route = findRoomToRoomRoute('A210', 'H001', inventory);
  expect(route.blockOnly).toBe(true);
  expect(route.toRoom.world).toBeNull(); expect(route.toRoom.svg).toBeNull();
  expect(route.toRoom.floor).toBe('0');
  expect(route.steps.join(' ')).toContain('not recorded');
  expect(findRoomToRoomRoute('F107', 'I104', inventory)).not.toBeNull();
  expect(findRoomToRoomRoute('F107', 'A999', inventory)).toBeNull();
  expect(roomByCode('A210')).toBeNull();
});
test('brief and detailed directions differ without dropping uncertainty', () => {
  const route = findRoomToRoomRoute('F107', 'I201');
  expect(navigationSteps(route, 'DETAILED')).toEqual(route.steps);
  expect(navigationSteps(route, 'BRIEF').length).toBeLessThan(route.steps.length);
  const limited = findRoomToRoomRoute('F107', 'A210', [{ code: 'A210', block: 'A', floor: 2 }]);
  expect(navigationSteps(limited).join(' ')).toContain('not recorded');
});
test('recorded landmark areas can be destinations while an unknown map binding cannot', () => {
  const library = targetNode({ type: 'place', map: { element: 'library-area' } });
  expect(findSchematicRoute('MAIN', library).nodes.at(-1)).toBe('B');
  const nearEntrance = targetNode({ type: 'place', map: { element: 'near-entrance:G' } });
  expect(findSchematicRoute('MAIN', nearEntrance).nodes.at(-1)).toBe('ENTRANCE_G');
  expect(targetNode({ type: 'place', map: { element: 'unknown' } })).toBeNull();
});
