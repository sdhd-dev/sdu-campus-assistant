import { apiRequest, SESSION_EXPIRED } from './auth.js';
import { useEffect, useRef, useState } from 'react';
import './home.css';
import { searchHash } from './SearchPanel.jsx';
import AppIcon from './AppIcon.jsx';
import { StudentOverview } from './SduPanel.jsx';

// Shared campus sections, used for navigation and protected-route recognition.
export const SECTIONS = [
  { hash: 'student', title: 'My SDU', text: 'Your own schedule, profile and transcript.', icon: <><path d="m3 8 9-5 9 5-9 5-9-5Z" /><path d="M6 10v7l6 4 6-4v-7" /></> },
  {
    hash: 'search',
    title: 'Find a place',
    text: 'Find a room, office, or laboratory.',
    icon: (
      <>
        <circle cx="11" cy="11" r="6.5" />
        <path d="m16 16 4.5 4.5" />
      </>
    ),
  },
  {
    hash: 'map',
    title: 'Navigator',
    text: 'Find your way with the 2D map and step-by-step directions.',
    icon: (
      <>
        <path d="M9 4 3.5 6v14L9 18l6 2 5.5-2V4L15 6 9 4Z" />
        <path d="M9 4v14M15 6v14" />
      </>
    ),
  },
  {
    hash: 'tour',
    title: 'Campus Tour',
    text: 'Look around the 3D campus and step inside rooms.',
    icon: <path d="m9 4 12 8-12 8V4Z" />,
  },
  {
    hash: 'services',
    title: 'Services',
    text: 'View service locations, published hours and contacts.',
    icon: (
      <>
        <rect x="4" y="4" width="6.5" height="6.5" rx="1.5" />
        <rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5" />
        <rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5" />
        <rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5" />
      </>
    ),
  },
  {
    hash: 'directory',
    title: 'Directory',
    text: 'Look up where faculty and staff have their offices.',
    icon: (
      <>
        <circle cx="9" cy="8" r="3" />
        <path d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5" />
        <path d="M16 5.5a3 3 0 0 1 0 5.5M18 14.2c1.8.6 3 2.3 3 4.8" />
      </>
    ),
  },
];

