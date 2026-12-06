import PlaceResultCard from './campus/PlaceResultCard.jsx';
import AppIcon from './AppIcon.jsx';
import PersonCard from './campus/PersonCard.jsx';
import { useEffect, useRef, useState } from 'react';
import { searchRequest, SESSION_EXPIRED } from './auth.js';
import './search.css';
import { automaticSelection } from './map/searchSelection.js';

export function searchHash(query, page = 1, faculty = '', route = 'search') {
  const params = new URLSearchParams({ q: query.trim(), page: String(page) });
  if (faculty) params.set('faculty', faculty);
  return `${route}?${params}`;
}

function StaffGroupFilter({ groups, value, onChange }) {
  return <div className="directory-filter"><label htmlFor="directory-faculty">Staff group</label>
    <select id="directory-faculty" value={value} onChange={event => onChange(event.target.value)}>
      <option value="">All groups</option>{groups.map(group => <option key={group.code} value={group.code}>{group.name}</option>)}
    </select>
  </div>;
}

function PlaceSearchEmpty({ noMatches = false }) {
  return <div className="place-search-empty"><span className="place-empty-icon" aria-hidden="true"><AppIcon name="map" /></span>
    <h2>{noMatches ? 'No places found' : 'Where do you want to go?'}</h2>
    <p>{noMatches ? 'Check the spelling or try part of a name or a different room number.' : 'Enter a room number or a place name. You can search by part of a name, too.'}</p>
    <div className="place-search-examples" aria-label="Example searches">{['E204', 'Library', 'Artificial Intelligence Lab'].map(example => <a key={example} href={`#${searchHash(example)}`}><AppIcon name="search" />{example}</a>)}</div>
  </div>;
}

function Result({ item }) {
  return item.type === 'person' ? <li className="search-result person-result"><PersonCard person={item} /></li>
    : <li className="search-result place-result"><PlaceResultCard item={item} /></li>;
}

