import PhotoGallery from './PhotoGallery.jsx';
import ServiceDetails from './ServiceDetails.jsx';
import AppIcon from '../AppIcon.jsx';
import './facility-card.css';

export default function FacilityCard({ place }) {
  return <article className={`facility-card${place.is_service ? ' service-detail-card' : ''}`} aria-label={place.name}>
    <header className="facility-card-header">{place.is_service && <span className="service-card-icon" aria-hidden="true"><AppIcon name="services" /></span>}<div>
    {place.is_service && <p className="directory-label">University service</p>}
    <h2>{place.name}</h2>
    <p className="facility-location">{place.location || (place.block ? `Block ${place.block.code}` : 'Location not confirmed')}
      {place.floor != null && ` · ${place.floor === 0 ? 'Basement' : `Floor ${place.floor}`}`}</p>
    </div></header>
    {!place.is_service && <><p className="facility-category">{place.category === 'LABORATORY' ? 'Laboratory' : place.category === 'AUDITORIUM' ? 'Auditorium' : place.category === 'LIBRARY' ? 'Library' : 'Campus facility'}</p><PhotoGallery place={place} /></>}
    {place.description && <p className="facility-description">{place.description}</p>}
    {place.details?.length > 0 && <ul className="facility-details">{place.details.map(detail => <li key={detail}>{detail}</li>)}</ul>}
    {!place.is_service && place.service_staff?.length > 0 && <><h3>Responsible people</h3><ul>{place.service_staff.map(person => <li key={person.name}>{person.name} — {person.role}</li>)}</ul></>}
    {place.is_service ? <ServiceDetails place={place} /> : place.opening_hours && <p>Opening hours: {place.opening_hours}</p>}
    {place.map_available && <div className="directory-actions"><a className="directory-action" href={`#/map?${new URLSearchParams({ type: 'place', id: String(place.id) })}`}><AppIcon name="map" />Show on map</a>
      {place.is_service && <a className="directory-action directory-action-primary" href={`#/map?type=place&id=${place.id}&navigate=1`}>Directions<AppIcon name="arrow" /></a>}</div>}
    {place.is_service && !place.map_available && <p className="directory-muted">Map location unavailable.</p>}
    {place.is_service && <details className="service-photos"><summary>Photos<AppIcon name="chevron" /></summary><PhotoGallery place={place} /></details>}
  </article>;
}
