import {useEffect,useState} from 'react';
import {apiRequest} from '../auth.js';

export default function CampusPhotoUpload({type,id}) {
 const [photos,setPhotos]=useState([]),[image,setImage]=useState(null),[caption,setCaption]=useState('');
 const [status,setStatus]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{
  if(!id||!['room','place','block','entrance'].includes(type))return;
  let live=true;setPhotos([]);setStatus('');
  apiRequest('campus/photos',{query:new URLSearchParams({type,id})}).then(({response,data})=>{
   if(live && response.ok)setPhotos(data.photos||[]);
  }).catch(()=>{if(live)setStatus('Photos unavailable.');});
  return ()=>{live=false};
 },[type,id]);
 if(!id)return null;
 async function submit(e){
  e.preventDefault();if(!image)return;
  if(image.size>4*1024*1024){setStatus('Select an image no larger than 4 MB.');return;}
  setBusy(true);setStatus('Uploading…');
  try{
   const {response:sessionResponse,data:session}=await apiRequest('auth/me');
   if(!sessionResponse.ok)throw Error('Please sign in again.');
   const form=new FormData();form.set('type',type);form.set('id',String(id));form.set('image',image);form.set('caption',caption);
   const {response,data}=await apiRequest('campus/photos',{method:'POST',body:form,headers:{'X-CSRFToken':session.csrf_token},timeout:45000});
   if(!response.ok)throw Error(data?.detail||'Upload failed.');
   setStatus(data.detail);setImage(null);setCaption('');e.target.reset();
   const listing=await apiRequest('campus/photos',{query:new URLSearchParams({type,id})});
   if(listing.response.ok)setPhotos(listing.data.photos||[]);
  }catch(err){setStatus(err.message||'Upload failed.');}finally{setBusy(false);}
 }
 return <section className="sdu-photo-upload" aria-label="Campus photos">
  <h3>Location photos</h3>
  {!photos.length && <p>No published photos for this location.</p>}
  {photos.some(p=>!p.approved) && <p role="status">Your pending photos are visible to you and administrators. Other users will see them after approval.</p>}
  {photos.length>0&&<div className="sdu-photo-grid">{photos.map(p=><figure key={p.id}>
   <a href={p.url} target="_blank" rel="noreferrer"><img src={p.url} alt={p.caption||'Campus location photograph'} loading="lazy" /></a>
   <figcaption>{p.caption||'Campus photo'}{!p.approved&&' · Awaiting approval'}</figcaption>
  </figure>)}</div>}
  <form onSubmit={submit}><label>Upload a photo (JPG, PNG or WebP, up to 4 MB)
   <input type="file" accept="image/jpeg,image/png,image/webp" required onChange={e=>setImage(e.target.files?.[0]||null)} /></label>
   <label>Photo caption (optional)<input maxLength={160} value={caption} onChange={e=>setCaption(e.target.value)} placeholder="Photo of the entrance" /></label>
   <button type="submit" className="secondary-button" disabled={busy||!image}>{busy?'Uploading…':'Upload photo'}</button>
  </form>
  <p className="map-disclaimer">New photos become public after administrator approval. Do not upload photos of people without their permission.</p>
  {status&&<p role="status">{status}</p>}
 </section>;
}
