import { useEffect, useRef, useState } from 'react';
import { apiRequest, SESSION_EXPIRED } from './auth.js';
import FacilityCard from './campus/FacilityCard.jsx';
import ContactList from './campus/ContactList.jsx';
import AppIcon from './AppIcon.jsx';
import './search.css';
const dayNames = {MON:'Monday',TUE:'Tuesday',WED:'Wednesday',THU:'Thursday',FRI:'Friday',SAT:'Saturday',SUN:'Sunday'};
const weeklySummary = hours => Object.entries(hours || {}).map(([day,value]) =>
  `${dayNames[day] || day}: ${value.closed ? 'Closed' : `${value.opens}–${value.closes}`}`).join('; ');

export default function ServicesPanel({ hash, onSignedOut }) {
  const params = new URLSearchParams(hash.split('?')[1] || '');
  const slug = params.get('slug') || '';
  const query = params.get('q') || '';
  const [draft,setDraft] = useState(query);
  useEffect(()=>setDraft(query),[query]);
  const [state,setState] = useState({status:'loading'});
  const [attempt,setAttempt] = useState(0);
  const heading = useRef(null);
  useEffect(()=>{ heading.current?.focus(); },[slug]);
  useEffect(()=>{
    const controller = new AbortController();
    setState({status:'loading',slug});
    apiRequest('campus/services',{signal:controller.signal,query:slug ? new URLSearchParams({slug}) : undefined})
      .then(({response,data})=>{
        if(controller.signal.aborted)return;
        if(response.status===401){onSignedOut(SESSION_EXPIRED);return;}
        if(!response.ok)throw new Error(response.status===404 ? 'Service not found.' : 'Please try again.');
        if(slug ? !data?.is_service : !Array.isArray(data?.services))throw new Error('Invalid service response.');
        setState({status:'ready',slug,data});
      }).catch(error=>{if(!controller.signal.aborted)setState({status:'error',slug,message:error.message});});
    return ()=>controller.abort();
  },[slug,attempt,onSignedOut]);
  const currentState = state.slug === slug ? state : {status:'loading'};
  const normalize = value => String(value || '').normalize('NFKC').toLowerCase().replace(/[\s-]+/g,'');
  const matches = !slug && currentState.status === 'ready' ? currentState.data.services.filter(place =>
    [place.name, place.room_code, ...(place.aliases || [])].some(value=>normalize(value).includes(normalize(query)))) : [];
  const serviceLink = code => `#services?${new URLSearchParams({slug:code,...(query ? {q:query} : {})})}`;
  return <section className="panel home-panel search-panel services-panel" lang="en">
    <p className="eyebrow">University services</p>
    <h1 ref={heading} tabIndex="-1">{slug ? 'Service details' : 'Plan your campus visit'}</h1>
    {!slug && <p className="card-description">Find the right office, check visiting hours and get in touch.</p>}
    {slug && <a className="directory-back-link" href={query ? `#services?${new URLSearchParams({q:query})}` : '#services'}>← All services</a>}
    {!slug && <form className="home-search" role="search" onSubmit={event=>{
      event.preventDefault();window.location.hash = draft.trim() ? `services?${new URLSearchParams({q:draft.trim()})}` : 'services';
    }}>
      <label className="sr-only" htmlFor="service-query">Service name or office number</label>
      <input id="service-query" type="search" value={draft} maxLength={80} onChange={event=>setDraft(event.target.value)}
        placeholder="SSC, Advising Desk or D109" autoComplete="off" />
      <button className="submit-button" type="submit">Search</button>
    </form>}
    <div aria-live="polite" aria-busy={currentState.status==='loading'}>
      {currentState.status==='loading' && <p role="status">Loading services…</p>}
      {currentState.status==='error' && <div role="alert"><p>Services unavailable. {currentState.message}</p><button className="secondary-button" onClick={()=>setAttempt(v=>v+1)}>Retry services</button></div>}
      {currentState.status==='ready' && (slug ? <FacilityCard place={currentState.data} /> : <>
        <div className="directory-results-bar"><p role="status">{matches.length ? `Services: ${matches.length}` : query ? 'No services found. Try a service name or office number.' : 'No services have been added yet.'}</p>
          {query && <a href="#services">Clear search</a>}</div>
        <ul className="search-results service-grid">{matches.map(place=><li className="search-result service-summary" key={place.id}>
          <article aria-label={place.name}>
            <header className="service-summary-header"><span className="service-card-icon" aria-hidden="true"><AppIcon name="services" /></span><div><p className="directory-label">University service</p><h2><a href={serviceLink(place.code)}>{place.name}</a></h2></div></header>
            <p className="service-summary-location"><AppIcon name="pin" />{place.location || 'Location not provided'}</p>
            <dl className="service-summary-hours">
              <div><dt><AppIcon name="clock" />Opening hours</dt><dd>{place.opening_hours || weeklySummary(place.weekly_hours) || 'Not provided'}</dd></div>
              <div><dt>Working days</dt><dd>{place.working_days || 'Not provided'}</dd></div>
              {place.lunch_break && <div><dt>Lunch break</dt><dd>{place.lunch_break}</dd></div>}
              {place.document_collection_hours && <div><dt>Document collection</dt><dd>{place.document_collection_hours}</dd></div>}
            </dl>
            <ContactList contacts={place.contacts} />
            <div className="directory-actions"><a className="directory-action directory-action-primary" href={serviceLink(place.code)}>View details<AppIcon name="arrow" /></a>
              {place.map_available && <a className="directory-action" href={`#/map?type=place&id=${place.id}`}><AppIcon name="map" />Show on map</a>}</div>
          </article>
        </li>)}</ul>
      </>)}
    </div>
    <div className="panel-footer home-footer"><a href="#home">← Back to home</a></div>
  </section>;
}
