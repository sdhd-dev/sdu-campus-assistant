import AppIcon from '../AppIcon.jsx';
import ContactList from './ContactList.jsx';
const days = {MON:'Monday',TUE:'Tuesday',WED:'Wednesday',THU:'Thursday',FRI:'Friday',SAT:'Saturday',SUN:'Sunday'};
export default function ServiceDetails({ place }) {
  const weekly = place.weekly_hours || {};
  return <div className="service-details">
    <div className="service-detail-columns">
      <section className="service-info-section" aria-label="Plan your visit">
        <h3><AppIcon name="clock" />Plan your visit</h3>
        <dl className="service-facts">
          <div><dt>Opening hours</dt><dd>{place.opening_hours || 'Not provided'}</dd></div>
          <div><dt>Working days</dt><dd>{place.working_days || 'Not provided'}</dd></div>
          <div><dt>Lunch break</dt><dd>{place.lunch_break || 'Not provided'}</dd></div>
          {place.document_collection_hours && <div><dt>Document collection</dt><dd>{place.document_collection_hours}</dd></div>}
        </dl>
        {Object.keys(weekly).length > 0 && <details className="service-weekly"><summary>Weekly schedule<AppIcon name="chevron" /></summary><dl className="service-facts">
          {Object.entries(days).map(([day,label]) => <div key={day}><dt>{label}</dt>
            <dd>{!weekly[day] ? 'Not provided' : weekly[day].closed ? 'Closed' : `${weekly[day].opens}–${weekly[day].closes}`}</dd></div>)}
        </dl></details>}
        {place.schedule_note && <p className="service-schedule-note">{place.schedule_note}</p>}
      </section>
      <section className="service-info-section" aria-label="Published contacts"><h3><AppIcon name="mail" />Get in touch</h3><ContactList contacts={place.contacts} empty="Contact details unavailable." />
        {place.service_staff?.length > 0 && <div className="service-team"><h4>Service team</h4><ul>{place.service_staff.map(person => <li key={person.name}><strong>{person.name}</strong><span>{person.role}</span></li>)}</ul></div>}
      </section>
    </div>
  </div>;
}
