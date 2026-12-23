import { RESTO_AGROPARC, RESTO_CENTRE_VILLE, RESTOS } from '../crous';
import type { RoomEvent } from '../edt';
import { LIBRARIES } from '../libraries';
import {
  dayContext,
  MAX_WALK_M,
  NEAR_CAMPUS_M,
  planNow,
  resolveBus,
  SOON_MS,
  siteOf,
  toItems,
  type BusPrefs,
  type NowPlan,
} from '../nowPlan';
import type { Place, Site } from '../placeContext';
import type { Timetable } from '../bus';
import { parisEpoch, weekday } from '../time';

const TUESDAY = '2026-12-22';
const SATURDAY = '2026-12-26';
const ROOM_CERI = 'S1 CERI';
const ROOM_CENTRE = '2E07';
const CAMPUSES: Record<string, string> = { [ROOM_CERI]: 'CERI', [ROOM_CENTRE]: 'Centre-ville' };
const campusOf = (room: string | undefined) => (room ? (CAMPUSES[room] ?? null) : null);
const PREFS: BusPrefs = { homeStop: 'Home', centreStop: 'Université', campusStop: 'Grand Avignon' };

const at = (hh: number, mm = 0, day = TUESDAY) => parisEpoch(day, hh * 60 + mm);

function ev(from: number, to: number, subject: string, room?: string, type = 'CM'): RoomEvent {
  return {
    start: new Date(from).toISOString(),
    end: new Date(to).toISOString(),
    title: `Matière : ${subject}\n${room ? `Salle : ${room}\n` : ''}Type : ${type}\n`,
    type,
    code: null,
    memo: null,
    favori: 'Test',
  };
}

const holiday = (day: string): RoomEvent => ({ ...ev(parisEpoch(day, 0), parisEpoch(day, 24 * 60), 'Férié'), title: 'Férié' });

type Setup = { events?: RoomEvent[]; travel?: RoomEvent[]; holidays?: RoomEvent[]; prefs?: Partial<BusPrefs> };

function plan(now: number, place: Place | null, { events = [], travel = [], holidays = [], prefs }: Setup = {}): NowPlan {
  const day = dayContext(now, toItems(events), toItems(travel), holidays);
  return planNow(day, campusOf, { ...PREFS, ...prefs }, place);
}

const COORDS: [number, number] = [43.94, 4.8];
/** On a campus (`site`), or off campus `distance` metres from both (or as given). */
const onCampus = (site: Site): Place => ({
  at: 0,
  coords: COORDS,
  site,
  nearHome: false,
  distance: { centre: site === 'centre' ? 0 : 6000, agroparc: site === 'agroparc' ? 0 : 6000 },
});
const offCampus = (nearHome: boolean, distance: Partial<Record<Site, number>> = {}): Place => ({
  at: 0,
  coords: COORDS,
  site: null,
  nearHome,
  distance: { centre: 3000, agroparc: 7000, ...distance },
});

const morningCeri = ev(at(10), at(12), 'Algorithmique', ROOM_CERI);

describe('siteOf', () => {
  it('maps campus names to the two campuses', () => {
    expect(siteOf('Centre-ville')).toBe('centre');
    expect(siteOf('CERI')).toBe('agroparc');
    expect(siteOf('Agrosciences')).toBe('agroparc');
    expect(siteOf('Non défini')).toBeNull();
    expect(siteOf(null)).toBeNull();
    expect(siteOf(undefined)).toBeUndefined();
  });
});

