import './place-details.css';

export function FacultyInfo({ block }) {
  if (!block) return null;
  if (!block.faculty_name) return null;
  return <div className="faculty-info">
    <p className="faculty-name">{block.faculty_name}</p>
  </div>;
}

export function displayRoomDescription(description) {
  if (!description || description.startsWith('Предварительная запись по нумерации') || description.startsWith('Preliminary room record') ||
    description.includes('Listed in the provisional SDU 3D reconstruction; use and exact location require verification.') ||
    description.includes('Размечен по предварительной 3D-модели SDU; назначение и точное расположение требуют проверки.')) return '';
  return description;
}

export function RoomDescription({ place }) {
  if (!['room', 'place', 'entrance'].includes(place.type) || !place.description) return null;
  const description = displayRoomDescription(place.description);
  if (!description) return null;
  if (place.type === 'entrance') return <EntranceDescription description={place.description} />;
  return <p className="room-description">{description}</p>;
}

export function EntranceDescription({ description }) {
  if (!description || [
    'Entrance reported by the project team; exact coordinates have not been collected.',
    'Entrance reported by the project team; its position on the schematic is provisional.',
  ].includes(description)) return null;
  return <p>{description}</p>;
}
