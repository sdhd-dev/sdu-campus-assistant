import roomAtlas from './roomAtlas.json';
// Conceptual 2D navigation graph, not surveyed indoor pedestrian pathways.
// Coordinates match CampusMap SVG viewBox. Distances are schematic, never meters.
export const ROUTE_NODES = {
  MAIN:[434,1020], A:[350,989], B:[340,1035], C:[405,975],
  D:[365,846], E:[365,696], F:[365,531], G:[365,363], H:[365,221], I:[365,65],
  BARREL_A:[407,906], BARREL_B:[381,844], BARREL_C:[407,775], BARREL_D:[381,696],
  CANTEEN:[415,537], ENTRANCE_G:[390,280], ENTRANCE_I:[390,43],
  H0:[365,1000], H1:[365,930], H2:[365,880], H3:[365,812], H4:[365,760],
  H5:[365,696], H6:[365,610], H7:[365,531], H8:[365,450], H9:[365,363],
  H10:[365,280], H11:[365,221], H12:[365,135], H13:[365,65]
};
const edges = [
  ['MAIN','H0'],['A','H0'],['B','H0'],['C','H0'],
  ...Array.from({length:13},(_,i)=>[`H${i}`,`H${i+1}`]),
  ['D','H2'],['E','H5'],['F','H7'],['G','H9'],['H','H11'],['I','H13'],
  ['BARREL_A','H1'],['BARREL_B','H2'],['BARREL_C','H4'],['BARREL_D','H5'],
  ['CANTEEN','H7'],['ENTRANCE_G','H10'],['ENTRANCE_I','H13']
];
const graph = {};
for (const [a,b] of edges) {
  const length = Math.hypot(ROUTE_NODES[a][0]-ROUTE_NODES[b][0],ROUTE_NODES[a][1]-ROUTE_NODES[b][1]);
  (graph[a] ||= []).push([b,length]);(graph[b] ||= []).push([a,length]);
}
export function findSchematicRoute(from,to) {
  if (!ROUTE_NODES[from] || !ROUTE_NODES[to]) return null;
  const dist = {[from]:0}, previous={}, remaining=new Set(Object.keys(ROUTE_NODES));
  while(remaining.size) {
    const current=[...remaining].reduce((a,b)=>dist[a]===undefined ? b : dist[b]===undefined ? a : dist[a]<=dist[b] ? a : b);
    if (dist[current]===undefined) break;
    remaining.delete(current);
    if(current===to) break;
    for(const [n,w] of graph[current]||[]) {
      if(!remaining.has(n)) continue;
      const alt=dist[current]+w;
      if(dist[n]===undefined||alt<dist[n]) {dist[n]=alt;previous[n]=current;}
    }
  }
  if (dist[to]===undefined) return null;
  const path=[to]; while(path[0]!==from) path.unshift(previous[path[0]]);
  return {nodes:path, points:path.map(id=>ROUTE_NODES[id]), steps:[`Start: ${routeName(from)}`,...path.filter(id=>!id.startsWith('H')).slice(1).map(id=>`Continue to ${routeName(id)}`),`Destination: ${routeName(to)}`]};
}
export function routeName(id){return ({MAIN:'Main entrance',ENTRANCE_G:'Entrance G',ENTRANCE_I:'Entrance I',CANTEEN:'SDU Food Point'})[id] || (id.startsWith('BARREL_') ? `Barrel ${id.slice(-1)}` : `Block ${id}`)}
export function targetNode(place) {
 if(!place?.map) return null;
 const m=place.map;
 if(m.barrel_code) return `BARREL_${m.barrel_code}`;
 if(m.element==='canteen') return 'CANTEEN';
 if(m.element==='library-area') return 'B';
 if(m.element==='near-entrance:G') return 'ENTRANCE_G';
 if(m.element?.startsWith('barrel:')) return `BARREL_${m.element.split(':')[1]}`;
 if(m.element?.startsWith('entrance:')) return m.element==='entrance:MAIN'?'MAIN':`ENTRANCE_${m.element.split(':')[1]}`;
 if(m.entrance_code && place.type==='entrance') return m.entrance_code==='MAIN'?'MAIN':`ENTRANCE_${m.entrance_code}`;
 return m.block_code || (m.element?.startsWith('block:') ? m.element.split(':')[1] : null) || place.block?.code || null;
}


// Room coordinates are transformed from provisional 3D polygons onto the schematic SVG.
const roomIndex = new Map(roomAtlas.map(room => [room.id.toUpperCase(), room]));
export function roomByCode(code, inventory = []) {
  const key = String(code || '').trim().toUpperCase();
  const normalized = key.replace(/[\s._-]+/g, '');
  const known = roomIndex.get(key) || roomIndex.get(normalized);
  if (known) return known;
  const record = inventory.find(r => r.code === normalized);
  return record && ROUTE_NODES[record.block] ? { id: record.code, block: record.block, floor: String(record.floor),
    svg: null, world: null, provisional: true, inventoryOnly: true } : null;
}
export function findRoomToRoomRoute(start, destination, inventory = []) {
  const startRoom = roomByCode(start, inventory), endRoom = roomByCode(destination, inventory);
  if (!startRoom || !endRoom) return null;
  const base = findSchematicRoute(startRoom.block, endRoom.block);
  if (!base) return null;
  const center = room => room.svg ? [room.svg[0]+room.svg[2]/2, room.svg[1]+room.svg[3]/2] : ROUTE_NODES[room.block];
  const begin=center(startRoom), finish=center(endRoom);
  const nodes=base.nodes;
  // Via schematic block corridor nodes. This is NOT a survey of real doors/stairs.
  const points=[begin,...base.points,finish];
  const floorChange=startRoom.floor===endRoom.floor ? null : `${startRoom.floor} → ${endRoom.floor}`;
  const steps=[`Start in room ${startRoom.id}, floor ${startRoom.floor}`,
     `Head toward the central corridor from Block ${startRoom.block}`,
     ...nodes.filter(n=>['D','E','F','G','H','I'].includes(n)&&n!==startRoom.block&&n!==endRoom.block).map(n=>`Pass the Block ${n}`),
     ...(floorChange?[`Floor change: ${startRoom.floor} → ${endRoom.floor}. Stair and elevator locations are not recorded; check campus signs or ask staff.`]:[]),
     `Landmark: Block ${endRoom.block}`,`Destination room ${endRoom.id}, floor ${endRoom.floor}`];
  const blockOnly = Boolean(startRoom.inventoryOnly || endRoom.inventoryOnly);
  if (blockOnly) steps.push('Only the building location is available. The exact path to the room door is not recorded.');
  return {...base,points,steps,fromRoom:startRoom,toRoom:endRoom, floorChange, schematic:true, blockOnly};
}

export function navigationSteps(route, preference = 'BRIEF') {
  if (!route) return [];
  if (preference === 'DETAILED') return route.steps;
  if (route.fromRoom) return [route.steps[0], ...(route.floorChange ? [`Destination floor: ${route.toRoom.floor}. Floor-change location is not recorded.`] : []),
    `Destination: Block ${route.toRoom.block}, room ${route.toRoom.id}, floor ${route.toRoom.floor}`,
    ...(route.blockOnly ? ['Building location only; the path to the room door is not recorded.'] : [])];
  return [route.steps[0], route.steps.at(-1)];
}