describe('timetable alone (no place)', () => {
  it('dates are what the tests think they are', () => {
    expect(weekday(TUESDAY)).toBe(2);
    expect(weekday(SATURDAY)).toBe(6);
  });

  it('class in progress: the class, the ring, the strip', () => {
    const p = plan(at(10, 30), null, { events: [morningCeri] });
    expect(p.view).toMatchObject({ kind: 'class', item: { subject: 'Algorithmique', room: ROOM_CERI } });
    expect(p).toMatchObject({ mode: 'class', classType: 'CM', bus: null, showStrip: true, located: false });
  });

  it('a day without classes: why, and nothing else', () => {
    expect(plan(at(9), null).view).toEqual({ kind: 'free', reason: 'noClass' });
    expect(plan(at(9, 0, SATURDAY), null).view).toEqual({ kind: 'free', reason: 'weekend' });
    const p = plan(at(9), null, { holidays: [holiday(TUESDAY)] });
    expect(p.view).toEqual({ kind: 'free', reason: 'holiday' });
    expect(p).toMatchObject({ mode: 'free', bus: null, showStrip: false });
  });

  it('before the first class: the bus from the home stop to its campus', () => {
    const p = plan(at(9), null, { events: [morningCeri] });
    expect(p.view).toEqual({ kind: 'bus' });
    expect(p.bus).toEqual({
      kind: 'toCampus',
      origin: { kind: 'stop', name: 'Home' },
      to: 'Grand Avignon',
      targets: ['Grand Avignon'],
      context: 'Algorithmique',
      arriveBy: at(10),
    });
    expect(p).toMatchObject({ mode: 'waiting', restoChips: [], showStrip: false });
  });

  it('before the first class at lunchtime: both restaurants under the bus', () => {
    const p = plan(at(12), null, { events: [ev(at(14), at(16), 'Réseaux', ROOM_CERI)] });
    expect(p.view.kind).toBe('bus');
    expect(p.restoChips).toEqual(RESTOS.map((r) => r.id));
  });

  it('without a home stop: a hint instead of the bus', () => {
    const p = plan(at(9), null, { events: [morningCeri], prefs: { homeStop: null } });
    expect(p).toMatchObject({ bus: null, needsHomeStop: true, view: { kind: 'next' } });
  });

  it('first class in 10 min: the class, no bus', () => {
    const p = plan(at(9, 50), null, { events: [morningCeri] });
    expect(p.view).toMatchObject({ kind: 'soon', window: SOON_MS, item: { subject: 'Algorithmique' } });
    expect(p).toMatchObject({ mode: 'class', bus: null, showStrip: true });
  });

  it('lunch between classes: the restaurant of the morning class’s campus', () => {
    const events = [ev(at(10), at(11, 30), 'Algorithmique', ROOM_CENTRE), ev(at(14), at(16), 'Réseaux', ROOM_CENTRE)];
    const p = plan(at(12), null, { events });
    expect(p).toMatchObject({ view: { kind: 'lunch' }, mode: 'lunch', restoId: RESTO_CENTRE_VILLE, bus: null });
    expect(p.compactNext?.subject).toBe('Réseaux');
  });

  it('travel slot: the bus between campuses', () => {
    const events = [ev(at(8), at(10), 'Algorithmique', ROOM_CERI), ev(at(10, 30), at(12), 'Droit', ROOM_CENTRE)];
    const p = plan(at(10, 5), null, { events, travel: [ev(at(10), at(10, 30), 'Temps de déplacement')] });
    expect(p.bus).toMatchObject({ kind: 'travel', origin: { kind: 'stop', name: 'Grand Avignon' }, to: 'Université' });
    expect(p.view.kind).toBe('bus');
  });

  it('waiting between classes: the countdown and the strip', () => {
    const events = [ev(at(14), at(14, 45), 'Algorithmique', ROOM_CERI), ev(at(16), at(18), 'Réseaux', ROOM_CERI)];
    const p = plan(at(15), null, { events });
    expect(p).toMatchObject({ view: { kind: 'next', item: { subject: 'Réseaux' } }, mode: 'waiting', showStrip: true });
  });

  it('after the last class: good night and the bus home', () => {
    const p = plan(at(19), null, { events: [ev(at(16), at(18), 'Réseaux', ROOM_CERI)] });
    expect(p).toMatchObject({ view: { kind: 'night' }, mode: 'night' });
    expect(p.bus).toMatchObject({ kind: 'home', origin: { kind: 'stop', name: 'Grand Avignon' }, to: 'Home' });
  });
});

