import type { BusTrip, Network, Timetable } from '../bus';
import type { RealtimeFeed } from '../gtfsRt';
import { journeyChain, journeySteps, planJourneys, walk, type Journey, type RideLeg } from '../journey';
import { parisEpoch } from '../time';

const DAY = '2026-12-09'; // Wednesday
const at = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return parisEpoch(DAY, h * 60 + m);
};
const hhmm = (ms: number) =>
  new Date(ms).toLocaleTimeString('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' });

/** Stops (ID = name) with their coordinates. Université ↔ St Lazare ≈ 170 m, Gare Centre ↔ PEM ≈ 160 m. */
const STOPS: Record<string, [number, number]> = {
  Home: [43.97, 4.7],
  'Gare Centre': [43.9424, 4.8066],
  'PEM Gare Routière (Avignon)': [43.9415, 4.808],
  Université: [43.9494, 4.8193],
  'St Lazare': [43.9509, 4.8195],
  'Grand Avignon': [43.9102, 4.8873],
  'Gare Routière (Carpentras)': [44.05, 5.05],
};

const sec = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return h * 3600 + m * 60;
};
function trip(id: string, line: string, stops: [string, string][], network?: Network): BusTrip {
  return {
    id,
    line,
    service: 'WEEK',
    limited: false,
    headsign: stops[stops.length - 1][0],
    stops: stops.map(([name, t]) => [name, sec(t)]),
    ...(network && { network }),
  };
}

function timetable(trips: BusTrip[]): Timetable {
  return {
    version: 6,
    fetchedAt: 0,
    lineColors: {},
    stopNames: Object.fromEntries(Object.keys(STOPS).map((n) => [n, n])),
    stopCoords: STOPS,
    trips,
    calendar: { WEEK: { days: [true, true, true, true, true, false, false], start: '2026-11-01', end: '2026-12-31' } },
    added: {},
    removed: {},
  };
}

const stop = (name: string) => ({ kind: 'stop' as const, name });
const rides = (j: Journey) => j.legs.filter((l): l is RideLeg => l.kind === 'ride');
const summary = (j: Journey) =>
  j.legs.map((l) => (l.kind === 'ride' ? `${l.line} ${hhmm(l.departure)}-${hhmm(l.arrival)}` : `walk ${l.from}>${l.to}`));

const L1 = trip('l1', 'L1', [
  ['Home', '08:00'],
  ['Gare Centre', '08:15'],
]);
const L22 = trip('22', '22', [
  ['Gare Centre', '08:20'],
  ['Université', '08:28'],
]);
const SLOW = trip('slow', '9', [
  ['Home', '07:55'],
  ['Université', '08:40'],
]);
const ZOU = trip(
  'zou-prox:905',
  '905',
  [
    ['Gare Routière (Carpentras)', '07:00'],
    ['PEM Gare Routière (Avignon)', '07:45'],
    ['Université', '07:55'],
  ],
  'zou',
);
const C3 = (id: string, t: string, t2: string) =>
  trip(id, 'C3', [
    ['St Lazare', t],
    ['Grand Avignon', t2],
  ]);

