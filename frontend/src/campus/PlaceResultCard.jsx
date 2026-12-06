import AppIcon from '../AppIcon.jsx';
import ContactList from './ContactList.jsx';
import PhotoGallery from './PhotoGallery.jsx';
import { RoomPeople } from './PersonCard.jsx';
import { FacultyInfo, RoomDescription, EntranceDescription } from './PlaceDetails.jsx';
import './facility-card.css';

const kinds = { CLASSROOM: 'Classroom', STAFF_OFFICE: 'Staff office', BARREL: 'Lecture hall', LABORATORY: 'Laboratory', UNKNOWN: 'Room' };
const categories = { LABORATORY: 'Laboratory', AUDITORIUM: 'Auditorium', LIBRARY: 'Library', OFFICE: 'Office' };
const entrances = { MAIN: 'Main entrance', G: 'Entrance G', I: 'Entrance I' };

export default function PlaceResultCard({ item }) {
  const room = item.type === 'room';
  const block = item.type === 'block';
  const category = block ? 'Campus block' : room ? kinds[item.kind] || 'Room' : item.is_service ? 'University service' : categories[item.category] || 'Campus place';
  const title = block ? `Block ${item.code}` : room ? item.kind === 'BARREL' && item.name ? `${item.name.replace(/^Бочка\s+/i, 'Barrel ')} — ${item.code}` : `Room ${item.code}` : item.name;
  const subtitle = room && item.kind !== 'BARREL' && item.name && ![`Room ${item.code}`, `Кабинет ${item.code}`, item.code].includes(item.name) ? item.name : '';
  const icon = category === 'Laboratory' ? 'flask' : block ? 'tour' : category === 'Library' ? 'book' : 'pin';
  const available = block ? Boolean(item.code) : room ? Boolean(item.id) && item.map_available !== false : Boolean(item.map_available);
  const mapParams = new URLSearchParams(block ? { type: 'block', code: item.code } : { type: item.type, id: String(item.id) });
  const hasPhotos = item.photo || item.extra_photos?.length;
  return <article className="place-result-card" aria-label={title}>
    <header className="place-result-header"><span className="place-result-icon" aria-hidden="true"><AppIcon name={icon} /></span><div>
      <span className="place-result-kind">{category}</span><h2>{title}</h2>{subtitle && <p className="place-result-subtitle">{subtitle}</p>}
    </div></header>
    {item.location && <p className="place-result-location"><AppIcon name="pin" />{item.location}</p>}
    <dl className="place-result-facts">
      <div><dt>Block</dt><dd>{item.block?.code || (block ? item.code : 'Not recorded')}</dd></div>
      {!block && <div><dt>Floor</dt><dd>{item.floor == null ? 'Not recorded' : item.floor === 0 ? 'Basement' : item.floor}</dd></div>}
      {!room && item.room_code && <div><dt>Room</dt><dd>{item.room_code}</dd></div>}
    </dl>
    <FacultyInfo block={item.block} />
    <RoomDescription place={item} />
    {item.details?.length > 0 && <ul className="place-result-tags">{item.details.map(detail => <li key={detail}>{detail}</li>)}</ul>}
    {item.opening_hours && <p className="place-result-hours"><AppIcon name="clock" /><span><small>Opening hours</small>{item.opening_hours}</span></p>}
    {item.is_service && <a className="place-service-link" href={`#services?${new URLSearchParams({slug:item.code})}`}>Hours, contacts and service details<AppIcon name="arrow" /></a>}
    {item.contacts?.length > 0 && !item.is_service && <ContactList contacts={item.contacts} />}
    {entrances[item.entrance?.code] && <p className="place-result-entrance"><AppIcon name="entrance" /><span><small>Recommended entrance</small>{entrances[item.entrance.code]}</span></p>}
    <EntranceDescription description={item.entrance?.description} />
    {room && item.people?.length > 0 && <details className="place-result-extra"><summary>People in this office ({item.people.length})<AppIcon name="chevron" /></summary><RoomPeople people={item.people} /></details>}
    {!item.is_service && item.service_staff?.length > 0 && <details className="place-result-extra"><summary>Responsible people ({item.service_staff.length})<AppIcon name="chevron" /></summary><ul>{item.service_staff.map(person => <li key={person.name}><strong>{person.name}</strong>{person.role && <span>{person.role}</span>}</li>)}</ul></details>}
    {hasPhotos && <details className="place-result-extra"><summary>Photos<AppIcon name="chevron" /></summary><PhotoGallery place={item} /></details>}
    {available ? <div className="directory-actions place-result-actions"><a className="directory-action" href={`#/map?${mapParams}`}><AppIcon name="map" />Show on map</a>
      <a className="directory-action directory-action-primary" href={`#/map?${mapParams}&navigate=1`}>Directions<AppIcon name="arrow" /></a></div>
      : <p className="place-result-unavailable">Map location unavailable.</p>}
  </article>;
}
