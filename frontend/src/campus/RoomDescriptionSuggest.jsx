import {useEffect,useState} from 'react';
import {apiRequest} from '../auth.js';

export default function RoomDescriptionSuggest({roomId, roomCode, description}) {
  const [value,setValue]=useState('');
  const [opened,setOpened]=useState(false);
  const [pending,setPending]=useState(false);
  const [status,setStatus]=useState('');
  const [busy,setBusy]=useState(false);
  useEffect(()=>{
    let live=true;setOpened(false);setValue('');setStatus('');setPending(false);
    if(!roomId)return ()=>{live=false};
    apiRequest('campus/room-descriptions',{query:new URLSearchParams({room:roomId})})
      .then(({response,data})=>{if(live && response.ok)setPending(!!data.pending);}).catch(()=>{});
    return ()=>{live=false};
  },[roomId]);
  if(!roomId)return null;
  async function submit(event){
    event.preventDefault();setBusy(true);setStatus('');
    try {
      const auth=await apiRequest('auth/me');
      if(!auth.response.ok)throw Error('Please sign in again.');
      const result=await apiRequest('campus/room-descriptions',{method:'POST',headers:{'Content-Type':'application/json','X-CSRFToken':auth.data.csrf_token},body:JSON.stringify({room:String(roomId),description:value})});
      if(!result.response.ok)throw Error(result.data?.detail||'Could not submit description.');
      setPending(true);setOpened(false);setStatus(result.data.detail);setValue('');
    }catch(error){setStatus(error.message||'Submission failed.');}finally{setBusy(false);}
  }
  return <section className="sdu-room-description-editor" aria-label={`Room ${roomCode} description`}>
    <h3>Room description</h3>
    {description && !description.includes('Preliminary room record') && !description.includes('Предварительная запись по нумерации') ? <p>{description}</p> : <p>No verified room description has been published yet.</p>}
    {pending ? <p role="status">Your description suggestion is awaiting administrator review.</p> : <>
      <button type="button" className="secondary-button" onClick={()=>setOpened(!opened)}>{opened?'Cancel':'Suggest description'}</button>
      {opened&&<form onSubmit={submit}>
        <label>Describe what this room is used for (English)
          <textarea rows={4} maxLength={1200} minLength={15} required value={value} onChange={event=>setValue(event.target.value)} placeholder="For example: Classroom used for lectures and group activities."/>
        </label>
        <p>Descriptions are reviewed by an administrator before publication. Do not include private personal details.</p>
        <button type="submit" className="secondary-button" disabled={busy||value.trim().length<15}>{busy?'Submitting…':'Send for review'}</button>
      </form>}
    </>}
    {status && <p role="status">{status}</p>}
  </section>;
}
