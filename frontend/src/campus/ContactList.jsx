import AppIcon from '../AppIcon.jsx';
import './directory-cards.css';

function contactLink(value) {
  const text = String(value || '').trim();
  if (/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(text)) return { href: `mailto:${text}`, icon: 'mail' };
  if (/^\+?[\d\s().-]+$/.test(text) && text.replace(/\D/g, '').length >= 6) return { href: `tel:${text.replace(/[^+\d]/g, '')}`, icon: 'phone' };
  if (/^https?:\/\//i.test(text)) return { href: text, icon: 'arrow' };
  return { icon: 'profile' };
}

export default function ContactList({ contacts, empty = 'Contact details unavailable.' }) {
  if (!contacts?.length) return <p className="directory-muted">{empty}</p>;
  return <dl className="contact-list">{contacts.map(contact => {
    const link = contactLink(contact.value);
    return <div className="contact-row" key={`${contact.label}-${contact.value}`}>
      <AppIcon name={link.icon} />
      <div><dt>{contact.label}</dt><dd>{link.href ? <a href={link.href}>{contact.value}</a> : contact.value}</dd></div>
    </div>;
  })}</dl>;
}