export default function HomePanel({ session, onSignedOut }) {
  const role = session.profile_type || 'VISITOR';
  const roleSections = {
    STUDENT: ['search', 'student', 'directory', 'services', 'map', 'tour'],
    STAFF: ['directory', 'search', 'services', 'map', 'tour'],
    VISITOR: ['tour', 'map', 'search', 'services'],
  }[role] || ['search', 'map', 'services', 'tour'];
  const canViewDirectory = Boolean(session.can_view_directory);
  const roleTitle = { STUDENT: 'Student essentials', STAFF: 'Staff workspace', VISITOR: 'Explore SDU' }[role];
  const [catalog, setCatalog] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    apiRequest('campus/catalog', { signal: controller.signal }).then(({ response, data }) => {
      if (controller.signal.aborted) return;
      if (response.status === 401) { onSignedOut?.(SESSION_EXPIRED); return; }
      if (response.ok) setCatalog(data.quick_places);
    }).catch(() => {});
    return () => controller.abort();
  }, [onSignedOut]);
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);

  return (
    <section className="panel home-panel dashboard-home" aria-labelledby="home-title">
      <div className="home-hero">
        <div className="home-hero-kicker"><p className="eyebrow">Welcome to your campus</p><span className="home-campus-tag"><span className="campus-dot" />SDU University</span></div>
        <h1 id="home-title" tabIndex="-1" ref={heading}>Where do you need to go?</h1>
        <p className="card-description">Find a familiar face. Discover a new place. Get there with confidence.</p>
        <form className="home-search dashboard-search" role="search" onSubmit={event => {
          event.preventDefault();
          window.location.hash = searchHash(new FormData(event.currentTarget).get('q') || '');
        }}>
          <label className="sr-only" htmlFor="home-search-input">Search the campus</label>
          <div className="dashboard-search-field"><AppIcon name="search" /><input id="home-search-input" type="search" name="q"
            placeholder={canViewDirectory ? 'Room, name or service' : 'Room, place or service'} maxLength={80} autoComplete="off" /></div>
          <button className="submit-button" type="submit">Search<AppIcon name="arrow" /></button>
        </form>
        <div className="quick-examples" aria-label="Search examples"><span>Try searching</span>{['E204', canViewDirectory ? 'Staff Directory' : 'Library', 'SSC'].map(q => <a key={q} href={q === 'Staff Directory' ? '#directory' : `#${searchHash(q)}`}>{q}<span aria-hidden="true">↗</span></a>)}</div>
      </div>

      {session.suggested_role && !canViewDirectory && <p className="sdu-home-card">Confirm your SDU email to unlock your {session.suggested_role === 'STUDENT' ? 'student' : 'staff'} workspace. <a href="#profile?section=affiliation">Verify email</a></p>}
      {role === 'STUDENT' && <StudentOverview onSignedOut={onSignedOut} />}
      <div className="home-task-grid" aria-label="Quick actions">
        {[
          ['directory', 'Find a teacher', 'Find the right person and their office.', 'Browse directory'],
          ['map', 'Find your way', 'Choose a destination. We’ll help with the route.', 'Open navigator'],
          ['chat', 'Just ask', 'Questions about campus? Start a conversation.', 'Ask the assistant'],
        ].filter(([key]) => key !== 'directory' || canViewDirectory).map(([key, title, description, action]) => <a key={key} className={`home-task home-task-${key}`} href={`#${key}`}>
          <span className="home-task-icon"><AppIcon name={key} /></span><h2>{title}</h2><p>{description}</p><span className="home-task-action">{action}<AppIcon name="arrow" /></span>
        </a>)}
      </div>

      <div className="home-bottom-grid">
        <section className="home-shortcuts" aria-label="Your campus shortcuts">
          <div className="home-section-heading"><div><p className="eyebrow">Make it your campus</p><h2>{roleTitle}</h2></div><span className="home-section-icon"><AppIcon name="services" /></span></div>
          <p>{role === 'STUDENT' ? 'Your everyday campus essentials, in one place.' : role === 'STAFF' ? 'People, spaces and support for your working day.' : 'A good place to start your visit.'}</p>
          <nav aria-label="Campus sections"><ul className="home-grid">{roleSections.filter(key => key !== 'directory' || canViewDirectory).map(key => SECTIONS.find(section => section.hash === key)).map(section => <li key={section.hash}>
            <a className="home-shortcut-link" href={`#${section.hash}`}><AppIcon name={section.hash} /><span>{section.title}</span><AppIcon name="arrow" /></a>
          </li>)}</ul></nav>
        </section>
        <section className="home-discover" aria-labelledby="discover-title">
          <p className="eyebrow">A little orientation</p><h2 id="discover-title">Get to know SDU</h2>
          <p>Take a look around before you head out.</p>
          {catalog?.length > 0 && <ul className="home-campus-links">{catalog.slice(0, 5).map(item => <li key={`${item.type}-${item.id}`}><a href={`#${searchHash(item.type === 'room' ? item.name : `Block ${item.code}`)}`}>{item.type === 'room' ? item.name : `Block ${item.code}`}<span aria-hidden="true">↗</span></a></li>)}</ul>}
          <a className="home-tour-link" href="#tour"><AppIcon name="tour" /><span>Explore the 3D campus</span><AppIcon name="arrow" /></a>
        </section>
      </div>
    </section>
  );
}

// Shown for a section that has not been built yet.
export function SectionPlaceholder({ title }) {
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);

  return (
    <section className="panel home-panel" aria-labelledby="soon-title">
      <p className="eyebrow"><span className="eyebrow-rule" aria-hidden="true" />Coming later</p>
      <h1 id="soon-title" tabIndex="-1" ref={heading}>{title}</h1>
      <p className="card-description">This feature is planned and is not available yet.</p>
      <div className="panel-footer home-footer">
        <a className="home-profile-link" href="#home">← Back to home</a>
      </div>
    </section>
  );
}
