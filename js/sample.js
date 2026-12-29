// A made-up club, dated from today, so the demo always has something coming up.

import { addMin } from './time.js';

export function sampleClub(now) {
  const at = (day, time) => addMin(now.slice(0, 10) + 'T' + time, day * 1440);
  const item = (id, name, kind, more = {}) => ({ id, name, kind, home: 'Club room', place: 'Club room', state: 'ok', ...more });
  const booking = (id, who, purpose, start, end, lines, status, given = []) => ({
    id, who, purpose, start, end, status, given, back: [],
    lines: Object.entries(lines).map(([kind, count]) => ({ kind, count })),
  });
  return {
    version: 2,
    name: 'Sample student club',
    sample: true,
    maxDays: 14,
    items: [
      item('cam-1', 'Camera 1', 'Camera'),
      item('cam-2', 'Camera 2', 'Camera'),
      item('tent-1', 'Tent 1', 'Tent', { home: 'Storage B2', place: 'Storage B2' }),
      item('tent-2', 'Tent 2', 'Tent', { home: 'Storage B2', place: 'Storage B2' }),
      item('tent-3', 'Tent 3', 'Tent', { home: 'Storage B2', place: 'Storage B2' }),
      item('tent-4', 'Tent 4', 'Tent', { home: 'Storage B2', place: 'Storage B2', state: 'repair' }),
      item('spk-a', 'Speaker A', 'Speaker'),
      item('spk-b', 'Speaker B', 'Speaker', { place: 'Lecture Room 3' }),
      item('gtr-r', 'Red guitar', 'Guitar'),
      item('gtr-b', 'Black guitar', 'Guitar'),
      item('prj', 'Projector', 'Projector'),
      item('games', 'Board game box', 'Board games'),
    ],
    bookings: [
      booking('b-theo', 'Theo', 'Open mic', at(-4, '17:00'), at(-3, '21:00'), { Speaker: 1 }, 'returned', ['spk-b']),
      booking('b-ari', 'Ari', 'Photo walk', at(-4, '18:00'), at(-1, '20:00'), { Camera: 1 }, 'out', ['cam-1']),
      booking('b-mina', 'Mina', 'Band practice', at(-1, '18:00'), at(1, '20:00'), { Guitar: 1, Speaker: 1 }, 'out', ['gtr-r', 'spk-a']),
      booking('b-priya', 'Priya', 'Game night', at(0, '09:00'), at(1, '20:00'), { 'Board games': 1 }, 'approved'),
      booking('b-noor', 'Noor', 'Festival interviews', at(1, '10:00'), at(3, '18:00'), { Camera: 1 }, 'approved'),
      booking('b-luca', 'Luca', 'Movie night', at(1, '18:00'), at(1, '21:00'), { Projector: 1, Speaker: 1 }, 'asked'),
      booking('b-kai', 'Kai', 'Short film', at(2, '13:00'), at(2, '18:00'), { Camera: 2 }, 'approved'),
      booking('b-sam', 'Sam', 'Winter camp', at(4, '09:00'), at(6, '18:00'), { Tent: 2 }, 'approved'),
      booking('b-dev', 'Dev', 'Hiking trip', at(5, '09:00'), at(6, '12:00'), { Tent: 2 }, 'asked'),
    ].map((b) => (b.status === 'returned' ? { ...b, back: b.given, returnedAt: b.end } : b)),
  };
}

export const emptyClub = () => ({ version: 2, name: 'My club', sample: false, maxDays: 14, items: [], bookings: [] });
