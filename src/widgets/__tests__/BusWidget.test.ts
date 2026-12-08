import type { BusTrip, Timetable } from '../../lib/bus';
import { parisEpoch } from '../../lib/time';
import { othersAfter, pinnedTo } from '../BusWidget';

const at = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return parisEpoch('2026-12-09', h * 60 + m); // Wednesday
};

/** Stops (ID = name). Montaigne is an Agroparc stop; Université ↔ St Lazare ≈ 170 m. */
const STOPS: Record<string, [number, number]> = {
  'Lycée Agricole': [43.93, 4.85],
  Magnanen: [43.94, 4.815],
  Université: [43.9494, 4.8193],
  'St Lazare': [43.9509, 4.8195],
  Montaigne: [43.91, 4.89],
};

const sec = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 3600 + m * 60;
};
const trip = (id: string, line: string, stops: [string, string][], zou = false): BusTrip => ({
  id,
  line,
  service: 'WEEK',
  limited: false,
  headsign: stops[stops.length - 1][0],
  stops: stops.map(([name, t]) => [name, sec(t)]),
  ...(zou && { network: 'zou' as const }),
});
const timetable = (trips: BusTrip[]): Timetable => ({
  version: 6,
  fetchedAt: 0,
  lineColors: {},
  stopNames: Object.fromEntries(Object.keys(STOPS).map((n) => [n, n])),
  stopCoords: STOPS,
  trips,
  calendar: { WEEK: { days: [true, true, true, true, true, false, false], start: '2026-11-01', end: '2026-12-31' } },
  added: {},
  removed: {},
});

// ZOU! 915 to Magnanen, then C2 to Université (3 min after the coach): faster than the direct 22.
const ZOU915 = trip(
  'zou-prox:915',
  '915',
  [
    ['Lycée Agricole', '07:03'],
    ['Magnanen', '07:18'],
  ],
  true,
);
const C2 = trip('c2', 'C2', [
  ['Magnanen', '07:21'],
  ['Université', '07:26'],
]);
const L22 = trip('22', '22', [
  ['Lycée Agricole', '07:05'],
  ['Université', '07:40'],
]);
const L5 = trip('5', '5', [
  ['Lycée Agricole', '07:10'],
  ['Montaigne', '07:30'],
]);

describe('BusWidget pins', () => {
  it('pins the next journey to each campus, transfers and ZOU! included', () => {
    const tt = timetable([ZOU915, C2, L22, L5]);
    const pinned = pinnedTo(tt, null, 'Lycée Agricole', ['Université', 'Montaigne'], at('06:50'));
    expect(pinned.map((p) => p.to)).toEqual(['Université', 'Montaigne']);
    const [centre, agroparc] = pinned;
    expect(centre.journey?.legs.map((l) => (l.kind === 'ride' ? l.line : l.kind))).toEqual(['915', 'C2']);
    expect(agroparc.journey?.legs.map((l) => (l.kind === 'ride' ? l.line : l.kind))).toEqual(['5']);
  });

  it('pins the next direct bus when no journey is found in the next hours, and nothing without a bus', () => {
    const late = trip('late', '22', [
      ['Lycée Agricole', '20:00'],
      ['Université', '20:30'],
    ]);
    const pinned = pinnedTo(timetable([late]), null, 'Lycée Agricole', ['Université', 'Montaigne'], at('06:50'));
    expect(pinned).toHaveLength(1);
    expect(pinned[0]).toMatchObject({ to: 'Université', departure: { line: '22' } });
    expect(pinned[0].journey).toBeUndefined();
  });

  it('lists the other departures without the bus a pinned journey takes here', () => {
    const tt = timetable([ZOU915, C2, L22, L5]);
    const pinned = pinnedTo(tt, null, 'Lycée Agricole', ['Université'], at('06:50'));
    const others = othersAfter(tt, null, 'Lycée Agricole', pinned, at('06:50'));
    expect(others.map((d) => d.line)).toEqual(['22', '5']);
  });
});
