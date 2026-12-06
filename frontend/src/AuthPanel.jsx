import { useCallback, useEffect, useState } from 'react';
import HomePanel, { SECTIONS, SectionPlaceholder } from './HomePanel.jsx';
import SearchPanel from './SearchPanel.jsx';
import ServicesPanel from './ServicesPanel.jsx';
import MapPanel from './MapPanel.jsx';
import ChatPanel from './ChatPanel.jsx';
import SduPanel from './SduPanel.jsx';
import LoginForm from './LoginForm.jsx';
import ProfilePanel from './ProfilePanel.jsx';
import RegistrationForm from './RegistrationForm.jsx';
import { ApiError, authRequest, isSession } from './auth.js';
import AppShell from './AppShell.jsx';
import VerifyRoleDialog from './VerifyRoleDialog.jsx';

// Pages that only a signed-in person may see. Anyone else is sent to the login page.
const PROTECTED = ['home', 'profile', 'chat', ...SECTIONS.map((section) => section.hash)];

function nameFromHash(hash) {
  return hash.replace(/^#\/?/, '').split('?')[0];
}

// A signed-in person lands on the home page unless the address names another page.
function routeFromHash(hash) {
  const name = nameFromHash(hash);
  return PROTECTED.includes(name) ? name : 'home';
}

export default function AuthPanel({ onView }) {
  const [state, setState] = useState({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [hash, setHash] = useState(window.location.hash);
  const [page, setPage] = useState(() => {
    const name = nameFromHash(window.location.hash);
    return name === 'login' || PROTECTED.includes(name) ? 'login' : 'register';
  });
  const [notice, setNotice] = useState('');
  const [verificationDismissed, setVerificationDismissed] = useState(false);
  const profileUpdated = useCallback(data => setState(previous => previous.status === 'authenticated'
    ? { ...previous, session: { ...previous.session, ...data } }
    : previous), []);
  // Stable callback keeps session checking attached for this component's lifetime.
  const signedOut = useCallback((message) => {
    setNotice(message);
    setState({ status: 'anonymous' });
    setPage('login');
    window.location.hash = 'login';
  }, []);

  useEffect(() => {
    function navigate() {
      setHash(window.location.hash);
      if (window.location.hash === '#login') setPage('login');
      if (window.location.hash === '#register') setPage('register');
    }
    window.addEventListener('hashchange', navigate);
    return () => window.removeEventListener('hashchange', navigate);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    setState({ status: 'loading' });
    authRequest('me', { signal: controller.signal }).then(({ response, data }) => {
      if (controller.signal.aborted) return;
      if (response.status === 401) {
        setState({ status: 'anonymous' });
        // Someone who is not signed in opened a members-only address: show the login page.
        if (PROTECTED.includes(nameFromHash(window.location.hash))) {
          setPage('login');
          window.location.hash = 'login';
        }
      } else {
        if (!response.ok || !isSession(data)) throw new ApiError('protocol', response.status);
        setState({ status: 'authenticated', session: data });
      }
    }).catch(error => { if (!controller.signal.aborted) setState({ status: 'error', message: error.message || 'The campus service is unavailable. Please try again shortly.' }); });
    return () => controller.abort();
  }, [attempt]);

  let view = null;
  let content;
  if (state.status === 'authenticated') {
    view = 'profile';
    const route = routeFromHash(hash);
    if (route === 'profile') {
      content = <ProfilePanel session={state.session} onSignedOut={signedOut} onProfileUpdated={profileUpdated} />;
    } else if (route === 'home') {
      content = <HomePanel session={state.session} onSignedOut={signedOut} />;
    } else if (route === 'search' || route === 'directory') {
      content = route === 'directory' && !state.session.can_view_directory
        ? <section className="panel"><h1>Staff Directory</h1><p>Confirm your SDU email to view teachers, their contacts and offices.</p><a className="link-button" href="#profile?section=affiliation">Verify SDU email</a></section>
        : <SearchPanel hash={hash} onSignedOut={signedOut} />;
    } else if (route === 'map' || route === 'tour') {
      content = <MapPanel hash={hash} onSignedOut={signedOut} />;
    } else if (route === 'student') {
      content = <SduPanel onSignedOut={signedOut} />;
    } else if (route === 'services') {
      content = <ServicesPanel hash={hash} onSignedOut={signedOut} />;
    } else if (route === 'chat') {
      content = <ChatPanel csrfToken={state.session.csrf_token} canViewDirectory={state.session.can_view_directory} onSignedOut={signedOut} />;
    } else {
      const section = SECTIONS.find((item) => item.hash === route);
      content = <SectionPlaceholder title={section.title} />;
    }
    content = <AppShell route={route} hash={hash} session={state.session} onSignedOut={signedOut}>{content}</AppShell>;
    if (route !== 'profile' && state.session.suggested_role && state.session.verification_available
        && !state.session.can_view_directory && !verificationDismissed) {
      content = <>{content}<VerifyRoleDialog role={state.session.suggested_role} initialEmail={state.session.email}
        onClose={() => setVerificationDismissed(true)} onSignedOut={signedOut}
        onVerified={async () => {
          setVerificationDismissed(true);
          try {
            const {response, data} = await authRequest('me');
            if (response.status === 401) { signedOut('Please sign in again.'); return; }
            if (response.ok && isSession(data)) profileUpdated(data);
          } catch { setAttempt(value => value + 1); }
        }} /></>;
    }
  } else if (state.status === 'anonymous') {
    view = page;
    content = page === 'login'
      ? <LoginForm notice={notice} onLogin={(session) => {
        setNotice('');
        setVerificationDismissed(false);
        setState({ status: 'authenticated', session });
        window.location.hash = 'home';
      }} />
      : <RegistrationForm onRegistered={() => {
        setNotice('Your account is ready. Sign in to continue.');
        setPage('login'); window.location.hash = 'login';
      }} />;
  } else {
    content = (
      <section className="panel panel-waiting" aria-label="Account status">
        {state.status === 'loading' ? (
          <p className="waiting-line" role="status">
            <span className="waiting-dot" aria-hidden="true" />Checking your session…
          </p>
        ) : (
          <>
            <p role="alert">{state.message || 'The campus service is unavailable. Please try again shortly.'}</p>
            <button className="secondary-button" onClick={() => setAttempt((value) => value + 1)}>
              Try again
            </button>
          </>
        )}
      </section>
    );
  }

  // The camera follows navigation. Session checking and its error state hold
  // whichever viewpoint is already framed rather than adding a camera move.
  useEffect(() => { if (view) onView(view); }, [onView, view]);


  return <div id="authentication" className={state.status === 'authenticated' ? 'authenticated-workspace' : undefined} tabIndex="-1" key={view || state.status}>{content}</div>;
}
