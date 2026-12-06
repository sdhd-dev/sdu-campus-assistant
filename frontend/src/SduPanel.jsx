import { useEffect, useState } from 'react';
import { apiRequest, SESSION_EXPIRED } from './auth.js';
import AppIcon from './AppIcon.jsx';
import './sdu.css';

function useConnection(onSignedOut) {
  const [state,setState] = useState({status:'loading'});
  const [attempt,retry] = useState(0);
  useEffect(() => {
    const controller=new AbortController();
    apiRequest('sdu/status',{signal:controller.signal}).then(({response,data})=>{
      if(controller.signal.aborted)return;
      if(response.status===401){onSignedOut?.(SESSION_EXPIRED);return;}
      if(!response.ok)throw Error();
      setState({status:'ready',...data});
    }).catch(()=>{if(!controller.signal.aborted)setState({status:'error'});});
    return ()=>controller.abort();
  },[onSignedOut,attempt]);
  return [state,()=>retry(value=>value+1)];
}
function display(value) { return value == null || value === '' ? 'Not provided' : String(value); }
function fetched(value) { const date=new Date(value);return Number.isNaN(date.getTime()) ? 'Time unavailable' : date.toLocaleString('en-GB',{timeZone:'Asia/Almaty'}); }
function useProviderWait() {
  const [wait,setWait]=useState(0);
  useEffect(()=>{if(!wait)return;const timer=setTimeout(()=>setWait(value=>Math.max(0,value-1)),1000);return ()=>clearTimeout(timer);},[wait]);
  return [wait,value=>setWait(Number.isInteger(value)?Math.min(3600,Math.max(1,value)):60)];
}

export function SduConnectionCard({onSignedOut,onChanged}) {
  const [state,reload]=useConnection(onSignedOut);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const [wait,setWait]=useProviderWait();
  const result=new URLSearchParams(window.location.hash.split('?')[1] || '').get('sdu');
  const messages={connected:'SDU connected. Your data is available in My SDU.',denied:'Connection cancelled. Your existing account still works.',invalid_state:'This connection link is no longer valid. Start Connect SDU again.',expired_attempt:'This connection attempt expired. Please start again.',connection_failed:'SDU could not be connected. Please try again.',upstream_unavailable:'SDU is temporarily unavailable. Please try again.',upstream_timeout:'SDU took too long to respond. Please try connecting again.',permission_required:'Profile access was not granted. Start Connect SDU to review permissions.',sdu_reconnect_required:'SDU Platform needs you to sign in or complete verification again.',reconnect_required:'Please start Connect SDU again.',rate_limited:'SDU is receiving too many requests. Please wait before reconnecting.'};
  if(state.status==='loading')return <section id="profile-sdu" tabIndex="-1" aria-label="SDU connection" aria-busy="true" />;
  if(state.status==='ready'&&!state.available&&!state.connected)return null;
  async function action(disconnect=false) {
    setBusy(true);setError('');
    try {
      const fresh=await apiRequest('sdu/status');
      if(fresh.response.status===401){onSignedOut?.(SESSION_EXPIRED);return;}
      if(!fresh.response.ok)throw Error();
      const {response,data}=await apiRequest(`sdu/${disconnect?'disconnect':'connect'}`,{method:'POST',timeout:25000,allowErrorResponse:true,headers:{'X-CSRFToken':fresh.data.csrf_token}});
      if(response.status===401){onSignedOut?.(SESSION_EXPIRED);return;}
      if(response.status===429)setWait(data.retry_after);
      if(!response.ok)throw Error(data.detail || 'SDU could not be connected. Please try again.');
      if(disconnect){reload();await onChanged?.();}
      else if(typeof data.authorization_url==='string'&&data.authorization_url.startsWith('https://'))window.location.assign(data.authorization_url);
      else throw Error('Invalid connection response.');
    }catch(error){setError(error.message || 'SDU connection is temporarily unavailable.');}finally{setBusy(false);}
  }
  return <section className="sdu-connection-card" id="profile-sdu" tabIndex="-1" aria-labelledby="sdu-connection-title">
    <div className="sdu-card-heading"><span className="sdu-icon"><AppIcon name="student" /></span><div><h2 id="sdu-connection-title">Your SDU account</h2><p>Profile, schedule and transcript in one place.</p></div></div>
    {state.status==='error' ? <p role="alert">Could not load your SDU connection. <button onClick={reload}>Retry</button></p> : <>
      {state.connected ? <><p className="sdu-connected-as">Connected as <strong>{state.identity?.fullname || state.identity?.student_id}</strong></p><div className="directory-actions"><a className="directory-action directory-action-primary" href="#student">Open My SDU<AppIcon name="arrow" /></a><button type="button" className="directory-action" disabled={busy} onClick={()=>action(true)}>Disconnect SDU</button><button type="button" className="directory-action" disabled={busy||wait>0} onClick={()=>action()}>Reconnect</button></div></>
        : <><p>Connect to see your classes and open routes to rooms listed in our campus directory.</p><button type="button" className="directory-action directory-action-primary" disabled={busy||wait>0} onClick={()=>action()}>Connect SDU<AppIcon name="arrow" /></button></>}
      <p className="sdu-provider-note">Connection via SDU Platform, an independent service. You choose access on its consent page. We do not ask for your SDU password.</p>
    </>}
    {messages[result]&&<p className="sdu-feedback" role="status">{messages[result]}</p>}
    {error&&<p className="sdu-feedback" role="alert">{error}</p>}
    {wait>0&&<p>Try connecting again in {wait}s.</p>}
  </section>;
}