describe('planJourneys', () => {
  it('finds a direct trip, leaving to be at the stop 2 minutes early', () => {
    const [j, ...rest] = planJourneys(timetable([L1]), null, stop('Home'), stop('Gare Centre'), at('07:50'));
    expect(rest).toEqual([]);
    expect(summary(j)).toEqual(['L1 08:00-08:15']);
    expect(hhmm(j.departure)).toBe('07:58');
    expect(j.rides).toBe(1);
  });

  it('combines a ZOU! coach and an ORIZO bus, walking between two nearby stops', () => {
    const tt = timetable([ZOU, C3('c3a', '08:30', '08:50')]);
    const [j] = planJourneys(tt, null, stop('Gare Routière (Carpentras)'), stop('Grand Avignon'), at('06:50'));
    expect(summary(j)).toEqual(['905 07:00-07:55', 'walk Université>St Lazare', 'C3 08:30-08:50']);
    expect(rides(j).map((r) => r.network)).toEqual(['zou', 'orizo']);
    expect(rides(j)[0].stops).toEqual(['Gare Routière (Carpentras)', 'PEM Gare Routière (Avignon)', 'Université']);
    expect(j.walkMeters).toBe(walk(170).m);
  });

  it('offers a slower option with fewer transfers next to the fastest one', () => {
    const tt = timetable([L1, L22, SLOW]);
    const list = planJourneys(tt, null, stop('Home'), stop('Université'), at('07:50'));
    expect(list.map(summary)).toEqual([['9 07:55-08:40'], ['L1 08:00-08:15', '22 08:20-08:28']]);
  });

  it('lists the next departures, soonest first', () => {
    const tt = timetable([C3('c3a', '08:30', '08:50'), C3('c3b', '09:00', '09:20'), C3('c3c', '09:30', '09:50')]);
    const list = planJourneys(tt, null, stop('St Lazare'), stop('Grand Avignon'), at('08:00'), 2);
    expect(list.map(summary)).toEqual([['C3 08:30-08:50'], ['C3 09:00-09:20']]);
  });

  it('drops a journey that leaves earlier only to wait for the same connection', () => {
    const early = trip('early', 'A', [
      ['Gare Centre', '08:00'],
      ['Université', '08:10'],
    ]);
    const late = trip('late', 'A', [
      ['Gare Centre', '08:30'],
      ['Université', '08:40'],
    ]);
    const tt = timetable([early, late, C3('c3', '09:00', '09:20')]);
    const list = planJourneys(tt, null, stop('Gare Centre'), stop('Grand Avignon'), at('07:55'));
    expect(list.map(summary)).toEqual([['A 08:30-08:40', 'walk Université>St Lazare', 'C3 09:00-09:20']]);
  });

  it('starts from a position: walks to the stop first', () => {
    const here = { kind: 'point' as const, coords: [43.9705, 4.7] as [number, number], label: 'Ma position' };
    const [j] = planJourneys(timetable([L1]), null, here, stop('Gare Centre'), at('07:30'));
    const first = j.legs[0];
    expect(first).toMatchObject({ kind: 'walk', from: 'Ma position', to: 'Home' });
    expect(first.kind === 'walk' && first.end).toBe(at('07:58'));
  });

  it('walks when the destination is close, and drops the buses that arrive later', () => {
    const tt = timetable([
      trip('short', 'X', [
        ['Université', '08:20'],
        ['St Lazare', '08:22'],
      ]),
    ]);
    const list = planJourneys(tt, null, stop('Université'), stop('St Lazare'), at('08:00'));
    expect(list.map(summary)).toEqual([['walk Université>St Lazare']]);
    expect(list[0].rides).toBe(0);
  });

  it('applies ORIZO realtime delays and cancellations, never to ZOU! coaches', () => {
    const tt = timetable([L1, L22, ZOU, C3('c3a', '08:30', '08:50'), C3('c3b', '09:00', '09:20')]);
    const rt: RealtimeFeed = {
      timestamp: 0,
      trips: new Map([
        ['l1', { canceled: false, stops: new Map([['Gare Centre', at('08:19')]]) }],
        ['c3a', { canceled: true, stops: new Map() }],
        ['zou-prox:905', { canceled: true, stops: new Map() }],
      ]),
    };
    const [direct] = planJourneys(tt, rt, stop('Home'), stop('Gare Centre'), at('07:50'));
    expect(summary(direct)).toEqual(['L1 08:00-08:19']);
    expect(rides(direct)[0].realtime).toBe(true);
    const [coach] = planJourneys(tt, rt, stop('Gare Routière (Carpentras)'), stop('Grand Avignon'), at('06:50'));
    expect(summary(coach)).toEqual(['905 07:00-07:55', 'walk Université>St Lazare', 'C3 09:00-09:20']);
    expect(rides(coach)[0].realtime).toBe(false);
  });

  it('can’t board at a skipped stop', () => {
    const tt = timetable([L1, SLOW]);
    const rt: RealtimeFeed = { timestamp: 0, trips: new Map([['l1', { canceled: false, stops: new Map([['Home', null]]) }]]) };
    const list = planJourneys(tt, rt, stop('Home'), stop('Gare Centre'), at('07:50'));
    expect(list).toEqual([]);
  });

  it('finds nothing for an unknown stop', () => {
    expect(planJourneys(timetable([L1]), null, stop('Nowhere'), stop('Gare Centre'), at('07:50'))).toEqual([]);
  });
});