describe('with the place', () => {
  it('changes nothing when the timetable already fits (on campus in class, at home before it)', () => {
    expect(plan(at(10, 30), onCampus('agroparc'), { events: [morningCeri] }).located).toBe(false);
    expect(plan(at(9), offCampus(true), { events: [morningCeri] })).toEqual(plan(at(9), null, { events: [morningCeri] }));
  });

  it('class in progress at home: the class and the bus from the home stop', () => {
    const p = plan(at(10, 30), offCampus(true), { events: [morningCeri] });
    expect(p.view).toMatchObject({ kind: 'toClass', started: true, item: { subject: 'Algorithmique' } });
    expect(p.bus).toMatchObject({
      kind: 'toCampus',
      origin: { kind: 'stop', name: 'Home' },
      to: 'Grand Avignon',
      arriveBy: at(10),
    });
    expect(p).toMatchObject({ mode: 'class', classType: 'CM', located: true, showStrip: false });
  });

  it('class in progress far from home: the bus from your position, any stop of the campus', () => {
    const p = plan(at(10, 30), offCampus(false), { events: [morningCeri] });
    expect(p.bus).toMatchObject({
      origin: { kind: 'position', coords: COORDS },
      to: 'Grand Avignon',
      targets: ['Grand Avignon', 'Montaigne', 'Agrosciences'],
    });
  });

  it('class in progress on the other campus: the bus between campuses', () => {
    const p = plan(at(10, 30), onCampus('centre'), { events: [morningCeri] });
    expect(p.view).toMatchObject({ kind: 'toClass', started: true });
    expect(p.bus).toMatchObject({ kind: 'travel', origin: { kind: 'stop', name: 'Université' }, to: 'Grand Avignon' });
  });

  it('a short walk from the campus: no bus', () => {
    const near = offCampus(false, { agroparc: NEAR_CAMPUS_M - 1 });
    expect(plan(at(10, 30), near, { events: [morningCeri] }).view.kind).toBe('class');
    expect(plan(at(9), near, { events: [morningCeri] })).toMatchObject({ view: { kind: 'soon' }, bus: null });
  });

  it('a class without a room: the timetable decides', () => {
    const events = [ev(at(10), at(12), 'Algorithmique')];
    expect(plan(at(10, 30), offCampus(true), { events })).toEqual(plan(at(10, 30), null, { events }));
  });

  it('on the campus before the first class: the class and its room, hours ahead, and the library', () => {
    const p = plan(at(8), onCampus('agroparc'), { events: [morningCeri] });
    expect(p.view).toMatchObject({ kind: 'soon', item: { room: ROOM_CERI } });
    expect(p.view.kind === 'soon' && p.view.window).toBe(3 * 3600_000); // since an hour before arriving
    expect(p).toMatchObject({ mode: 'waiting', bus: null, libraryId: LIBRARIES[1].id, showStrip: true, located: true });
    // Less than an hour to wait: no library.
    expect(plan(at(9, 15), onCampus('agroparc'), { events: [morningCeri] }).libraryId).toBeNull();
  });

  it('far from home before the first class: the bus from your position', () => {
    const p = plan(at(9), offCampus(false), { events: [morningCeri] });
    expect(p).toMatchObject({ view: { kind: 'bus' }, located: true, bus: { origin: { kind: 'position' } } });
  });

  it('off campus with the class about to start: the class and the bus', () => {
    const p = plan(at(9, 50), offCampus(true), { events: [morningCeri] });
    expect(p.view).toMatchObject({ kind: 'toClass', started: false });
    expect(p).toMatchObject({ mode: 'class', bus: { kind: 'toCampus' }, located: true });
  });

  it('on the other campus between classes: the bus between campuses, outside a travel slot', () => {
    const events = [ev(at(8), at(10), 'Droit', ROOM_CENTRE), ev(at(14), at(16), 'Réseaux', ROOM_CERI)];
    const p = plan(at(10, 30), onCampus('centre'), { events });
    expect(p.bus).toMatchObject({ kind: 'travel', to: 'Grand Avignon', context: 'Réseaux', arriveBy: at(14) });
    expect(p.view.kind).toBe('bus');
  });

  it('meal time without a class: both restaurants, wherever you are', () => {
    const both = { view: { kind: 'lunch' }, mode: 'lunch', restoId: null, restoChips: RESTOS.map((r) => r.id), located: true };
    expect(plan(at(12), offCampus(true, { centre: 2000, agroparc: 6000 }))).toMatchObject(both);
    expect(plan(at(12), offCampus(false, { centre: 6000, agroparc: 2000 }))).toMatchObject(both);
    expect(plan(at(12), onCampus('agroparc'))).toMatchObject(both); // no class there: no "right" campus
    // Weekend: closed (the campus library instead).
    expect(plan(at(12, 0, SATURDAY), onCampus('agroparc'))).toMatchObject({ view: { kind: 'free' }, restoId: null });
  });

  it('meal time on the next class’s campus: its restaurant, then the class', () => {
    const p = plan(at(12), onCampus('agroparc'), { events: [ev(at(14), at(16), 'Réseaux', ROOM_CERI)] });
    expect(p).toMatchObject({ view: { kind: 'lunch' }, restoId: RESTO_AGROPARC, bus: null });
    expect(p.compactNext?.subject).toBe('Réseaux');
  });

  it('meal time off campus with a class later: the bus, and both restaurants under it', () => {
    const events = [ev(at(14), at(16), 'Droit', ROOM_CENTRE)];
    const both = { view: { kind: 'bus' }, restoChips: RESTOS.map((r) => r.id) };
    // Near the home stop: what the timetable shows already (so no place tag).
    expect(plan(at(12), offCampus(true, { centre: 6000, agroparc: 2000 }), { events })).toMatchObject({
      ...both,
      located: false,
    });
    const away = plan(at(12), offCampus(false, { centre: 6000, agroparc: 2000 }), { events });
    expect(away).toMatchObject({ ...both, bus: { origin: { kind: 'position' } }, located: true });
  });

  it('meal time on the other campus before a class: the bus and both restaurants (here or there)', () => {
    const p = plan(at(12), onCampus('centre'), {
      events: [ev(at(8), at(10), 'Droit', ROOM_CENTRE), ev(at(14), at(16), 'Réseaux', ROOM_CERI)],
    });
    expect(p).toMatchObject({ view: { kind: 'bus' }, bus: { kind: 'travel' }, restoChips: RESTOS.map((r) => r.id) });
  });

  it('after the last class: off campus, no bus home; on the other campus, the bus home from there', () => {
    const events = [ev(at(16), at(18), 'Réseaux', ROOM_CERI)];
    expect(plan(at(19), offCampus(false), { events })).toMatchObject({ view: { kind: 'night' }, bus: null, located: true });
    expect(plan(at(19), onCampus('agroparc'), { events }).located).toBe(false);
    expect(plan(at(19), onCampus('centre'), { events }).bus).toMatchObject({
      kind: 'home',
      origin: { kind: 'stop', name: 'Université' },
      to: 'Home',
    });
  });

  it('a day off on a campus: its library under the greeting', () => {
    const p = plan(at(10, 0, SATURDAY), onCampus('centre'));
    expect(p).toMatchObject({ view: { kind: 'free', reason: 'weekend' }, libraryId: LIBRARIES[0].id, located: true });
    expect(plan(at(10, 0, SATURDAY), offCampus(true)).located).toBe(false);
  });
});