export default function SduPanel({onSignedOut}) {
  const [connection,reloadConnection]=useConnection(onSignedOut);
  const [tab,setTab]=useState('schedule'),[attempt,retry]=useState(0),[state,setState]=useState({status:'idle'}),[visible,setVisible]=useState(30);
  const [wait,setWait]=useProviderWait();
  useEffect(()=>{
    if(!connection.connected){setState({status:'idle'});return;}
    const controller=new AbortController();setState({status:'loading'});setVisible(30);
    apiRequest(`sdu/${tab}`,{signal:controller.signal,timeout:110000,allowErrorResponse:true}).then(({response,data})=>{
      if(controller.signal.aborted)return;
      if(response.status===401&&!data.code){onSignedOut?.(SESSION_EXPIRED);return;}
      if(!response.ok){if(response.status===429)setWait(data.retry_after);setState({status:'error',message:data.detail || 'Could not load SDU data.',code:data.code});return;}
      setState({status:'ready',data});
    }).catch(()=>{if(!controller.signal.aborted)setState({status:'error',message:'Could not reach SDU. Please try again.'});});
    return ()=>controller.abort();
  },[connection.connected,tab,attempt,onSignedOut]);
  const rows=tab==='schedule'?state.data?.schedule:state.data?.courses;
  return <section className="panel sdu-panel" aria-labelledby="student-title"><p className="eyebrow">Your student workspace</p><h1 id="student-title">My SDU</h1><p className="card-description">Your own university data, shared with your permission.</p>
    {connection.status==='loading'?<p role="status">Checking your connection…</p>:connection.status==='error'?<p role="alert">Could not load the connection. <button onClick={reloadConnection}>Retry</button></p>:!connection.connected?<><SduConnectionCard onSignedOut={onSignedOut} onChanged={reloadConnection}/>{!connection.available&&<p>SDU connection is not configured on this server yet. Campus search, maps and chat remain available.</p>}</>:<>
      <div className="sdu-tabs" role="tablist" aria-label="Student data">{[['profile','Profile'],['schedule','Schedule'],['transcript','Transcript']].map(([key,label])=><button key={key} type="button" role="tab" aria-selected={key===tab} onClick={()=>setTab(key)}>{label}</button>)}</div>
      <div className="sdu-data-toolbar"><p>{tab==='schedule'?'Classes and rooms':tab==='transcript'?'Academic transcript':'Student profile'}</p><button className="directory-action" type="button" disabled={state.status==='loading'||wait>0} onClick={()=>retry(value=>value+1)}><AppIcon name="refresh"/>Refresh</button></div>
      {state.status==='loading'&&<p className="sdu-loading" role="status">Loading from SDU… This can take a moment.</p>}
      {state.status==='error'&&<div className="sdu-data-error" role="alert"><p>{state.message}</p><button type="button" className="directory-action" disabled={wait>0} onClick={()=>retry(value=>value+1)}>{wait>0?`Try again in ${wait}s`:'Try again'}</button>{['reconnect_required','sdu_reconnect_required','permission_required'].includes(state.code)&&<a className="directory-action" href="#profile?section=sdu">Review SDU connection</a>}</div>}
      {state.status==='ready'&&<div className="sdu-data-view" aria-live="polite"><p className="sdu-fetched">Read from SDU: {fetched(state.data.fetched_at)} · Almaty time</p>
        {tab==='profile'?<dl className="sdu-profile-data">{[['fullname','Name'],['student_id','Student ID'],['email','Email']].map(([key,label])=><div key={key}><dt>{label}</dt><dd>{display(state.data[key])}</dd></div>)}</dl>:!rows?.length?<p className="sdu-empty">SDU returned no {tab==='schedule'?'classes for the current term':'transcript records'}.</p>:tab==='schedule'?<div className="sdu-schedule-list">{rows.slice(0,visible).map((lesson,index)=><article className="sdu-lesson" key={index}><div className="sdu-lesson-time"><strong>{display(lesson.day_of_week)}</strong><span>{lesson.start_time&&lesson.end_time?`${lesson.start_time}–${lesson.end_time}`:'Time unavailable'}</span></div><div className="sdu-lesson-body"><h2>{display(lesson.course_name || lesson.course_code)}</h2><p>{[lesson.lesson_type,lesson.section,lesson.teacher].filter(Boolean).join(' · ')}</p><p>{lesson.is_online===true?'Online':[lesson.room,lesson.building].filter(Boolean).join(' · ')||'Room not provided'}</p>{lesson.navigation_target&&<a className="directory-action" href={`#/map?type=room&id=${lesson.navigation_target.id}&navigate=1`}>Directions<AppIcon name="arrow"/></a>}</div></article>)}</div>:<div className="sdu-transcript-list">{rows.slice(0,visible).map((course,index)=><article className="sdu-course" key={index}><h2>{display(course.course_name || course.course_code)}</h2>{course.course_code&&<p>{course.course_code}</p>}<dl>{[['letter_grade','Grade'],['grade_percent','Score'],['credits','Credits'],['ects','ECTS']].map(([key,label])=><div key={key}><dt>{label}</dt><dd>{display(course[key])}</dd></div>)}</dl></article>)}</div>}
        {rows?.length>visible&&<button type="button" className="directory-action" onClick={()=>setVisible(value=>value+30)}>Show more ({rows.length-visible} remaining)</button>}
      </div>}
      <a className="sdu-manage-link" href="#profile?section=sdu">Manage SDU connection<AppIcon name="arrow"/></a>
    </>}
  </section>;
}

export function StudentOverview({onSignedOut}) {
  const [state]=useConnection(onSignedOut);
  if(state.status === 'loading')return null;
  if(!state.connected)return <section className="sdu-home-card"><span className="sdu-icon"><AppIcon name="student" /></span><div><span className="directory-label">For students</span><h2>Connect your student portal</h2><p>See your schedule here and get directions to your next classroom.</p></div><a className="directory-action directory-action-primary" href="#student">Connect SDU<AppIcon name="arrow" /></a></section>;
  return <section className="sdu-home-card"><span className="sdu-icon"><AppIcon name="student"/></span><div><span className="directory-label">My SDU</span><h2>{state.identity?.fullname?`Welcome, ${state.identity.fullname}`:'Your student workspace'}</h2><p>Your schedule, transcript and routes to recorded classrooms.</p></div><a className="directory-action directory-action-primary" href="#student">Open my schedule<AppIcon name="arrow"/></a></section>;
}
