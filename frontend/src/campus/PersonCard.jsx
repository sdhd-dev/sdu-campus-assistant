import AppIcon from '../AppIcon.jsx';
import ContactList from './ContactList.jsx';
import './directory-cards.css';

const doors = { LEFT: 'Left door', CENTRAL: 'Central door', RIGHT: 'Right door', HALL: 'Hall' };
const facultyName = faculty => faculty?.name && !/^block[\s_-]+[a-i]$/i.test(faculty.name) ? faculty.name : '';
const initials = name => String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(part => Array.from(part)[0]).join('').toUpperCase();

export function OfficeLocation({ office }) {
  return <>
    <div className="person-office-heading"><span className="office-icon"><AppIcon name="pin" /></span><div>
      <span className="directory-label">Office</span><p className="search-location">{office.source_room || office.room?.code || 'Room unavailable'}</p>
    </div></div>
    <div className="person-office-info">
      {(office.room || office.door) && <p className="directory-muted">{office.room && `Block ${office.room.block}${office.room.floor != null ? ` · ${office.room.floor === 0 ? 'Basement' : `Floor ${office.room.floor}`}` : ''}`}
        {office.door && `${office.room ? ' · ' : ''}${doors[office.door] || office.door}`}</p>}
      {office.position && <p className="person-position">{office.position}</p>}
      {facultyName(office.faculty) && <p className="directory-muted">{facultyName(office.faculty)}</p>}
    </div>
    {office.map_available && office.room ? <div className="directory-actions">
      <a className="directory-action" href={`#/map?type=room&id=${office.room.id}`}><AppIcon name="map" />Show on map</a>
      <a className="directory-action directory-action-primary" href={`#/map?type=room&id=${office.room.id}&navigate=1`}>Directions<AppIcon name="arrow" /></a>
    </div> : <p className="directory-muted">Map location not recorded.</p>}
  </>;
}

export default function PersonCard({ person }) {
  return <article className="person-card" aria-label={person.name}>
    <header className="person-card-header"><span className="person-avatar" aria-hidden="true">{initials(person.name)}</span>
      <div><p className="person-role">{({ TEACHER: 'Teacher', STAFF: 'Staff', UNKNOWN: 'SDU directory' })[person.role] || 'SDU directory'}</p>
        <h2>{person.title && `${person.title} `}{person.name}</h2></div>
    </header>
    <div className="person-offices">{person.offices?.length ? person.offices.map(office => <div className="person-office" key={office.id}><OfficeLocation office={office} /></div>)
      : <p className="directory-muted">Office and map location not recorded.</p>}</div>
    <section className="person-contacts" aria-label="Published contacts"><h3>Contact</h3><ContactList contacts={person.contacts} /></section>
  </article>;
}

export function RoomPeople({ people }) {
  if (!people?.length) return null;
  return <section className="room-people" aria-label="People listed for this office">
    <h3>People listed for this office</h3>
    <ul>{people.map(person => <li key={`${person.id}-${person.source_room}`}>
      {person.title && `${person.title} `}{person.name}{facultyName(person.faculty) && ` · ${facultyName(person.faculty)}`}
      {person.position && ` · ${person.position}`}
      {person.door && ` · ${doors[person.door] || person.door}`}
    </li>)}</ul>
  </section>;
}