describe('journeySteps', () => {
  it('tells the journey step by step: walk, wait, ride, transfer, arrival', () => {
    const tt = timetable([ZOU, C3('c3a', '08:30', '08:50')]);
    const here = { kind: 'point' as const, coords: [44.051, 5.05] as [number, number], label: 'Ma position' };
    const [j] = planJourneys(tt, null, here, stop('Grand Avignon'), at('06:30'));
    const steps = journeySteps(j, 'Ma position', 'Campus Agroparc');
    expect(steps.map((s) => `${s.kind} ${hhmm(s.time)}`)).toEqual([
      'start 06:56',
      'walk 06:56',
      'wait 06:58',
      'ride 07:00',
      'alight 07:55',
      'walk 07:55',
      'wait 07:57', // 170 m: 2 min 57 s on foot
      'ride 08:30',
      'alight 08:50',
      'arrive 08:50',
    ]);
    expect(steps[2]).toMatchObject({ minutes: 2, stop: 'Gare Routière (Carpentras)' });
    expect(steps[4]).toMatchObject({ stop: 'Université', transfer: true });
    expect(steps[5]).toMatchObject({ to: 'St Lazare', minutes: 3, final: false });
    expect(steps[6]).toMatchObject({ minutes: 32, stop: 'St Lazare' });
    expect(steps[7]).toMatchObject({ minutes: 20 });
    expect(steps[8]).toMatchObject({ stop: 'Grand Avignon', transfer: false });
    expect(steps[9]).toMatchObject({ place: 'Campus Agroparc' });
  });
});

describe('journeyChain', () => {
  it('lists walks, lines and the waits at transfers, not the margin before the first vehicle', () => {
    const tt = timetable([ZOU, C3('c3a', '08:30', '08:50')]);
    const here = { kind: 'point' as const, coords: [44.051, 5.05] as [number, number], label: 'Ma position' };
    const [j] = planJourneys(tt, null, here, stop('Grand Avignon'), at('06:30'));
    expect(journeyChain(j).map((i) => (i.kind === 'ride' ? `${i.kind} ${i.leg.line}` : `${i.kind} ${i.minutes}`))).toEqual([
      'walk 2',
      'ride 905',
      'walk 3',
      'wait 32',
      'ride C3',
    ]);
  });

  it('shows the shortest change (2 minutes at the same stop), and nothing but the line for a direct trip', () => {
    const L22B = trip('22b', '22', [
      ['Gare Centre', '08:17'],
      ['Université', '08:25'],
    ]);
    const [j] = planJourneys(timetable([L1, L22B]), null, stop('Home'), stop('Université'), at('07:50'));
    expect(journeyChain(j).map((i) => (i.kind === 'ride' ? i.leg.line : `${i.kind} ${i.minutes}`))).toEqual([
      'L1',
      'wait 2',
      '22',
    ]);
    const [direct] = planJourneys(timetable([L1]), null, stop('Home'), stop('Gare Centre'), at('07:50'));
    expect(journeyChain(direct).map((i) => i.kind)).toEqual(['ride']);
  });
});
