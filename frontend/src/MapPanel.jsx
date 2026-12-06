import roomAtlas from './map/roomAtlas.json';
import CampusPhotoUpload from './campus/CampusPhotoUpload.jsx';
import RoomDescriptionSuggest from './campus/RoomDescriptionSuggest.jsx';
import {findSchematicRoute,targetNode,routeName,findRoomToRoomRoute,roomByCode,navigationSteps} from './map/routeGraph.js';
import FacilityCard from './campus/FacilityCard.jsx';
import PersonCard, { RoomPeople } from './campus/PersonCard.jsx';
import { useEffect, useRef, useState } from 'react';
import { apiRequest, locationRequest, searchRequest, SESSION_EXPIRED } from './auth.js';
import CampusMap, { MAP_BLOCKS, MAP_ENTRANCES } from './map/CampusMap.jsx';
import './map/map.css';
import { automaticSelection } from './map/searchSelection.js';
import { FacultyInfo, RoomDescription, EntranceDescription } from './campus/PlaceDetails.jsx';
import AppIcon from './AppIcon.jsx';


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
const kindName = { CLASSROOM: 'Classroom', STAFF_OFFICE: 'Staff office', LABORATORY: 'Laboratory', BARREL: 'Lecture hall', UNKNOWN: 'Room' };
function placeTitle(place) {
  if (place.type === 'place') return place.name;
  if (place.kind === 'BARREL' && place.name) return `${place.name.replace(/^Бочка\s+/i, 'Barrel ')} — ${place.code}`;
  if (place.type === 'room') return `${place.map.barrel_code ? `Barrel ${place.map.barrel_label} — ` : ''}${place.code}`;
  return place.type === 'entrance' ? entryName(place.code) : `Block ${place.code}`;
}

