// A made-up club, dated from today, so the demo always has a show coming up.

import { addMin } from './time.js';
import { freezePast } from './planner.js';

export function sampleClub(now) {
  const at = (day, time) => addMin(now.slice(0, 10) + 'T' + time, day * 1440);
  const part = (player, type) => ({ player, type });
  const session = (id, day, from, to, title, place, songIds, kind = 'rehearsal') => ({
    id, kind, title, start: at(day, from), end: at(day, to), place, songIds,
  });
  const late = ['overdue', 'thursday'];
  const socks = ['laundry', 'onesock'];
  const room = ['keymat', 'second'];

  const club = {
    version: 1,
    name: 'Sample band club',
    sample: true,
    travelMin: 30,
    gear: [
      { id: 'g-red', name: 'Red guitar', type: 'Guitar', owner: '', lend: 'yes', home: 'Club room' },
      { id: 'g-black', name: 'Black guitar', type: 'Guitar', owner: '', lend: 'yes', home: 'Club room' },
      { id: 'g-dev', name: "Dev's guitar", type: 'Guitar', owner: 'Dev', lend: 'no', home: '' },
      { id: 'b-club', name: 'Club bass', type: 'Bass', owner: '', lend: 'yes', home: 'Club room' },
      { id: 'b-theo', name: "Theo's bass", type: 'Bass', owner: 'Theo', lend: 'ask', home: '' },
      { id: 'k-stage', name: 'Stage keyboard', type: 'Keyboard', owner: '', lend: 'yes', home: 'Club room' },
      { id: 'a-one', name: 'Amp 1', type: 'Amp', owner: '', lend: 'yes', home: 'Club room' },
      { id: 'a-two', name: 'Amp 2', type: 'Amp', owner: '', lend: 'yes', home: 'Club room' },
      { id: 'c-one', name: 'Cajon', type: 'Cajon', owner: '', lend: 'yes', home: 'Club room' },
    ],
    songs: [
      { id: 'overdue', title: 'Overdue', team: 'The Late Returns', parts: [part('Mina', 'Guitar'), part('Mina', 'Amp'), part('Jo', 'Bass'), part('Ari', 'Keyboard')] },
      { id: 'thursday', title: 'Ask Me Thursday', team: 'The Late Returns', parts: [part('Mina', 'Guitar'), part('Jo', 'Bass')] },
      { id: 'laundry', title: 'Laundry Day', team: 'Static Socks', parts: [part('Sam', 'Guitar'), part('Sam', 'Amp'), part('Dev', 'Guitar'), part('Dev', 'Amp'), part('Priya', 'Bass')] },
      { id: 'onesock', title: 'One Sock', team: 'Static Socks', parts: [part('Sam', 'Guitar'), part('Sam', 'Amp'), part('Priya', 'Bass')] },
      { id: 'keymat', title: 'Key Under the Mat', team: 'Second Floor', parts: [part('Luca', 'Guitar'), part('Noor', 'Bass'), part('Kai', 'Cajon')] },
      { id: 'second', title: 'Stairs', team: 'Second Floor', parts: [part('Luca', 'Keyboard'), part('Noor', 'Bass'), part('Kai', 'Cajon')] },
    ],
    sessions: [
      session('s0', -1, '19:00', '21:00', 'Late Returns practice', 'Practice Room A', late),
      session('s1', 2, '18:30', '20:30', 'Late Returns practice', 'Practice Room A', late),
      session('s2', 2, '19:00', '21:00', 'Static Socks practice', 'Practice Room B', socks),
      session('s3', 4, '18:00', '20:00', 'Second Floor practice', 'Practice Room A', room),
      session('s4', 6, '19:00', '21:00', 'Static Socks practice', 'Practice Room A', socks),
      session('s5', 7, '17:00', '19:00', 'Late Returns practice', 'Practice Room A', late),
      session('s6', 7, '19:00', '21:00', 'Second Floor practice', 'Practice Room B', room),
      session('s7', 9, '18:00', '20:00', 'Static Socks practice', 'Practice Room A', socks),
      session('s8', 11, '17:00', '20:00', 'Full run-through', 'Main Hall', [...late, ...socks, ...room]),
      session('show', 12, '18:30', '21:00', 'Winter Showcase', 'Main Hall', [...late, ...socks, ...room], 'show'),
    ],
    holds: [
      { id: 'h-ari', gearId: 'k-stage', who: 'Ari', start: at(-3, '20:00'), end: at(-1, '23:00'), returned: false },
      { id: 'h-sam', gearId: 'g-black', who: 'Sam', start: at(3, '18:00'), end: at(5, '20:00'), returned: false },
    ],
    loans: [],
    checks: { s0: { 'a-one': true, 'a-two': true, 'b-club': true, 'k-stage': true, 'g-black': true } },
  };
  return freezePast(club, now);
}

export const emptyClub = () => ({
  version: 1, name: 'My band club', sample: false, travelMin: 30,
  gear: [], songs: [], sessions: [], holds: [], loans: [], checks: {},
});
