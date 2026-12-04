import roomAtlas from './map/roomAtlas.json';
import CampusPhotoUpload from './campus/CampusPhotoUpload.jsx';
import RoomDescriptionSuggest from './campus/RoomDescriptionSuggest.jsx';
import {findSchematicRoute,targetNode,routeName,findRoomToRoomRoute,roomByCode} from './map/routeGraph.js';
import FacilityCard from './campus/FacilityCard.jsx';
import PersonCard, { RoomPeople } from './campus/PersonCard.jsx';
import { useEffect, useRef, useState } from 'react';
import { apiRequest, locationRequest, searchRequest, SESSION_EXPIRED } from './auth.js';
import CampusMap, { MAP_BLOCKS, MAP_ENTRANCES } from './map/CampusMap.jsx';
import './map/map.css';
import { automaticSelection } from './map/searchSelection.js';
import { FacultyInfo, RoomDescription, EntranceDescription } from './campus/PlaceDetails.jsx';


// Public area aliases use the same selection flow as room numbers.
const SPECIAL_PLACES = [
  { name: 'Red Hall', aliases: ['red hall','redhall'], block: 'A' },
  { name: 'Mini Red Hall', aliases: ['mini red hall','miniredhall'], block: 'G' },
  { name: 'SDU Food Point', aliases: ['sdu food point','food point','canteen','cafeteria'], block: 'F' },
  { name: 'SDU Market', aliases: ['sdu market','market','shop'], block: 'F' },
  { name: 'Library', aliases: ['library','sdu library'], block: 'B' },
  { name: 'Medical Center', aliases: ['medical center','clinic'], block: 'G' },
];
const normalized = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g,'');
function findSpecialPlace(value) {
  const token = normalized(value);
  return SPECIAL_PLACES.find(p => p.aliases.some(alias => normalized(alias) === token || normalized(p.name) === token)) || null;
}

const entryName = code => ({ MAIN: 'Main entrance', G: 'Entrance G', I: 'Entrance I' })[code] || (code ? `Entrance ${code}` : 'Entrance not recorded');
export function mapHash(type, key) {
  return `/map?${new URLSearchParams(['room', 'place'].includes(type) ? { type, id: String(key) } : { type, code: key })}`;
}
const kindName = { CLASSROOM: 'Classroom', STAFF_OFFICE: 'Staff office', BARREL: 'Lecture hall', UNKNOWN: 'Room type not confirmed' };
function placeTitle(place) {
  if (place.type === 'place') return place.name;
  if (place.kind === 'BARREL' && place.name) return `${place.name.replace(/^Бочка\s+/i, 'Barrel ')} — ${place.code}`;
  if (place.type === 'room') return `${place.map.barrel_code ? `Barrel ${place.map.barrel_label} — ` : ''}${place.code}`;
  return place.type === 'entrance' ? entryName(place.code) : `Block ${place.code}`;
}