export default function MapPanel({ hash, onSignedOut }) {
  const parameterString = hash.split('?')[1] || '';
  const startNavigation = new URLSearchParams(parameterString).get('navigate') === '1';
  const [inventory, setInventory] = useState([]);
  const [directionsPreference, setDirectionsPreference] = useState(null);
  const [inventoryError, setInventoryError] = useState('');
  const [inventoryAttempt, setInventoryAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setInventoryError('');
    apiRequest('campus/navigation', { signal: controller.signal }).then(({ response, data }) => {
      if (controller.signal.aborted) return;
      if (response.status === 401) { onSignedOut(SESSION_EXPIRED); return; }
      if (!response.ok) throw new Error();
      setInventory(Array.isArray(data.rooms) ? data.rooms : []);
      setDirectionsPreference(['BRIEF', 'DETAILED'].includes(data.directions_preference) ? data.directions_preference : null);
    }).catch(() => { if (!controller.signal.aborted) setInventoryError('Current room inventory could not be loaded. Retry to include newly listed offices and laboratories.'); });
    return () => controller.abort();
  }, [onSignedOut, inventoryAttempt]);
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
      if (data.type === 'room-focused') setThreeNotice(data.hasGeometry ? '' : 'This room is in the catalog, but its exact 3D position has not been verified.');
      if (data.type === 'selected') {
        setThreeRoom(data.location || null);
        setThreeNotice(current => data.location?.walkable === false ? current || 'For this location, the 3D interior is not available.' : '');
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
  const [routeChoice,setRouteChoice] = useState(startNavigation ? 'entrance' : 'room');
  const [routeEnabled,setRouteEnabled] = useState(startNavigation);
  const [plannerOpen, setPlannerOpen] = useState(startNavigation);
  const routePlanner = useRef(null);
  const routeView = useRef(null);
  const [routeViewRequest, setRouteViewRequest] = useState(0);
  const shownRouteRequest = useRef(0);
  const shownLinkedRoute = useRef('');
  function showRouteMap() { setRouteViewRequest(value => value + 1); }
  function buildRoute() { setRouteEnabled(true); showRouteMap(); }
  function openDirections() {
    setPlannerOpen(true);
    requestAnimationFrame(() => {
      routePlanner.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      routePlanner.current?.querySelector('select')?.focus({ preventScroll: true });
    });
  }
  useEffect(() => {
    if (startNavigation) { setRouteChoice('entrance'); setRouteEnabled(true); setPlannerOpen(true); }
  }, [parameterString]);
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
  const selectedTarget = useRef('');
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
      const targetKey = `${data.type}:${data.id || data.code}`;
      if (selectedTarget.current !== targetKey && !startNavigation) {
        setRouteEnabled(false); setPlannerOpen(false);
        setRouteChoice(data.type === 'room' ? 'room' : 'entrance');
      }
      selectedTarget.current = targetKey;
      const destinationCode = data.type === 'room' ? data.code : data.room_code;
      if (destinationCode && selectedRoomCode.current !== destinationCode) setRoomEndInput(destinationCode);
      selectedRoomCode.current = destinationCode || null;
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
        setResults({ status: 'empty' });
        choose(item.type, ['room', 'place'].includes(item.type) ? item.id : item.code, true);
      } else if (exactAtlas) {
        setAtlasSelected(exactAtlas.id);
        setThreeFloor(exactAtlas.floor);
        setAtlasSearchFeedback('');
        const lookup = await locationRequest(new URLSearchParams({ type: 'room', code: exactAtlas.id }), { signal: controller.signal });
        if (controller.signal.aborted) return;
        if (lookup.response.status === 401) { onSignedOut(SESSION_EXPIRED); return; }
        if (lookup.response.ok && lookup.data?.id) { setResults({ status: 'empty' }); choose('room', lookup.data.id, true); }
        else setAtlasSearchFeedback('Room found. Its details are not available yet.');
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
    setThreeNotice('');
    const code = routeEnabled && route?.toRoom?.id || (place?.type === 'room' && place.code) || place?.room_code || atlasSelected;
    if (code && roomByCode(code)) {
      const room=roomByCode(code);
      if (room.provisional) { setThreeRoom(null); setThreeNotice(`Room ${room.id} is not available in 3D.`); sendThree('room-route',{clear:true}); return; }
      setThreeRoom({id:room.id,label:room.id,walkable:true});
      sendThree('floor', {floor:room.floor});
      sendThree('focus', {room:room.id});
    } else if (specialFocus) {
      setThreeRoom(null);
      sendThree('focus', {place:specialFocus.name, block:specialFocus.block});
    } else if (place?.type === 'entrance' && place.code) {
      setThreeRoom(null); sendThree('focus', {entrance:place.code});
    } else if (place?.type === 'block' && place.code) {
      setThreeRoom(null);
      sendThree('focus', {block:place.code});
    } else if (place?.type === 'place' && (place.name || place.code)) {
      setThreeRoom(null);
      if (findSpecialPlace(place.name)) sendThree('focus', {place:place.name, block:place.block?.code});
      else if (place.block?.code) {
        sendThree('focus', {block:place.block.code});
        setThreeNotice(`Showing Block ${place.block.code}. ${place.name} is not available in 3D.`);
      } else setThreeNotice('This location is not available in 3D.');
    } else if (code) {
      const block = route?.toRoom?.block || place?.block?.code || inventory.find(r => r.code === code)?.block;
      setThreeRoom(null);
      if (block) { sendThree('focus', {block}); setThreeNotice(`Showing Block ${block}. Room ${code} is not available in 3D.`); }
      else setThreeNotice('The room position is not recorded.');
    }
  }, [mapMode, threeReady, place?.code, place?.id, atlasSelected, specialFocus, routeEnabled, roomEndInput, inventory]);

  useEffect(() => {
    if (place?.type !== 'room' || !place.code) return;
    const room=roomByCode(place.code);
    if (room?.floor && room.floor !== threeFloor) setThreeFloor(room.floor);
  }, [place?.code, place?.type]);
  const routeEnd = targetNode(place);
  const roomDestination = roomByCode(roomEndInput, inventory);
  const roomOrigin = roomByCode(roomStartInput, inventory);
  const route = routeEnabled && selection.status !== 'loading' && results.status !== 'loading' ? (routeChoice === 'room'
    ? roomDestination && roomOrigin ? findRoomToRoomRoute(roomOrigin.id,roomDestination.id,inventory) : null
    : routeEnd ? findSchematicRoute(routeStart,routeEnd) : null) : null;
  const routeReady = Boolean(route);
  useEffect(() => {
    if (!routeReady) return;
    if (shownRouteRequest.current === routeViewRequest && (!startNavigation || shownLinkedRoute.current === parameterString)) return;
    const frame = requestAnimationFrame(() => {
      shownRouteRequest.current = routeViewRequest;
      if (startNavigation) shownLinkedRoute.current = parameterString;
      routeView.current?.focus({ preventScroll: true });
      routeView.current?.scrollIntoView({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ? 'auto' : 'smooth' });
    });
    return () => cancelAnimationFrame(frame);
  }, [routeReady, routeViewRequest, startNavigation, parameterString, mapMode]);
  useEffect(() => {
    const roomCode = route?.toRoom?.id || atlasSelected || (place?.type === 'room' ? place.code : '');
    if (!roomCode || !roomByCode(roomCode)) {setRouteRoomRecord(null);return;}
    const controller=new AbortController();
    setRouteRoomRecord(null);
    locationRequest(new URLSearchParams({type:'room',code:roomCode}),{signal:controller.signal})
      .then(({response,data})=>{if(!controller.signal.aborted)setRouteRoomRecord(response.ok&&data?.id?data:null)})
      .catch(()=>{if(!controller.signal.aborted)setRouteRoomRecord(null)});
    return ()=>controller.abort();
  }, [route?.toRoom?.id, atlasSelected, place?.code, place?.type]);
  const selectedPhotoRoom = routeEnabled && route?.toRoom ? routeRoomRecord : (place?.type==='room' ? place : routeRoomRecord);

  useEffect(() => {
    if(mapMode !== 'tour' || !threeReady) return;
    if(route) {
      sendThree('room-route',{from:route.fromRoom?.id,to:route.toRoom?.id,nodes:route.nodes,
        fromLabel:route.fromRoom?.id || routeName(routeStart),toLabel:route.toRoom?.id || routeName(routeEnd)});
    } else {
      sendThree('room-route',{clear:true});
    }
  }, [mapMode, threeReady, route?.fromRoom?.id, route?.toRoom?.id, route?.nodes?.join(','), routeStart, routeEnd, routeEnabled]);
  // Routes may be entered directly, even if no backend search has been performed.
  const highlightedRoom = routeEnabled && route?.toRoom ? route.toRoom.id : (place?.type==='room' ? place.code : atlasSelected);
  const highlightedBlock = routeEnabled && route?.toRoom ? route.toRoom.block : mapped?.block_code || roomByCode(atlasSelected)?.block;
  useEffect(() => {
    if(routeEnabled && mapMode==='navigator' && route?.toRoom?.floor) setThreeFloor(route.toRoom.floor);
  },[routeEnabled, mapMode, route?.toRoom?.floor]);
  const tourCandidate = route?.toRoom?.id || (threeRoom?.walkable ? threeRoom.id : null) || (place?.type === 'room' ? place.code : null);
  const tourCandidateFloor = roomByCode(tourCandidate)?.floor ?? threeRoom?.floor ?? place?.floor;
  const tourRoomCode = tourCandidate && (tourCandidateFloor == null || String(tourCandidateFloor) === String(threeFloor)) ? tourCandidate : null;
  const missingBlock = mapped?.block_code && !MAP_BLOCKS.includes(mapped.block_code);
  const missingEntry = mapped?.entrance_code && !MAP_ENTRANCES.includes(mapped.entrance_code);
  return <section className={`panel map-panel${mapMode === 'tour' ? ' tour-panel' : ''}`} lang="en" aria-labelledby="map-title">
    <div className="map-page-heading"><div>
    {mapMode !== 'tour' && <p className="eyebrow">Campus explorer</p>}
    <h1 id="map-title" tabIndex="-1" ref={heading}>{mapMode === 'tour' ? 'Campus Tour' : 'Navigator'}</h1>
    </div>
    <div className="sdu-feature-tabs" role="tablist" aria-label="Campus tools">
      <button type="button" role="tab" aria-label="Navigator: 2D map and directions" aria-selected={mapMode==='navigator'} className="sdu-feature-tab" onClick={()=>switchMode('navigator')}>
        <span className="sdu-tab-icon" aria-hidden="true">↗</span><span><strong>2D map</strong><small>Find rooms and plan routes</small></span>
      </button>
      <button type="button" role="tab" aria-label="Campus Tour: 3D view and room visits" aria-selected={mapMode==='tour'} className="sdu-feature-tab" onClick={()=>switchMode('tour')}>
        <span className="sdu-tab-icon" aria-hidden="true">◈</span><span><strong>3D tour</strong><small>Look around and enter rooms</small></span>
      </button>
    </div>
    </div>
    {mapMode !== 'tour' && <p className="card-description">Plan a route on the 2D map. Open Campus Tour to look around in 3D and enter rooms.</p>}
    <form className="home-search map-quick-search" role="search" onSubmit={event => {
      event.preventDefault(); setSearch(query.trim()); setSearchAttempt(value => value + 1);
    }}>
      <label className="sr-only" htmlFor="map-query">Room, block, place or staff name</label>
      <input id="map-query" value={query} onChange={event => setQuery(event.target.value)} maxLength={80}
        type="search" placeholder="F107, Red Hall, Mini Red Hall, SDU Food Point, Library…" />
      <button className="submit-button" type="submit" aria-label="Search"><AppIcon name="search" /><span>Search</span></button>
    </form>
    <div className="map-search-feedback" aria-live="polite">
      {mapMode !== 'tour' && results.status === 'empty' && !place && <p>Search rooms from the campus inventory, or select a block below.</p>}
      {results.status === 'loading' && <p role="status">Searching campus inventory…</p>}
      {results.status === 'error' && <div role="alert"><p>Search unavailable. Please try again.</p>
        <button className="secondary-button" onClick={() => setSearchAttempt(value => value + 1)}>Retry search</button></div>}
      {results.status === 'ready' && <>
        {!results.data.count && <p>{roomByCode(search) ? `Checking room ${roomByCode(search).id}…` : specialFocus ? `${specialFocus.name} is available in the campus guide.` : 'No matches in the campus inventory. Try a room number or place name.'}</p>}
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
    {mapMode === 'navigator' && <div className="sdu-floor-toolbar"><div className="map-floor-field"><label htmlFor="map-floor-select">Map floor</label>
      <select id="map-floor-select" value={threeFloor} onChange={e=>{setThreeFloor(e.target.value);sendThree('floor',{floor:e.target.value})}}>
        {['0','1','2','3A','3B','4'].map(f=><option key={f} value={f}>{f === '0' ? 'Basement' : `Floor ${f}`}</option>)}
      </select></div>
      <button type="button" className="submit-button map-directions-button" aria-controls={route ? 'campus-map-view' : 'campus-route-planner'} aria-expanded={route ? undefined : plannerOpen} onClick={route ? showRouteMap : openDirections}>Directions <span aria-hidden="true">↗</span></button>
    </div>}
    {mapMode === 'tour' ? <>
      <div className="tour-controls" aria-label="3D classroom controls">
        <div className="map-floor-field"><label htmlFor="sdu-floor-select">Floor</label>
          <select id="sdu-floor-select" value={threeFloor} onChange={event => {
            const floor = event.target.value;
            setThreeFloor(floor); setThreeRoom(null);
            sendThree('floor', {floor});
          }}>
            {['0','1','2','3A','3B','4'].map(floor => <option key={floor} value={floor}>{floor === '0' ? 'Basement · 0' : `Floor ${floor}`}</option>)}
          </select>
        </div>
        <button type="button" className="submit-button tour-enter-button" disabled={!threeReady || (!threeInside && !tourRoomCode)} onClick={() => {
          if (threeInside) { sendThree('exit'); return; }
          setThreeNotice('Opening room…');
          sendThree('focus', {room:tourRoomCode, walk:true});
        }}>{threeInside ? '← Exit room' : 'Enter room →'}</button>
      </div>
      <div className="tour-viewer" ref={routeView} tabIndex="-1" aria-label="3D campus route">
        <iframe ref={threeFrame} className="sdu-3d-frame" title="Interactive SDU campus 3D model" src="/campus/3d/index.html?embed=1" loading="eager" allowFullScreen onLoad={() => {
          setThreeInside(false);
          sendThree('ready');
          sendThree('floor', {floor:threeFloor});
        }} />
        <button className="tour-reset-view" type="button" aria-label="Reset 3D view" title="Show the whole floor" disabled={!threeReady || threeInside} onClick={() => sendThree('reset')}><AppIcon name="refresh" /></button>
        <div className="tour-zoom-controls" role="group" aria-label="3D zoom controls">
          <button type="button" aria-label="Zoom in 3D" disabled={!threeReady} onClick={() => sendThree('zoom', {factor: .8})}>+</button>
          <button type="button" aria-label="Zoom out 3D" disabled={!threeReady} onClick={() => sendThree('zoom', {factor: 1.25})}>−</button>
        </div>
      </div>
      {route && <div className="map-active-route" role="status"><div><span>Schematic 3D route</span><strong>{route.fromRoom ? `${route.fromRoom.id} → ${route.toRoom.id}` : `${routeName(routeStart)} → ${routeName(routeEnd)}`}</strong></div><button type="button" onClick={openDirections}>Edit route<AppIcon name="compose" /></button></div>}
      <div className="tour-context-bar"><p><AppIcon name="pin" />{threeInside ? `Inside ${tourRoomCode || threeRoom?.id || ''}` : tourRoomCode ? `Room ${tourRoomCode}` : place?.type === 'block' ? `Block ${place.code}` : 'Explore campus'}<span> · {threeFloor === '0' ? 'Basement' : `Floor ${threeFloor}`}</span></p>
        <span className="tour-help">Drag to rotate · Pinch or use + / − to zoom<span className="tour-desktop-help"> · Scroll to zoom</span></span>
      </div>
      {!tourRoomCode && !threeInside && !threeNotice && <p className="tour-room-hint">Select a room in the model or search to enter it.</p>}
      <p className="tour-room-hint">Explore rooms in 3D or plan a route below. Use Navigator for the 2D map and directions.</p>
      {threeNotice && <p className="tour-notice" role="status">{threeNotice}</p>}
    </> : <>
    <div className={`map-columns${place?.type === 'place' ? ' facility-selection' : ''}`}>
      <section className="map-drawing" id="campus-map-view" ref={routeView} tabIndex="-1" aria-label="Campus map">
        <div className="map-toolbar" role="group" aria-label="Map zoom controls">
          <button className="secondary-button" onClick={() => setZoom(value => Math.min(3, value + .5))} disabled={zoom >= 3} aria-label="Zoom in">+</button>
          <button className="secondary-button" onClick={() => setZoom(value => Math.max(1, value - .5))} disabled={zoom <= 1} aria-label="Zoom out">−</button>
          <button className="secondary-button" onClick={reset}>Reset</button>
          <span role="status" aria-label="Zoom level">{Math.round(zoom * 100)}%</span>
        </div>
        {route && <div className="map-active-route" role="status"><div><span>Route</span><strong>{route.fromRoom ? `${route.fromRoom.id} → ${route.toRoom.id}` : `${routeName(routeStart)} → ${routeName(routeEnd)}`}</strong></div><button type="button" onClick={openDirections}>Edit route<AppIcon name="compose" /></button></div>}
      {place?.type === 'room' && <p className="map-selection-caption" role="status"><strong>{place.code}</strong> · {mapped?.barrel_code ? `Barrel ${mapped.barrel_code}` : `Block ${mapped?.block_code || '?'}`} · floor {place.floor ?? '?'}. {!roomByCode(place.code) && 'Showing the building location.'}</p>}
        <div className="map-scroll" ref={scroller} tabIndex="0" aria-label="Scrollable campus map">
          <div className="map-canvas" style={{ width: `min(${zoom * 100}%, calc(var(--map-fit-height) * ${zoom * 600 / 1100}))` }}>
            <CampusMap places={barrelCatalog.places || []} element={mapped?.element} block={highlightedBlock} entrance={mapped?.entrance_code} barrel={mapped?.barrel_code} blocks={buildings.blocks || []} onSelect={choose} route={route} floor={threeFloor} selectedRoom={highlightedRoom} startRoom={route?.fromRoom?.id || ''} onRoomSelect={code=>{setAtlasSelected(code);setQuery(code);setSearch(code);setSearchAttempt(v=>v+1);if(roomByCode(code)?.floor)setThreeFloor(roomByCode(code).floor)}} />
          </div>
        </div>
        {buildings.status === 'loading' && <p className="map-catalog-feedback" role="status">Loading building labels…</p>}
        {buildings.status === 'error' && <div className="map-catalog-feedback" role="alert">
          <p>Building labels unavailable.</p><button className="secondary-button" onClick={() => setBuildingAttempt(value => value + 1)}>Retry building labels</button>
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
      </section>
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
          {place.type !== 'room' && <RoomDescription place={place} />}
          {place.type === 'room' && <RoomPeople people={place.people} />}
          {place.type === 'room' && <><RoomDescriptionSuggest key={`description-${place.id}`} roomId={place.id} roomCode={place.code} description={place.description} /></>}
          {place.type === 'block' && place.code && <CampusPhotoUpload key={`block-${place.code}`} type="block" id={place.code} />}
          <EntranceDescription description={place.entrance?.description} />
          {place.type === 'place' && <><p>Recommended entrance: {entryName(place.entrance?.code)}</p><p>{place.block ? `Block ${place.block.code}` : 'Block not recorded'} · {place.floor === null ? 'Floor not recorded' : place.floor === 0 ? 'Basement' : `Floor ${place.floor}`}</p><p>{place.opening_hours || 'Opening hours not recorded'}</p>{!place.map_available && <p>Map location not recorded.</p>}</>}
          {place.type === 'block' && <div className="block-detail-summary"><h3>About this block</h3><p>{place.code === 'H' ? 'MDE Faculty' : place.block?.faculty_name || (mapped.context_only ? `Block ${place.code} — campus area` : `Block ${place.code}`)}</p><p>Choose a classroom on the map to view or suggest its description, see room details, and upload photos.</p></div>}
          {place.type === 'entrance' && !mapped.entrance_code && <p>Entrance details have not been recorded.</p>}
          {missingBlock && <p role="alert">This building has no shape on the current map.</p>}
          {missingEntry && <p role="alert">This entrance has no marker on the current map.</p>}
          {place.kind === 'BARREL' && !mapped.barrel_code && <p>Physical barrel location is not confirmed.</p>}
        </>}
      </aside>
    </div>
    </>}
    <details id="campus-route-planner" ref={routePlanner} className="sdu-route-planner" open={plannerOpen} onToggle={event => setPlannerOpen(event.currentTarget.open)}>
      <summary><span><strong>Plan a route</strong><small>{place ? `To ${place.name || place.code}` : 'Choose your starting point and destination'}</small></span><span className="route-disclosure-icon" aria-hidden="true">+</span></summary>
      <section className="sdu-route-body" aria-label="Campus route planner">
      <h2>Room-to-room directions</h2>
      <p>{directionsPreference ? 'Saved instruction style: ' : 'Instruction style: '}<strong>{directionsPreference === 'DETAILED' ? 'Detailed' : directionsPreference === 'BRIEF' ? 'Brief' : 'Brief preview; saved preference unavailable'}</strong>. <a href="#profile">Change preference</a></p>
      {startNavigation && place && <p>Directions to {place.name || place.code}. Choose your starting point below.</p>}
      {inventoryError && <p role="alert">{inventoryError} <button type="button" onClick={() => setInventoryAttempt(v => v + 1)}>Retry inventory</button></p>}
      <p>Enter a starting room and destination, such as F107 → I201.</p>
      <div className="sdu-route-controls">
        <label>Starting point type
          <select value={routeChoice} onChange={e=>{setRouteChoice(e.target.value);setRouteEnabled(false)}}>
            <option value="room">From a room</option><option value="entrance">From an entrance or area</option>
          </select>
        </label>
        {routeChoice === 'room' ? <label>Starting room
          <input type="text" value={roomStartInput} list="sdu-route-rooms" onChange={e=>{setRoomStartInput(e.target.value)}}
            placeholder="F107" aria-label="Starting room number" />
          <datalist id="sdu-route-rooms">{[...new Map([...roomAtlas.map(r=>({code:r.id,block:r.block,floor:r.floor})),...inventory].map(r=>[r.code,r])).values()].map(r=><option key={r.code} value={r.code}>{`Block ${r.block}, floor ${r.floor}`}</option>)}</datalist>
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
          onClick={buildRoute}>Show route</button>
        <button type="button" className="secondary-button" onClick={()=>setRouteEnabled(false)}>Clear</button>
      </div>
      {routeChoice==='room' && !roomOrigin && <p className="map-notice">Starting room not found. Try F107.</p>}
      {routeChoice==='room' && !roomDestination && <p className="map-notice">Destination room not found. Try I201.</p>}
      {routeEnabled && route && <div className="sdu-route-details" aria-live="polite">
        <strong>{route.fromRoom ? `${route.fromRoom.id} → ${route.toRoom.id}` : `${routeName(routeStart)} → ${routeName(routeEnd)}`}</strong>
        <ol>{navigationSteps(route, directionsPreference).map((step,i)=><li key={i}>{step}</li>)}</ol>
        {routeChoice === 'entrance' && place?.type !== 'block' && <p>This route ends at the known campus area. The path to the exact room or doorway is not recorded.</p>}
        {route.floorChange && <p><strong>Floor change:</strong> {route.floorChange}. Stair and elevator locations are not verified.</p>}
      </div>}
      </section>
    </details>
    {place?.type==='block' && place?.code && mapMode==='tour' && <CampusPhotoUpload key={`block-${place.code}`} type="block" id={place.code} />}
    {place?.type==='entrance' && place?.id && <CampusPhotoUpload key={`entrance-${place.id}`} type="entrance" id={place.id} />}
    {(selectedPhotoRoom?.id || highlightedRoom) && <section className="sdu-room-detail-panel" aria-label="Selected room details">
      <h2>Room {selectedPhotoRoom?.code || highlightedRoom}</h2>
      <p>Block {selectedPhotoRoom?.block?.code || roomByCode(highlightedRoom)?.block || '?'}, floor {selectedPhotoRoom?.floor ?? roomByCode(highlightedRoom)?.floor ?? '?'}.</p>
      {(mapMode === 'tour' || selectedPhotoRoom?.id !== place?.id) && <RoomDescriptionSuggest key={`description-${selectedPhotoRoom?.id}`} roomId={selectedPhotoRoom?.id} roomCode={selectedPhotoRoom?.code || highlightedRoom} description={selectedPhotoRoom?.description} />}
      {roomByCode(highlightedRoom)?.provisional && <p className="map-notice">Approximate room location.</p>}
      {selectedPhotoRoom?.id ? <CampusPhotoUpload key={`photo-${selectedPhotoRoom.id}`} type="room" id={selectedPhotoRoom.id} /> : <p className="map-notice">Photo uploads are not available for this room yet.</p>}
    </section>}
    <div className="panel-footer home-footer"><a className="home-profile-link" href="#home">← Back to home</a></div>
  </section>;
}
