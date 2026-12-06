import { useEffect, useRef, useState } from 'react';
import { authRequest, isSession, SESSION_EXPIRED } from './auth.js';
import AppIcon from './AppIcon.jsx';
import './app-shell.css';

const DESTINATIONS = [
  ['home', 'Home', 'Overview'], ['search', 'Find a place', 'Rooms & laboratories'],
  ['map', 'Navigator', '2D map & directions'], ['directory', 'Staff Directory', 'People & offices'],
  ['services', 'Services', 'Hours & contacts'], ['chat', 'Chatbot', 'Campus assistant'],
  ['student', 'My SDU', 'Schedule & transcript'],
  ['tour', 'Campus Tour', '3D view & room tours'],
];
const TITLES = { profile: 'My account', ...Object.fromEntries(DESTINATIONS.map(([key, label]) => [key, label])) };

export default function AppShell({ route, hash, session, onSignedOut, children }) {
  const [accountOpen, setAccountOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [chatViewport, setChatViewport] = useState(null);
  const account = useRef(null);
  const accountButton = useRef(null);
  const more = useRef(null);
  const lifecycle = useRef(null);
  const busy = useRef(false);

  useEffect(() => {
    if (route !== 'chat') return;
    const viewport = window.visualViewport;
    let frame;
    const update = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setChatViewport({
        height: viewport?.height || window.innerHeight,
        keyboard: document.activeElement?.id === 'campus-question' && (viewport?.scale || 1) === 1 && window.innerHeight - (viewport?.height || window.innerHeight) > 150,
      }));
    };
    update();
    viewport?.addEventListener('resize', update);
    window.addEventListener('resize', update);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', update);
    return () => {
      cancelAnimationFrame(frame);
      viewport?.removeEventListener('resize', update);
      window.removeEventListener('resize', update);
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', update);
    };
  }, [route]);

  useEffect(() => {
    const controller = new AbortController();
    lifecycle.current = controller;
    return () => controller.abort();
  }, []);
  useEffect(() => { setAccountOpen(false); more.current?.close(); }, [hash]);
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 901px)');
    const closeOnDesktop = () => { if (desktop.matches) more.current?.close(); };
    desktop.addEventListener('change', closeOnDesktop);
    return () => desktop.removeEventListener('change', closeOnDesktop);
  }, []);
  useEffect(() => {
    if (!accountOpen) return;
    function dismiss(event) {
      if (event.type === 'keydown') {
        if (event.key === 'Escape') { setAccountOpen(false); accountButton.current?.focus(); }
      } else if (!account.current?.contains(event.target)) setAccountOpen(false);
    }
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('keydown', dismiss);
    return () => { document.removeEventListener('pointerdown', dismiss); document.removeEventListener('keydown', dismiss); };
  }, [accountOpen]);

  async function logout() {
    if (busy.current) return;
    busy.current = true;
    setPending(true); setError('');
    const signal = lifecycle.current.signal;
    try {
      // Refresh the CSRF token: profile/security actions can rotate it during this session.
      const current = await authRequest('me', { signal });
      if (current.response.status === 401) { onSignedOut(SESSION_EXPIRED); return; }
      if (!current.response.ok || !isSession(current.data)) throw new Error();
      const { response } = await authRequest('logout', { method: 'POST', signal,
        headers: { 'X-CSRFToken': current.data.csrf_token } });
      if (response.status === 401) { onSignedOut(SESSION_EXPIRED); return; }
      if (response.status !== 204) throw new Error();
      onSignedOut('You have signed out.');
    } catch {
      if (!signal.aborted) setError('We couldn’t confirm sign-out. Please try again.');
    } finally {
      busy.current = false;
      if (!signal.aborted) setPending(false);
    }
  }

  const initials = session.email.slice(0, 2).toUpperCase();
  function navItems() {
    return DESTINATIONS.filter(([key]) => (key !== 'directory' || session.can_view_directory)
      && (key !== 'student' || session.profile_type === 'STUDENT')).map(([key, label, detail]) => <a key={key} href={`#${key}`} aria-label={label}
      onClick={() => more.current?.close()} aria-current={route === key ? 'page' : undefined}>
      <AppIcon name={key} /><span>{label}<small aria-hidden="true">{detail}</small></span>{route === key && <span className="nav-active-dot" />}
    </a>);
  }
  return <div className={`campus-app${route === 'chat' ? ` campus-app-chat${chatViewport?.keyboard ? ' is-keyboard-open' : ''}` : ''}`}
    style={route === 'chat' && chatViewport ? { '--chat-view-height': `${chatViewport.height}px` } : undefined}>
    <aside className="app-sidebar" aria-label="Campus workspace">
      <a className="app-brand" href="#home"><img src="/brand/sdu-university-logo.svg" width="42" height="42" alt="SDU University" />
        <span>Campus<span>Assistant</span></span></a>
      <p className="sidebar-label">Your campus, connected</p>
      <nav className="app-navigation" aria-label="Main navigation">{navItems()}</nav>
      <a className="sidebar-help" href="#chat"><span className="sidebar-help-icon"><AppIcon name="chat" /></span>
        <strong>A little help finding your way?</strong><span>Ask about people, places or services.</span><b>Ask the assistant <AppIcon name="arrow" /></b></a>
      <div className="sidebar-footer"><span className="campus-dot" /> SDU University<span>Kaskelen, Kazakhstan</span></div>
    </aside>

    <div className="app-workspace">
      <header className="app-topbar">
        <a className="mobile-brand" href="#home" aria-label="Campus Assistant home"><img src="/brand/sdu-university-logo.svg" alt="" width="32" height="32" /><span>Campus Assistant</span></a>
        <div className="app-breadcrumb"><span>Campus</span><span aria-hidden="true">/</span><strong>{TITLES[route]}</strong></div>
        <div className="app-account" ref={account}>
          <button className="account-trigger" ref={accountButton} type="button" aria-label="Account menu"
            aria-expanded={accountOpen} aria-controls="account-popover" onClick={() => setAccountOpen(v => !v)}>
            <span className="account-avatar" aria-hidden="true">{initials}</span><span className="account-trigger-label">My account</span><AppIcon name="chevron" />
          </button>
          {accountOpen && <div className="account-popover" id="account-popover">
            <div className="account-popover-email"><small>Signed in as</small><strong>{session.email}</strong></div>
            <a href="#profile" onClick={() => setAccountOpen(false)}><AppIcon name="profile" />My profile</a>
            <a href="#profile?section=preferences" onClick={() => setAccountOpen(false)}><AppIcon name="map" />Navigation preferences</a>
            <a href="#profile?section=security" onClick={() => setAccountOpen(false)}><AppIcon name="shield" />Sign-in and security</a>
            {session.can_moderate_photos && <a href="/admin/campus/campusphoto/?approved__exact=0"><AppIcon name="shield" />Review photos</a>}
            {session.can_moderate_descriptions && <a href="/admin/campus/roomdescriptionsuggestion/?reviewed__exact=0"><AppIcon name="shield" />Review descriptions</a>}
            <button type="button" disabled={pending} onClick={logout}><AppIcon name="logout" />{pending ? 'Signing out…' : 'Sign out'}</button>
          </div>}
        </div>
      </header>
      {error && <p className="app-shell-error" role="alert">{error}</p>}
      <div className={`app-content${['map', 'tour'].includes(route) ? ' app-content-map' : ''}`}>{children}</div>
      <footer className="app-content-footer"><span>SDU Campus Assistant</span><span>Find your place. Make yourself at home.</span></footer>
    </div>

    <nav className="mobile-navigation" aria-label="Mobile navigation">
      {[['home', 'Home'], ['map', 'Map'], ['chat', 'Assistant']].map(([key, label]) => <a key={key} href={`#${key}`} aria-current={route === key ? 'page' : undefined}><AppIcon name={key} /><span>{label}</span></a>)}
      <button type="button" aria-label="More sections" aria-haspopup="dialog" aria-expanded={moreOpen}
        className={!['home', 'map', 'chat'].includes(route) ? 'is-active' : ''}
        onClick={() => { more.current.showModal(); setMoreOpen(true); }}><AppIcon name="more" /><span>More</span></button>
    </nav>
    <dialog className="mobile-sections-dialog" ref={more} aria-labelledby="more-title" onClose={() => setMoreOpen(false)}
      onClick={event => { if (event.target === event.currentTarget) more.current.close(); }}>
      <div className="mobile-sections-inner"><div className="mobile-sections-heading"><h2 id="more-title">Explore your campus</h2>
        <button className="app-icon-button" aria-label="Close sections" onClick={() => more.current.close()}><AppIcon name="close" /></button></div>
        <nav className="app-navigation" aria-label="More navigation">{navItems()}</nav>
        <a className="mobile-profile-link" href="#profile" onClick={() => more.current.close()}><AppIcon name="profile" />My profile & settings<AppIcon name="arrow" /></a>
      </div>
    </dialog>
  </div>;
}