describe('resolveBus', () => {
  // Gare (near the position) → Université; Far (2 km away) → Université.
  const tt = {
    version: 0,
    fetchedAt: 0,
    lineColors: {},
    stopNames: { g: 'Gare', u: 'Université', f: 'Far' },
    stopCoords: { Gare: [43.9401, 4.8001], Université: [43.9494, 4.8194], Far: [43.958, 4.8] },
    trips: [
      {
        id: 't1',
        line: 'C2',
        service: 's',
        limited: false,
        headsign: '',
        stops: [
          ['g', 0],
          ['u', 600],
        ],
      },
      {
        id: 't2',
        line: '22',
        service: 's',
        limited: false,
        headsign: '',
        stops: [
          ['f', 0],
          ['u', 600],
        ],
      },
    ],
    calendar: {},
    added: {},
    removed: {},
  } as unknown as Timetable;
  const req = (coords: [number, number]) => ({
    kind: 'toCampus' as const,
    origin: { kind: 'position' as const, coords },
    to: 'Université',
    targets: ['Université', 'St Lazare'],
    context: 'Droit',
    arriveBy: 1,
  });

  it('keeps a stop origin as it is', () => {
    const r = { ...req(COORDS), origin: { kind: 'stop' as const, name: 'Home' } };
    expect(resolveBus(r, null, 'Home')).toEqual({
      kind: 'toCampus',
      from: 'Home',
      to: 'Université',
      context: 'Droit',
      arriveBy: 1,
    });
  });

  it('from a position: the nearest stop with a bus there, within walking distance, else the home stop', () => {
    expect(resolveBus(req(COORDS), null, 'Home')).toBeUndefined(); // timetable loading
    const near = resolveBus(req(COORDS), tt, 'Home');
    expect(near).toMatchObject({ from: 'Gare', to: 'Université' });
    expect(near?.walkM).toBeGreaterThan(0); // the walk to it is shown (not for a stop you already know)
    expect(near?.walkM).toBeLessThan(MAX_WALK_M);
    const nowhere: [number, number] = [44.2, 5]; // > MAX_WALK_M from every stop
    expect(MAX_WALK_M).toBeLessThan(20_000);
    expect(resolveBus(req(nowhere), tt, 'Home')).toEqual(expect.objectContaining({ from: 'Home', to: 'Université' }));
    expect(resolveBus(req(nowhere), tt, 'Home')?.walkM).toBeUndefined();
    expect(resolveBus(req(nowhere), tt, null)).toBeNull();
  });
});