export default function MapPanel({ hash, onSignedOut }) {
  const parameterString = hash.split('?')[1] || '';
  const [selection, setSelection] = useState({ status: 'empty' });
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState({ status: 'empty' });
  const [search, setSearch] = useState(null);
  const [searchAttempt, setSearchAttempt] = useState(0);
  const [barrelChoice, setBarrelChoice] = useState(null);
  const [barrelCatalog, setBarrelCatalog] = useState({ status: 'loading' });
  const [catalogAttempt, setCatalogAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setBarrelCatalog({ status: 'loading' });
    apiRequest('campus/catalog', { signal: controller.signal }).then(({ response, data }) => {
      if (controller.signal.aborted) return;
      if (response.status === 401) { onSignedOut(SESSION_EXPIRED); return; }
      if (!response.ok || !Array.isArray(data.barrels)) throw new Error();
      setBarrelCatalog({ status: 'ready', rooms: data.barrels, places: data.places || [] });
    }).catch(() => { if (!controller.signal.aborted) setBarrelCatalog({ status: 'error' }); });
    return () => controller.abort();
  }, [catalogAttempt, onSignedOut]);
  const mapMode = /^#?\/?tour(?:\?|$)/.test(hash) ? 'tour' : 'navigator';
  function switchMode(mode) {
    setThreeReady(false); setThreeInside(false);
    window.location.hash = `/${mode === 'tour' ? 'tour' : 'map'}${parameterString ? `?${parameterString}` : ''}`;
  }
  const [specialFocus, setSpecialFocus] = useState(null);
  const threeFrame = useRef(null);
  const [threeReady, setThreeReady] = useState(false);
  const [threeFloor, setThreeFloor] = useState('1');
  const [threeVisibilityFloor, setThreeVisibilityFloor] = useState('all');
  const [threeRoom, setThreeRoom] = useState(null);
  const [threeInside, setThreeInside] = useState(false);
  const [threeNotice, setThreeNotice] = useState('');
  const [atlasSelected, setAtlasSelected] = useState('');
  const [routeRoomRecord, setRouteRoomRecord] = useState(null);
  const [atlasSearchFeedback, setAtlasSearchFeedback] = useState('');
  const sendThree = (type, parameters = {}) => {
    if (!threeFrame.current?.contentWindow) return;
    threeFrame.current.contentWindow.postMessage({source:'sdu-campus-assistant', type, ...parameters}, window.location.origin);
  };
  useEffect(() => {
    const receive = event => {
      if (event.origin !== window.location.origin || event.source !== threeFrame.current?.contentWindow) return;
      const data = event.data;
      if (data?.source !== 'sdu-3d-viewer') return;
      if (data.type === 'catalog') setThreeReady(true);
      if (data.type === 'visibility-changed' && ['all', '0', '1', '2', '3A', '3B', '4'].includes(data.floor)) {
        setThreeVisibilityFloor(data.floor);
      }
      if (data.type === 'room-focused') setThreeNotice(data.hasGeometry ? '' : 'This room is in the catalog, but its exact 3D position has not been verified.');
      if (data.type === 'selected') {
        setThreeRoom(data.location || null);
        setThreeNotice(data.location?.walkable === false ? 'For this location, the 3D interior is not available.' : '');
      }
      if (data.type === 'entered') { setThreeInside(true); setThreeNotice('Inside the room: click the 3D scene and use WASD or arrow keys.'); }
      if (data.type === 'exited') { setThreeInside(false); setThreeNotice(''); }
      if (data.type === 'unavailable') setThreeNotice(data.message || '3D room geometry is unavailable.');
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, []);

  const [routeStart,setRouteStart] = useState('MAIN');
  const [roomStartInput,setRoomStartInput] = useState('F107');
  const [roomEndInput,setRoomEndInput] = useState('I201');
  const [routeChoice,setRouteChoice] = useState('room');
  const [routeEnabled,setRouteEnabled] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [buildings, setBuildings] = useState({ status: 'loading' });
  const [buildingAttempt, setBuildingAttempt] = useState(0);
  const chooser = useRef(null);
  useEffect(() => { if (barrelChoice) chooser.current?.focus({ preventScroll: false }); }, [barrelChoice]);
  const heading = useRef(null);
  const scroller = useRef(null);
  const searchController = useRef(null);
  const selectionController = useRef(null);
  const selectedRoomCode = useRef(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => {
    const controller = new AbortController();
    setBuildings({ status: 'loading' });
    apiRequest('campus/blocks', { signal: controller.signal }).then(({ response, data }) => {
      if (controller.signal.aborted) return;
      if (response.status === 401) { onSignedOut(SESSION_EXPIRED); return; }
      if (!response.ok || !Array.isArray(data.blocks)) throw new Error('Building details unavailable');
      setBuildings({ status: 'ready', blocks: data.blocks });
    }).catch(() => { if (!controller.signal.aborted) setBuildings({ status: 'error' }); });
    return () => controller.abort();
  }, [buildingAttempt, onSignedOut]);
  useEffect(() => {
    const controller = new AbortController();
    searchController.current?.abort();
    setResults(current => current.status === 'loading' ? { status: 'empty' } : current);
    selectionController.current = controller;
    if (!parameterString) { setSelection({ status: 'empty' }); return () => controller.abort(); }
    setSelection({ status: 'loading' });
    locationRequest(new URLSearchParams(parameterString), { signal: controller.signal }).then(({ response, data }) => {
      if (controller.signal.aborted) return;
      if (response.status === 401) { onSignedOut(SESSION_EXPIRED); return; }
      if (response.status === 404 || response.status === 400) {
        setSelection({ status: 'unknown', message: data.detail }); return;
      }
      if (!response.ok || !data.map) throw new Error('Location unavailable');
      setAtlasSelected(''); setSpecialFocus(null);
      if (data.type === 'room' && selectedRoomCode.current !== data.code) setRoomEndInput(data.code);
      selectedRoomCode.current = data.type === 'room' ? data.code : null;
      setSelection({ status: 'ready', place: data });
    }).catch(() => { if (!controller.signal.aborted) setSelection({ status: 'error' }); });
    return () => controller.abort();
  }, [parameterString, attempt, onSignedOut, mapMode]);
  useEffect(() => {
    const controller = new AbortController();
    searchController.current = controller;
    if (!search?.trim()) { setResults({ status: 'empty' }); return () => controller.abort(); }
    selectionController.current?.abort();
    setAtlasSelected(''); setRouteRoomRecord(null); setAtlasSearchFeedback('');
    setSelection({ status: 'empty' });
    setResults({ status: 'loading' });
    const named = findSpecialPlace(search);
    setSpecialFocus(named);
    searchRequest(search, 1, { signal: controller.signal }).then(async ({ response, data }) => {
      if (controller.signal.aborted) return;
      if (response.status === 401) { onSignedOut(SESSION_EXPIRED); return; }
      if (!response.ok || !Array.isArray(data.results)) throw new Error('Search unavailable');
      setResults({ status: 'ready', data });
      const item = automaticSelection(data);
      const exactAtlas = roomByCode(search);
      if (item) {
        choose(item.type, ['room', 'place'].includes(item.type) ? item.id : item.code, true);
      } else if (exactAtlas) {
        setAtlasSelected(exactAtlas.id);
        setThreeFloor(exactAtlas.floor);
        setAtlasSearchFeedback('');
        const lookup = await locationRequest(new URLSearchParams({ type: 'room', code: exactAtlas.id }), { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (lookup.response.status === 401) { onSignedOut(SESSION_EXPIRED); return; }
        if (lookup.response.ok && lookup.data?.id) choose('room', lookup.data.id, true);
        else setAtlasSearchFeedback('Room found in the 3D atlas. Run seed_3d_rooms in Django to enable its photo and detail card.');
      } else if (named && !data.count) {
        const matchPlace = (barrelCatalog.places || []).find(p => normalized(p.name) === normalized(named.name));
        if (matchPlace) choose('place', matchPlace.id, true);
        else choose('block', named.block, true);
      }
    }).catch(() => { if (!controller.signal.aborted) setResults({ status: 'error' }); });
    return () => controller.abort();
  }, [search, searchAttempt, onSignedOut]);
  function choose(type, key, fromSearch = false) {
    if (!fromSearch) { searchController.current?.abort(); setSearch(null); setResults({ status: 'empty' }); }
    if (type !== 'room') { setAtlasSelected(''); if (routeChoice === 'room') setRouteEnabled(false); }
    if (type === 'barrel') { setBarrelChoice(key); return; }
    setBarrelChoice(null);
    window.location.hash = mapHash(type, key).replace('/map?', mapMode === 'tour' ? '/tour?' : '/map?');
    setAttempt(value => value + 1); // Also reload when the selected hash is unchanged.
  }
  function reset() {
    setZoom(1);
    scroller.current?.scrollTo({ top: 0, left: 0 });
  }
  const place = selection.status === 'ready' ? selection.place : null;
  const mapped = place?.map;
  // The 2D location result and the 3D viewer share the same selected classroom.
  // 2D room rectangles are derived from the provisional 3D room bounds, not measured floor plans.
  useEffect(() => {
    if (mapMode !== 'tour' || !threeReady) return;
    const code = routeEnabled && route?.toRoom?.id || (place?.type === 'room' && place.code) || atlasSelected;
    if (code && roomByCode(code)) {
      const room=roomByCode(code);
      if (room.provisional) { setThreeRoom(null); setThreeNotice(`Room ${room.id} is placed provisionally in 2D; no verified 3D geometry is available.`); sendThree('room-route',{clear:true}); return; }
      setThreeRoom({id:room.id,label:room.id,floor:room.floor,walkable:true});
      setThreeVisibilityFloor(room.floor);
      sendThree('floor', {floor:room.floor});
      sendThree('focus', {room:room.id});
    } else if (specialFocus) {
      setThreeRoom(null);
      sendThree('focus', {place:specialFocus.name, block:specialFocus.block});
    } else if (place?.type === 'block' && place.code) {
      setThreeRoom(null);
      sendThree('focus', {block:place.code});
    } else if (place?.type === 'place' && (place.name || place.code)) {
      setThreeRoom(null);
      sendThree('focus', {place:place.name || place.code});
    }
  }, [mapMode, threeReady, place?.code, place?.id, atlasSelected, specialFocus, routeEnabled, roomEndInput]);

  useEffect(() => {
    if (place?.type !== 'room' || !place.code) return;
    const room=roomByCode(place.code);
    if (room?.floor && room.floor !== threeFloor) setThreeFloor(room.floor);
  }, [place?.code, place?.type]);
  const routeEnd = targetNode(place);
  const roomDestination = roomByCode(roomEndInput);
  const roomOrigin = roomByCode(roomStartInput);
  const route = routeEnabled && selection.status !== 'loading' && results.status !== 'loading' ? (routeChoice === 'room'
    ? roomDestination && roomOrigin ? findRoomToRoomRoute(roomOrigin.id,roomDestination.id) : null
    : routeEnd ? findSchematicRoute(routeStart,routeEnd) : null) : null;
  const currentModelRoom = mapMode === 'tour' && threeRoom?.walkable ? threeRoom.id : '';
  const photoRoomCode = currentModelRoom || route?.toRoom?.id || atlasSelected || (place?.type === 'room' ? place.code : '');
  useEffect(() => {
    const roomCode = photoRoomCode;
    if (!roomCode || !roomByCode(roomCode)) {setRouteRoomRecord(null);return;}
    const controller=new AbortController();
    setRouteRoomRecord(null);
    locationRequest(new URLSearchParams({type:'room',code:roomCode}),{signal:controller.signal})
      .then(({response,data})=>{if(!controller.signal.aborted)setRouteRoomRecord(response.ok&&data?.id?data:null)})
      .catch(()=>{if(!controller.signal.aborted)setRouteRoomRecord(null)});
    return ()=>controller.abort();
  }, [photoRoomCode]);
  const selectedPhotoRoom = currentModelRoom
    ? (routeRoomRecord?.code === currentModelRoom ? routeRoomRecord : null)
    : routeEnabled && route?.toRoom ? routeRoomRecord : (place?.type==='room' ? place : routeRoomRecord);

  useEffect(() => {
    if(mapMode !== 'tour' || !threeReady) return;
    if(route?.fromRoom && route?.toRoom && !route.fromRoom.provisional && !route.toRoom.provisional) {
      sendThree('focus',{room:route.toRoom.id});
      sendThree('room-route',{from:route.fromRoom.id,to:route.toRoom.id,nodes:route.nodes});
    } else {
      sendThree('room-route',{clear:true});
    }
  }, [mapMode, threeReady, route?.fromRoom?.id, route?.toRoom?.id, routeEnabled]);
  // Routes may be entered directly, even if no backend search has been performed.
  const highlightedRoom = currentModelRoom || (routeEnabled && route?.toRoom ? route.toRoom.id : (place?.type==='room' ? place.code : atlasSelected));
  const highlightedBlock = routeEnabled && route?.toRoom ? route.toRoom.block : mapped?.block_code || roomByCode(atlasSelected)?.block;
  useEffect(() => {
    if(routeEnabled && mapMode==='navigator' && route?.toRoom?.floor) setThreeFloor(route.toRoom.floor);
  },[routeEnabled, mapMode, route?.toRoom?.floor]);
  const missingBlock = mapped?.block_code && !MAP_BLOCKS.includes(mapped.block_code);
  const missingEntry = mapped?.entrance_code && !MAP_ENTRANCES.includes(mapped.entrance_code);
  return <section className="panel map-panel" lang="en" aria-labelledby="map-title">
    <p className="eyebrow">Campus explorer</p>
    <h1 id="map-title" tabIndex="-1" ref={heading}>{mapMode === 'tour' ? 'Campus Tour' : 'Navigator'}</h1>
    <p className="card-description">Explore campus blocks, entrances and barrel halls. Room outlines are approximate projections from the 3D reconstruction, not surveyed floor plans.</p>
    <form className="home-search" role="search" onSubmit={event => {
      event.preventDefault(); setSearch(query.trim()); setSearchAttempt(value => value + 1);
    }}>
      <label className="sr-only" htmlFor="map-query">Room, block, place or staff name</label>
      <input id="map-query" value={query} onChange={event => setQuery(event.target.value)} maxLength={80}
        type="search" placeholder="F107, Red Hall, Mini Red Hall, SDU Food Point, Library…" />
      <button className="submit-button" type="submit">Search</button>
    </form>
    <div className="map-search-feedback" aria-live="polite">
      {results.status === 'empty' && <p>Search rooms from the campus inventory, or select a block below.</p>}
      {results.status === 'loading' && <p role="status">Searching campus inventory…</p>}
      {results.status === 'error' && <div role="alert"><p>Search unavailable. Please try again.</p>
        <button className="secondary-button" onClick={() => setSearchAttempt(value => value + 1)}>Retry search</button></div>}
      {results.status === 'ready' && <>
        {!results.data.count && <p>{roomByCode(search) ? `Room ${roomByCode(search).id} is in the 3D atlas; checking its database record…` : specialFocus ? `${specialFocus.name} is available in the campus guide.` : 'No matches in the campus inventory. Try a room number or place name.'}</p>}
        {atlasSearchFeedback && <p className="map-notice">{atlasSearchFeedback}</p>}
        <ul className="map-search-results">{results.data.results.map(item => <li key={`${item.type}-${item.id}`}>
          {item.type === 'person' ? <PersonCard person={item} /> : item.map_available === false ? <span>{item.name} · Map location not recorded</span> : <a href={`#${mapHash(item.type, ['room', 'place'].includes(item.type) ? item.id : item.code)}`} onClick={event => {
            event.preventDefault(); choose(item.type, ['room', 'place'].includes(item.type) ? item.id : item.code);
          }}>
            {item.type === 'block' ? `Block ${item.code}` : item.type === 'place' ? item.name : item.code} · Show on map
          </a>}
        </li>)}</ul>
        {roomByCode(search) && <button type="button" className="secondary-button" onClick={()=>{setAtlasSelected(roomByCode(search).id);setThreeFloor(roomByCode(search).floor);}}>Locate {roomByCode(search).id} on map</button>}
        {specialFocus && <button type="button" className="secondary-button" onClick={()=> { const p=(barrelCatalog.places||[]).find(item=>normalized(item.name)===normalized(specialFocus.name)); if(p)choose('place',p.id,true);else choose('block',specialFocus.block,true); }}>Show {specialFocus.name} on map</button>}
        {results.data.next_page && <a href={`#search?${new URLSearchParams({q: search})}`}>View all search results</a>}
      </>}
    </div>
    <div className="sdu-feature-tabs" role="tablist" aria-label="Campus tools">
      <button type="button" role="tab" aria-selected={mapMode==='navigator'} className="sdu-feature-tab" onClick={()=>switchMode('navigator')}>
        <span className="sdu-tab-icon" aria-hidden="true">↗</span><span><strong>Navigator</strong><small>Find rooms and plan routes</small></span>
      </button>
      <button type="button" role="tab" aria-selected={mapMode==='tour'} className="sdu-feature-tab" onClick={()=>switchMode('tour')}>
        <span className="sdu-tab-icon" aria-hidden="true">◈</span><span><strong>Campus Tour</strong><small>Explore the interactive 3D campus</small></span>
      </button>
    </div>
    {mapMode === 'navigator' && <div className="sdu-floor-toolbar"><label>Map floor
      <select value={threeFloor} onChange={e=>{setThreeFloor(e.target.value);sendThree('floor',{floor:e.target.value})}}>
        {['0','1','2','3A','3B','4'].map(f=><option key={f} value={f}>{f === '0' ? 'Basement' : `Floor ${f}`}</option>)}
      </select></label><span>Room boundaries follow the provisional 3D atlas; dimensions require verification.</span></div>}
    {mapMode === 'navigator' && <section className="sdu-route-planner" aria-label="Campus route planner">
      <h2>Room-to-room directions</h2>
      <p>Enter a starting room and destination, such as F107 → I201. Routes are illustrative and use shared campus landmarks.</p>
      <div className="sdu-route-controls">
        <label>Starting point type
          <select value={routeChoice} onChange={e=>{setRouteChoice(e.target.value);setRouteEnabled(false)}}>
            <option value="room">From a room</option><option value="entrance">From an entrance or area</option>
          </select>
        </label>
        {routeChoice === 'room' ? <label>Starting room
          <input type="text" value={roomStartInput} list="sdu-route-rooms" onChange={e=>{setRoomStartInput(e.target.value)}}
            placeholder="F107" aria-label="Starting room number" />
          <datalist id="sdu-route-rooms">{roomAtlas.map(r=><option key={`${r.id}-${r.floor}`} value={r.id}>{`Block ${r.block}, floor ${r.floor}`}</option>)}</datalist>
        </label> : <label>Starting location
          <select value={routeStart} onChange={e=>setRouteStart(e.target.value)}>
            <option value="MAIN">Main entrance</option><option value="ENTRANCE_G">Entrance G</option><option value="ENTRANCE_I">Entrance I</option>
            <option value="CANTEEN">SDU Food Point</option><option value="BARREL_D">Barrel D</option>
            {MAP_BLOCKS.filter(c=>'DEFGHI'.includes(c)).map(c=><option key={c} value={c}>Block {c}</option>)}
          </select>
        </label>}
        {routeChoice === 'room' && <label>Destination room
          <input type="text" value={roomEndInput} list="sdu-route-rooms" placeholder="I201"
            onChange={e=>{setRoomEndInput(e.target.value)}} aria-label="Destination room number" />
        </label>}
        <button type="button" className="submit-button" disabled={!(routeChoice==='room' ? roomDestination && roomOrigin : routeEnd)}
          onClick={()=>setRouteEnabled(true)}>Show route</button>
        <button type="button" className="secondary-button" onClick={()=>setRouteEnabled(false)}>Clear</button>
      </div>
      {routeChoice==='room' && !roomOrigin && <p className="map-notice">Starting room not found. Try F107.</p>}
      {routeChoice==='room' && !roomDestination && <p className="map-notice">Destination room not found. Try I201.</p>}
      {routeEnabled && route && <div className="sdu-route-details" aria-live="polite">
        <strong>{route.fromRoom ? `${route.fromRoom.id} → ${route.toRoom.id}` : `${routeName(routeStart)} → ${routeName(routeEnd)}`}</strong>
        <ol>{route.steps.map((step,i)=><li key={i}>{step}</li>)}</ol>
        {route.floorChange && <p><strong>Floor change:</strong> {route.floorChange}. Stair and elevator locations are not verified.</p>}
        <p>The blue line is a schematic route between campus areas, not a verified walkable path.</p>
      </div>}
      <p className="map-disclaimer">Prototype navigation. Room positions are approximate; doors, stairs, accessibility and travel distances require an on-site survey.</p>
    </section>}
    {mapMode === 'tour' ? <>
      <div className="sdu-minimal-3d-controls" aria-label="3D classroom controls">
        <label htmlFor="sdu-floor-select">3D floor
          <select id="sdu-floor-select" value={threeVisibilityFloor} disabled={!threeReady} onChange={event => {
            const floor = event.target.value;
            setThreeVisibilityFloor(floor);
            if (floor !== 'all') setThreeFloor(floor);
            sendThree('floor', {floor});
          }}>
            <option value="all">Show All Floors</option>
            <option value="0">0 · basement</option>
            <option value="1">1 floor</option>
            <option value="2">2 floor</option>
            <option value="3A">3A floor</option>
            <option value="3B">3B floor</option>
            <option value="4">4 floor</option>
          </select>
        </label>
        <button type="button" className="secondary-button" disabled={!threeReady} onClick={() => sendThree('show-all-floors')}>Show All Floors</button>
        <button type="button" className="secondary-button" disabled={!threeReady} onClick={() => { setThreeNotice(''); sendThree('reset'); }}>Reset View</button>
        <button type="button" className="submit-button" disabled={!threeReady || (!threeInside && (!threeRoom?.walkable || (threeVisibilityFloor !== 'all' && threeRoom.floor !== threeVisibilityFloor && !(threeRoom.floor === '3' && ['3A', '3B'].includes(threeVisibilityFloor)))))} onClick={() => {
          if (threeInside) { sendThree('exit'); return; }
          const code = threeRoom?.walkable ? threeRoom.id : null;
          if (!code) {setThreeNotice('Search for a room first.'); return;}
          setThreeNotice('Opening room…');
          sendThree('focus', {room:code, walk:true});
        }}>{threeInside ? '← Exit room' : 'Enter room →'}</button>
      </div>
      {route?.toRoom && <p className="sdu-selected-room" role="status">Route: <strong>{route.fromRoom.id} → {route.toRoom.id}</strong> · destination floor {route.toRoom.floor}</p>}
      {currentModelRoom && <p className="sdu-selected-room" role="status">Selected room <strong>{currentModelRoom}</strong> · block {roomByCode(currentModelRoom)?.block || 'unknown'} · floor {threeRoom.floor || 'unknown'}. 3D position is approximate.</p>}
      {threeNotice && <p className="map-disclaimer" role="status">{threeNotice}</p>}
      <iframe ref={threeFrame} className="sdu-3d-frame" title="Interactive SDU campus 3D model" src="/campus/3d/index.html?embed=1" loading="eager" allowFullScreen onLoad={() => {
        setThreeReady(false);
        queueMicrotask(()=>setThreeReady(true));
        setThreeInside(false);
        sendThree('floor', {floor:threeVisibilityFloor});
      }} />
      <p className="map-disclaimer">3D room highlighting is available where geometry exists. Click inside the model and use WASD to move.</p>
    </> : <>
    <div className={`map-columns${place?.type === 'place' ? ' facility-selection' : ''}`}>
      <div className="map-drawing">
        <div className="map-toolbar" role="group" aria-label="Map zoom controls">
          <button className="secondary-button" onClick={() => setZoom(value => Math.min(3, value + .5))} disabled={zoom >= 3} aria-label="Zoom in">+</button>
          <button className="secondary-button" onClick={() => setZoom(value => Math.max(1, value - .5))} disabled={zoom <= 1} aria-label="Zoom out">−</button>
          <button className="secondary-button" onClick={reset}>Reset</button>
          <span role="status" aria-label="Zoom level">{Math.round(zoom * 100)}%</span>
        </div>
        {route?.toRoom && <p className="sdu-selected-room" role="status">Route: <strong>{route.fromRoom.id} → {route.toRoom.id}</strong> · destination floor {route.toRoom.floor}</p>}
      {place?.type === 'room' && <p className="sdu-selected-room" role="status">Selected room <strong>{place.code}</strong> · {mapped?.barrel_code ? `Barrel ${mapped.barrel_code}` : `Block ${mapped?.block_code || '?'}`} · floor {place.floor ?? '?'}. Highlighted using the provisional 3D atlas.</p>}
        <div className="map-scroll" ref={scroller} tabIndex="0" aria-label="Scrollable campus map">
          <div className="map-canvas" style={{ width: `min(${zoom * 100}%, calc(var(--map-fit-height) * ${zoom * 600 / 1100}))` }}>
            <CampusMap places={barrelCatalog.places || []} element={mapped?.element} block={highlightedBlock} entrance={mapped?.entrance_code} barrel={mapped?.barrel_code} blocks={buildings.blocks || []} onSelect={choose} route={route} floor={threeFloor} selectedRoom={highlightedRoom} startRoom={route?.fromRoom?.id || ''} onRoomSelect={code=>{setAtlasSelected(code);setQuery(code);setSearch(code);setSearchAttempt(v=>v+1);if(roomByCode(code)?.floor)setThreeFloor(roomByCode(code).floor)}} />
          </div>
        </div>
        {buildings.status === 'loading' && <p className="map-catalog-feedback" role="status">Loading building labels…</p>}
        {buildings.status === 'error' && <div className="map-catalog-feedback" role="alert">
          <p>Building labels unavailable.</p><button className="secondary-button" onClick={() => setBuildingAttempt(value => value + 1)}>Retry building labels</button>
        </div>}
        {threeFloor === '2' && <div className="map-notice" role="note">
          <strong>Block D — unverified room positions:</strong> D213, D213/1, D213/2.
          These are listed as provisional interiors in the 3D catalog, but their 2D position is unknown,
          because their coordinates are not verified. D201–D204 have been added as illustrative 2D placeholders;
          their locations are not verified, and these placeholders have no corresponding 3D geometry. D205 is not in the source 3D atlas.
        </div>}
        <div className="map-legend"><span><i className="selected-swatch" aria-hidden="true" />Selected location</span><span>● Entrance</span></div>
        <div className="map-block-choices" role="group" aria-label="Select a block">
          {MAP_BLOCKS.map(code => <button key={code} className="secondary-button" aria-label={`Select Block ${code}`}
            aria-pressed={mapped?.block_code === code} onClick={() => choose('block', code)}>{code}</button>)}
        </div>
        {barrelChoice && <section className="barrel-chooser" aria-label={`Choose floor for Barrel ${barrelChoice}`} aria-live="polite"><h2 ref={chooser} tabIndex="-1">Barrel {barrelChoice} · Choose a floor</h2>
          {barrelCatalog.status === 'loading' && <p role="status">Loading barrel halls…</p>}
          {barrelCatalog.status === 'error' && <div role="alert"><p>Barrel halls unavailable.</p><button onClick={() => setCatalogAttempt(v => v + 1)}>Retry barrel halls</button></div>}
          {barrelCatalog.status === 'ready' && [1, 2].map(floor => { const rooms = barrelCatalog.rooms.filter(r => r.barrel_label === `${barrelChoice}${floor}`); return <div key={floor}>{rooms.length ? rooms.map(room => <button className="secondary-button" key={room.id} onClick={() => choose('room', room.id)}>{room.name} / Floor {room.floor}</button>) : <p>Barrel {barrelChoice}{floor}: record not available.</p>}</div>; })}
        </section>}
      </div>
      <aside className="map-place" aria-label="Selected location" aria-live="polite">
        {selection.status === 'empty' && <p>Select a block, entrance or search result to see its location.</p>}
        {selection.status === 'loading' && <p role="status">Loading location…</p>}
        {selection.status === 'unknown' && <div role="alert"><h2>Unknown location</h2><p>{selection.message}</p><p>Select a recorded block or search again.</p></div>}
        {selection.status === 'error' && <div role="alert"><p>Location unavailable. Please try again.</p>
          <button className="secondary-button" onClick={() => setAttempt(value => value + 1)}>Retry location</button></div>}
        {place?.type === 'place' && <><FacilityCard place={place} /><CampusPhotoUpload key={`place-${place.id}`} type="place" id={place.id} /></>}
        {place && place.type !== 'place' && <>
          <h2>{placeTitle(place)}</h2>
          <p className="map-summary">{place.type === 'room' && `${place.code} · `}
            {mapped.block_code && `Block ${mapped.block_code} · `}
            {place.type === 'room' && `${place.floor === 0 ? 'Basement' : `Floor ${place.floor}`} · `}
            {entryName(mapped.entrance_code)}</p>
          {mapped.block_code === 'H' ? <p className="faculty-name">MDE Faculty</p> : !mapped.context_only && <FacultyInfo block={place.block} />}
          {place.type === 'room' && <p>{kindName[place.kind] || kindName.UNKNOWN}</p>}
          <RoomDescription place={place} />
          {place.type === 'room' && <RoomPeople people={place.people} />}
          {place.type === 'room' && <><RoomDescriptionSuggest key={`description-${place.id}`} roomId={place.id} roomCode={place.code} description={place.description} /><p className="map-notice">Room photos and uploads appear below the map.</p></>}
          {place.type === 'block' && place.code && <CampusPhotoUpload key={`block-${place.code}`} type="block" id={place.code} />}
          <EntranceDescription description={place.entrance?.description} />
          {place.type === 'place' && <><p>Recommended entrance: {entryName(place.entrance?.code)}</p><p>{place.block ? `Block ${place.block.code}` : 'Block not recorded'} · {place.floor === null ? 'Floor not recorded' : place.floor === 0 ? 'Basement' : `Floor ${place.floor}`}</p><p>{place.opening_hours || 'Opening hours not recorded'}</p>{!place.map_available && <p>Map location not recorded.</p>}{place.provisional && <p>Facility details require verification.</p>}</>}
          {place.type === 'block' && <div className="block-detail-summary"><h3>About this block</h3><p>{place.code === 'H' ? 'MDE Faculty' : place.block?.faculty_name || (mapped.context_only ? `Block ${place.code} — campus area` : `Block ${place.code}`)}</p><p>Choose a classroom on the map to view or suggest its description, see room details, and upload photos.</p></div>}
          {mapped.block_code === 'B' && <p>Library area — boundaries require confirmation.</p>}
          {place.type === 'entrance' && !mapped.entrance_code && <p>Entrance details have not been recorded.</p>}
          {place.entrance?.status === 'UNKNOWN' && mapped.entrance_code && <p>Entrance recommendation confidence is not confirmed.</p>}
          {mapped.entrance_position_provisional && <p className="map-notice">Entrance I position is provisional.</p>}
          {missingBlock && <p role="alert">This building has no shape on the current map.</p>}
          {missingEntry && <p role="alert">This entrance has no marker on the current map.</p>}
          {place.kind === 'BARREL' && !mapped.barrel_code && <p>Physical barrel location is not confirmed.</p>}
        </>}
      </aside>
    </div>
    </>}
    {place?.type==='block' && place?.code && mapMode==='tour' && <CampusPhotoUpload key={`block-${place.code}`} type="block" id={place.code} />}
    {(selectedPhotoRoom?.id || highlightedRoom) && <section className="sdu-room-detail-panel" aria-label="Selected room details">
      <h2>Room {selectedPhotoRoom?.code || highlightedRoom}</h2>
      <p>Block {selectedPhotoRoom?.block?.code || roomByCode(highlightedRoom)?.block || '?'}, floor {selectedPhotoRoom?.floor ?? roomByCode(highlightedRoom)?.floor ?? '?'}.</p>
      <RoomDescriptionSuggest key={`description-${selectedPhotoRoom?.id}`} roomId={selectedPhotoRoom?.id} roomCode={selectedPhotoRoom?.code || highlightedRoom} description={selectedPhotoRoom?.description} />
      {roomByCode(highlightedRoom)?.provisional && <p className="map-notice">Provisional 2D placement only. No confirmed room geometry or door position.</p>}
      {selectedPhotoRoom?.id ? <CampusPhotoUpload key={`photo-${selectedPhotoRoom.id}`} type="room" id={selectedPhotoRoom.id} /> : <p className="map-notice">To enable room photo uploads, synchronize the atlas with PostgreSQL using seed_3d_rooms.</p>}
    </section>}
    <p className="map-disclaimer">Schematic campus map · Not to scale. Library boundaries and Entrance I position require confirmation. Accounting Office location is pending. Auditorium positions and library boundaries are approximate. Red Canteen is not separately located on this schematic.</p>
    <div className="panel-footer home-footer"><a className="home-profile-link" href="#home">← Back to home</a></div>
  </section>;
}