export default function SearchPanel({ hash, onSignedOut }) {
  const route = hash.replace(/^#?\/?/, '').split('?')[0] === 'directory' ? 'directory' : 'search';
  const staffOnly = route === 'directory';
  const params = new URLSearchParams(hash.split('?')[1] || '');
  const query = params.get('q') || '';
  const page = params.get('page') || '1';
  const faculty = params.get('faculty') || '';
  const [draft, setDraft] = useState(query);
  const [draftFaculty, setDraftFaculty] = useState(faculty);
  const [state, setState] = useState({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [groups, setGroups] = useState([]);
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus(); }, [query, page]);
  useEffect(() => { setDraft(query); }, [query]);
  useEffect(() => { setDraftFaculty(faculty); }, [faculty]);
  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    searchRequest(query, page, { signal: controller.signal, faculty, type: staffOnly ? 'person' : '' }).then(({ response, data }) => {
      if (controller.signal.aborted) return;
      if (response.status === 401) { onSignedOut(SESSION_EXPIRED); return; }
      if (!response.ok) throw new Error('Please check your query and try again.');
      if (!Array.isArray(data.results)) throw new Error('Invalid server response.');
      setGroups(data.faculties || []);
      setState({ status: query.trim() ? 'ready' : 'empty', data });
      const item = !staffOnly && Number(page) === 1 && automaticSelection(data);
      if (item) {
        const params = new URLSearchParams(['room', 'place'].includes(item.type)
          ? { type: item.type, id: String(item.id) } : { type: item.type, code: item.code });
        window.location.hash = `/map?${params}`;
      }
    }).catch((error) => {
      if (!controller.signal.aborted) setState({ status: 'error', message: error.message });
    });
    return () => controller.abort();
  }, [query, page, faculty, staffOnly, attempt, onSignedOut]);
  function changeFaculty(value) {
    setDraftFaculty(value);
    window.location.hash = searchHash(draft, 1, value, route);
  }
  function submit(event) {
    event.preventDefault();
    const next = `#${searchHash(draft, 1, draftFaculty, route)}`;
    if (window.location.hash === next) setAttempt(value => value + 1);
    else window.location.hash = next;
  }
  return <section className={`panel home-panel search-panel${staffOnly ? ' directory-panel' : ' place-finder'}`} lang="en" aria-labelledby="search-title">
    <p className="eyebrow">{staffOnly ? 'Faculty & staff' : 'Campus search'}</p>
    <h1 id="search-title" ref={heading} tabIndex="-1">{staffOnly ? 'Staff directory' : 'Find a place'}</h1>
    <p className="card-description">{staffOnly ? 'Find your teacher, their office and the best way to get in touch.' : 'Find classrooms, laboratories and the places you need on campus.'}</p>
    <div className={staffOnly ? 'directory-search-tools' : undefined}>
    <form className={`home-search${staffOnly ? '' : ' place-search-form'}`} role="search" onSubmit={submit}>
      <label className="sr-only" htmlFor="room-query">{staffOnly ? 'Staff name' : 'Room, block, place or staff name'}</label>
      <div className={staffOnly ? undefined : 'place-search-input'}>{!staffOnly && <AppIcon name="search" />}
      <input id="room-query" type="search" maxLength={80} value={draft}
        onChange={event => setDraft(event.target.value)} placeholder={staffOnly ? 'Search by staff name' : 'Room or place name'} autoComplete="off" />
      </div>
      <button className="submit-button" type="submit">Search</button>
    </form>
    {staffOnly ? <StaffGroupFilter groups={groups} value={draftFaculty} onChange={changeFaculty} />
      : <div className="place-search-options"><a href={draft.trim() ? `#${searchHash(draft, 1, '', 'directory')}` : '#directory'}><AppIcon name="directory" />Looking for a teacher?</a>
        <details className="place-staff-filter" open={faculty ? true : undefined}><summary>Staff filters<AppIcon name="chevron" /></summary><p>Search for staff within a group.</p>
          <StaffGroupFilter groups={groups} value={draftFaculty} onChange={changeFaculty} />
        </details></div>}
    </div>
    <div aria-live="polite" aria-busy={state.status === 'loading'}>
      {state.status === 'empty' && (staffOnly ? <div className="directory-empty"><span className="directory-empty-icon"><AppIcon name="directory" /></span><h2>Who are you looking for?</h2><p>Enter a full name or part of a name to find an office and contact details.</p></div> : <PlaceSearchEmpty />)}
      {state.status === 'loading' && <p role="status">{staffOnly ? 'Searching staff…' : 'Searching campus…'}</p>}
      {state.status === 'error' && <div className={staffOnly ? undefined : 'place-search-error'} role="alert" ><p>Search unavailable. {state.message}</p>
        <button className="secondary-button" onClick={() => setAttempt(value => value + 1)}>Retry search</button></div>}
      {state.status === 'ready' && <>
        <div className="directory-results-bar"><p role="status">{state.data.count ? `Results: ${state.data.count}` : staffOnly ? 'No staff found. Check the spelling, try part of a name or select another faculty.' : 'No matches'}</p>{(query || faculty) && <a href={staffOnly ? '#directory' : '#search'}>Clear search</a>}</div>
        {!staffOnly && !state.data.count && <PlaceSearchEmpty noMatches />}
        <ul className={`search-results${staffOnly ? ' directory-results' : ' place-results'}`}>{state.data.results.map(item => <Result key={`${item.type}-${item.id}`} item={item} />)}</ul>
        {(Number(page) > 1 || state.data.next_page) && <nav className="search-pagination" aria-label="Result pages">
          {Number(page) > 1 && <a href={`#${searchHash(query, Number(page) - 1, faculty, route)}`}>← Previous</a>}
          <span>Page {state.data.page}</span>
          {state.data.next_page && <a href={`#${searchHash(query, state.data.next_page, faculty, route)}`}>Next →</a>}
        </nav>}
      </>}
    </div>
    <div className="panel-footer home-footer"><a className="home-profile-link" href="#home">← Back to home</a>
      <a href="#chat">Ask the campus assistant →</a></div>
  </section>;
}
