// What the home "now bar" shows (rendered by src/components/NowBar.tsx), from the timetable and, when the
// location context is on (placeContext.ts), from where the user is. Pure functions, so every rule is tested.
//
// Timetable alone (`place` null):
//  - class in progress → its subject, room · hours, ring of the time left;
//  - no class today / weekend / public holiday → "Bonne journée";
//  - no class left today → "Bonne nuit", bus back to the home stop;
//  - next class starts within 15 min (first class, after lunch; 10 min when waiting between classes) → that
//    class (no bus: you're already on campus or on your way);
//  - between classes while the restaurants are open → Crous attendance;
//  - otherwise (travel slot, before the first class, waiting) → bus between campuses / from the home stop,
//    else countdown to the next class.
// A bus shown while the restaurants are open gets both restaurants' attendance as chips.
//
// Location wins over the timetable when it tells more (`locatedPlan`):
//  - class in progress, or starting soon, but you're not on its campus → that class and the bus to it;
//  - on (or within a short walk of) the next class's campus → no bus, that class and its room in big, even
//    hours ahead (and the campus library when the gap is long), or the campus restaurant at meal time;
//  - on the other campus → the bus between campuses, even outside a travel slot (both restaurants under it at
//    meal time: eat here before leaving or there after arriving);
//  - off campus with a class later today → the bus to its campus, from the home stop within 500 m of it, else
//    from the nearest stop with a line to that campus (resolved with the timetable: `resolveBus`);
//  - meal time with no class left today → the restaurant nearest to you, wherever you are;
//  - after the last class: off campus → no bus home; on a campus → the bus home from that campus;
//  - a day off on a campus → its library under the greeting.
import {
  CAMPUS_STOPS,
  CENTRE_STOPS,
  campusChangeStop,
  nearestStopServing,
  samePlace,
  type CampusStop,
  type CentreStop,
  type Timetable,
} from './bus';
import { isRestoOpen, RESTO_AGROPARC, RESTO_CENTRE_VILLE, RESTOS, restoForCampus, spansLunch } from './crous';
import type { RoomEvent } from './edt';
import { normalizeSearch, titleField } from './events';
import { LIBRARIES } from './libraries';
import { nearestSite, type Place, type Site } from './placeContext';
import { parisParts, weekday } from './time';

/** How long before a class the bar switches to announcing it: first class / end of lunch… */
export const SOON_MS = 15 * 60_000;
/** …and when simply waiting between classes. */
export const SOON_WAITING_MS = 10 * 60_000;
/** Off campus but this close to a campus: walking, no bus. */
export const NEAR_CAMPUS_M = 1000;
/** Furthest walk to the nearest stop with a line to the campus (beyond it, the home stop). */
export const MAX_WALK_M = 1200;
/** A gap on campus at least this long shows the campus library. */
export const LIBRARY_GAP_MS = 60 * 60_000;

export type Item = {
  start: number;
  end: number;
  day: string;
  startMin: number;
  endMin: number;
  subject: string;
  room?: string;
  type: string;
};

const toItem = (e: RoomEvent): Item => {
  const s = new Date(e.start);
  const end = new Date(e.end);
  const sp = parisParts(s);
  return {
    start: s.getTime(),
    end: end.getTime(),
    day: sp.day,
    startMin: sp.minutes,
    endMin: parisParts(end).minutes,
    subject: titleField(e.title, 'Matière') ?? e.title.split('\n')[0] ?? e.type,
    room: titleField(e.title, 'Salle', 'Salles'),
    type: e.type,
  };
};

export const toItems = (events: RoomEvent[] | null) =>
  (events ?? [])
    .filter((e) => e.type !== 'Annulation')
    .map(toItem)
    .filter((i) => i.end - i.start < 12 * 3600_000) // skip all-day markers (holidays)
    .sort((a, b) => a.start - b.start);

export type BusPrefs = { homeStop: string | null; centreStop: CentreStop; campusStop: CampusStop };

/** Where the bus leaves from: a stop, or the user's position (the nearest stop with a line there, see resolveBus). */
export type BusOrigin = { kind: 'stop'; name: string } | { kind: 'position'; coords: [number, number] };

export type BusRequest = {
  kind: 'travel' | 'toCampus' | 'home';
  origin: BusOrigin;
  /** Destination stop… */
  to: string;
  /** …and the other stops of the same place, for a bus from the user's position (`to` first). */
  targets: string[];
  /** Class the bus is for, and its start. */
  context?: string;
  arriveBy?: number;
};

/** A bus between two stops, as the bus card shows it. `walkM`: from your position to `from` (the nearest stop). */
export type BusPlan = {
  kind: BusRequest['kind'];
  from: string;
  to: string;
  context?: string;
  arriveBy?: number;
  walkM?: number;
};

export type NowView =
  /** Class in progress. */
  | { kind: 'class'; item: Item }
  /** Next class, its ring filling over `window` ms until it starts. */
  | { kind: 'soon'; item: Item; window: number }
  /** A class (in progress or starting soon) on a campus you aren't on: the class, then the bus to it. */
  | { kind: 'toClass'; item: Item; started: boolean }
  | { kind: 'free'; reason: 'holiday' | 'weekend' | 'noClass' }
  | { kind: 'night' }
  | { kind: 'bus' }
  | { kind: 'lunch' }
  | { kind: 'next'; item: Item }
  | { kind: 'none' };

export type NowMode = 'class' | 'lunch' | 'waiting' | 'night' | 'free';

export type NowPlan = {
  view: NowView;
  /** Background (see HeroBackground). */
  mode: NowMode;
  classType?: string;
  /** Bus shown by the view (bus, night, toClass), else null. */
  bus: BusRequest | null;
  /** Restaurant of the lunch view (null while its campus is unknown). */
  restoId: string | null;
  /** Restaurants shown as chips under the bus. */
  restoChips: string[];
  /** Library shown as one line under the view. */
  libraryId: string | null;
  needsHomeStop: boolean;
  /** Next class line under the lunch / night views. */
  compactNext: Item | null;
  todays: Item[];
  showStrip: boolean;
  /** The place changed what is shown (the bar then says where you are). */
  located: boolean;
};

export type Day = ReturnType<typeof dayContext>;

/** Today's classes around `now`: the facts every rule reads. */
export function dayContext(now: number, items: Item[], travelItems: Item[], holidays: RoomEvent[] | null) {
  const today = parisParts(new Date(now)).day;
  const current = items.find((i) => i.start <= now && now < i.end);
  const next = items.find((i) => i.start > now);
  const todays = items.filter((i) => i.day === today);
  const first = todays[0];
  const last = todays.at(-1);
  const beforeFirst = !!first && now < first.start;
  const afterLast = !!last && now >= last.end;
  // Lunch break: the gap since the previous class overlaps the restaurants' hours.
  const prevToday = [...todays].reverse().find((i) => i.end <= now);
  const afterLunch = !!next && !!prevToday && spansLunch(prevToday.endMin, next.startMin);
  const soonMs = beforeFirst || afterLunch || isRestoOpen(now) ? SOON_MS : SOON_WAITING_MS;
  const soon = !current && next && next.day === today && next.start - now <= soonMs ? next : null;
  const holidayToday = (holidays ?? []).some((h) => Date.parse(h.start) <= now && now < Date.parse(h.end));
  // Travel slot: previous class (ended around its start) → next class (starts around its end).
  const slot = travelItems.find((i) => i.start <= now && now < i.end);
  const slotPrev = slot && [...todays].reverse().find((i) => i.end <= slot.start + 5 * 60_000);
  const slotNext = slot && todays.find((i) => i.start >= slot.end - 5 * 60_000);
  // Last class today (else today's next one) → which restaurant to show.
  const lunchRef = prevToday ?? todays.find((i) => i.start > now);
  return {
    now,
    today,
    current,
    next,
    todays,
    first,
    last,
    beforeFirst,
    afterLast,
    prevToday,
    soonMs,
    soon,
    holidayToday,
    slot,
    slotPrev,
    slotNext,
    lunchRef,
    /** Rooms whose campus the plan needs. */
    rooms: [slotPrev?.room, slotNext?.room, first?.room, last?.room, lunchRef?.room, current?.room, next?.room],
  };
}

/** Campus name of a room (undefined: still loading, null: unknown). */
export type CampusOf = (room: string | undefined) => string | null | undefined;

/** Campus of a campus name (Agroparc: CERI, IUT, Agrosciences…), null when unknown. */
export function siteOf(campus: string | null | undefined): Site | null | undefined {
  if (campus === undefined) return undefined;
  if (!campus) return null;
  const c = normalizeSearch(campus);
  if (c.includes('nondefini')) return null;
  return c.includes('centre') ? 'centre' : 'agroparc';
}

/**
 * Bus stop serving a campus: the chosen Centre-ville stop, or the chosen Agroparc stop (`campusChange`: the
 * Agroparc stop with a bus to Centre-ville, see campusChangeStop).
 */
function stopForSite(site: Site, prefs: BusPrefs, campusChange = false): string {
  if (site === 'centre') return prefs.centreStop;
  return campusChange ? campusChangeStop(prefs.campusStop) : prefs.campusStop;
}

/** The stop of a campus name (see stopForSite), null when the campus is unknown. */
const stopForCampus = (campus: string | null | undefined, prefs: BusPrefs, campusChange = false) => {
  const site = siteOf(campus);
  return site ? stopForSite(site, prefs, campusChange) : null;
};

/** A campus's stops, `first` first. */
const siteStops = (site: Site, first: string) => [
  first,
  ...(site === 'centre' ? CENTRE_STOPS : CAMPUS_STOPS).filter((s) => s !== first),
];

const stopBus = (kind: BusRequest['kind'], from: string, to: string, extra: Partial<BusRequest> = {}): BusRequest => ({
  kind,
  origin: { kind: 'stop', name: from },
  to,
  targets: [to],
  ...extra,
});

const SITE_RESTO: Record<Site, string> = { centre: RESTO_CENTRE_VILLE, agroparc: RESTO_AGROPARC };
const SITE_LIBRARY: Record<Site, string> = { centre: LIBRARIES[0].id, agroparc: LIBRARIES[1].id };

/** What the bar shows: the timetable's plan, then the location's when it tells more. */
export function planNow(day: Day, campusOf: CampusOf, prefs: BusPrefs, place: Place | null): NowPlan {
  const base = basePlan(day, campusOf, prefs);
  const located = place && locatedPlan(day, campusOf, prefs, place, base);
  return located && !samePlan(located, base) ? { ...located, located: true } : base;
}

/** The timetable alone. */
function basePlan(day: Day, campusOf: CampusOf, prefs: BusPrefs): NowPlan {
  const { now, current, soon, todays, first, last, beforeFirst, afterLast, holidayToday, slot, slotPrev, slotNext } = day;
  const { homeStop } = prefs;

  // Which bus (if any) to show.
  let bus: BusRequest | null = null;
  let needsHomeStop = false;
  if (!current) {
    const travelFrom = slot && stopForCampus(campusOf(slotPrev?.room), prefs, true);
    const travelTo = slot && stopForCampus(campusOf(slotNext?.room), prefs, true);
    if (slot && travelFrom && travelTo && !samePlace(travelFrom, travelTo)) {
      bus = stopBus('travel', travelFrom, travelTo, { context: slotNext?.subject, arriveBy: slotNext?.start });
    } else if (beforeFirst || afterLast) {
      const campus = stopForCampus(campusOf((beforeFirst ? first : last)?.room), prefs);
      if (!homeStop) needsHomeStop = true;
      else if (campus && !samePlace(campus, homeStop)) {
        bus = beforeFirst
          ? stopBus('toCampus', homeStop, campus, { context: first!.subject, arriveBy: first!.start })
          : stopBus('home', campus, homeStop);
      }
    }
  }
  // A class about to start is announced instead of the bus (you're already on campus or on your way).
  if (soon) bus = null;
  // Lunch only between classes (on campus): before the first / after the last class, the bus wins.
  // Not either once the next class is about to start.
  const lunch = !current && !soon && !bus && !beforeFirst && !afterLast && isRestoOpen(now);
  const mode: NowMode =
    current || soon ? 'class' : holidayToday || todays.length === 0 ? 'free' : afterLast ? 'night' : lunch ? 'lunch' : 'waiting';

  const lunchCampus = campusOf(day.lunchRef?.room);
  // Bus + restaurants open at the same time: both restaurants under the bus.
  // Not at the end of the day: you're heading home, the restaurants don't matter.
  const busAndLunch = !!bus && bus.kind !== 'home' && isRestoOpen(now);

  return {
    view: baseView(day, mode, bus, lunch),
    mode,
    classType: (current ?? soon)?.type,
    bus: mode === 'free' ? null : bus,
    restoId: lunch && lunchCampus !== undefined ? restoForCampus(lunchCampus) : null,
    restoChips: busAndLunch ? RESTOS.map((r) => r.id) : [],
    libraryId: null,
    needsHomeStop,
    compactNext: day.next ?? null,
    todays,
    showStrip: mode !== 'free' && todays.length > 0 && (!!current || !!soon || (!bus && !lunch)),
    located: false,
  };
}

function baseView(day: Day, mode: NowMode, bus: BusRequest | null, lunch: boolean): NowView {
  const { current, soon, next, today, holidayToday, soonMs } = day;
  if (current) return { kind: 'class', item: current };
  if (soon) return { kind: 'soon', item: soon, window: soonMs };
  if (mode === 'free') {
    const wd = weekday(today);
    return { kind: 'free', reason: holidayToday ? 'holiday' : wd === 0 || wd === 6 ? 'weekend' : 'noClass' };
  }
  if (mode === 'night') return { kind: 'night' };
  if (bus) return { kind: 'bus' };
  if (lunch) return { kind: 'lunch' };
  if (next) return { kind: 'next', item: next };
  return { kind: 'none' };
}

/** On a campus, or off campus within a short walk of it. */
const isAt = (place: Place, site: Site) => place.site === site || (place.site === null && place.distance[site] <= NEAR_CAMPUS_M);

/** The plan once the place is known, null when the timetable's plan already fits. */
function locatedPlan(day: Day, campusOf: CampusOf, prefs: BusPrefs, place: Place, base: NowPlan): NowPlan | null {
  const { now, current, soon, todays, next, today, prevToday, soonMs } = day;
  const meal = isRestoOpen(now);
  const plan = (p: Partial<NowPlan> & Pick<NowPlan, 'view' | 'mode'>): NowPlan => ({
    bus: null,
    restoId: null,
    restoChips: [],
    libraryId: null,
    needsHomeStop: false,
    compactNext: null,
    todays,
    showStrip: false,
    located: false,
    ...p,
  });
  /** The bus to `site`: between campuses from the other one, else from home / the nearest stop. */
  const busTo = (site: Site, item: Item): BusRequest | null => {
    const extra = { context: item.subject, arriveBy: item.start };
    if (place.site) {
      return stopBus('travel', stopForSite(place.site, prefs, true), stopForSite(site, prefs, true), extra);
    }
    const to = stopForSite(site, prefs);
    if (place.nearHome && prefs.homeStop) {
      return samePlace(prefs.homeStop, to) ? null : stopBus('toCampus', prefs.homeStop, to, extra);
    }
    return { kind: 'toCampus', origin: { kind: 'position', coords: place.coords }, to, targets: siteStops(site, to), ...extra };
  };

  // 1. Class in progress, but you're not there: the way to it.
  if (current) {
    const site = siteOf(campusOf(current.room));
    if (!site || isAt(place, site)) return null;
    const bus = busTo(site, current);
    if (!bus) return null;
    return plan({ view: { kind: 'toClass', item: current, started: true }, mode: 'class', classType: current.type, bus });
  }

  // 2. A class later today.
  const nextToday = next && next.day === today ? next : null;
  if (nextToday) {
    const site = siteOf(campusOf(nextToday.room));
    if (!site) return null;
    if (isAt(place, site)) {
      if (soon) return null; // the timetable already shows it, without a bus
      if (meal) {
        return plan({ view: { kind: 'lunch' }, mode: 'lunch', restoId: SITE_RESTO[site], compactNext: nextToday });
      }
      // Waiting on campus: the class and its room, the ring filling over the gap.
      const gap = nextToday.start - (prevToday?.end ?? now - 60 * 60_000);
      return plan({
        view: { kind: 'soon', item: nextToday, window: Math.max(soonMs, gap) },
        mode: 'waiting',
        libraryId: place.site && nextToday.start - now >= LIBRARY_GAP_MS ? SITE_LIBRARY[place.site] : null,
        showStrip: true,
      });
    }
    const bus = busTo(site, nextToday);
    if (!bus) return null;
    if (soon) {
      return plan({ view: { kind: 'toClass', item: soon, started: false }, mode: 'class', classType: soon.type, bus });
    }
    return plan({
      view: { kind: 'bus' },
      mode: 'waiting',
      bus,
      // On the other campus: eat here before leaving or there after arriving. Elsewhere: the nearest one.
      restoChips: !meal ? [] : place.site ? RESTOS.map((r) => r.id) : [SITE_RESTO[nearestSite(place)]],
    });
  }

  // 3. No class left today.
  if (meal) {
    return plan({ view: { kind: 'lunch' }, mode: 'lunch', restoId: SITE_RESTO[nearestSite(place)], compactNext: next ?? null });
  }
  if (base.view.kind === 'night') {
    if (!place.site) return { ...base, bus: null, needsHomeStop: false }; // already gone
    const from = stopForSite(place.site, prefs);
    const home = prefs.homeStop;
    return { ...base, bus: home && !samePlace(from, home) ? stopBus('home', from, home) : null, needsHomeStop: !home };
  }
  if (base.view.kind === 'free' && place.site) return { ...base, libraryId: SITE_LIBRARY[place.site] };
  return null;
}

/** Same thing shown (to tell whether the place changed anything). */
function samePlan(a: NowPlan, b: NowPlan) {
  // Only what the view draws (the bus view has no next-class line, the class colour only shows in class mode…).
  const key = (p: NowPlan) => {
    const k = p.view.kind;
    return JSON.stringify([
      p.view,
      p.mode,
      p.mode === 'class' ? p.classType : null,
      p.bus,
      k === 'lunch' ? p.restoId : null,
      p.bus ? p.restoChips : [],
      p.libraryId,
      k === 'night' || k === 'next' ? p.needsHomeStop : false,
      k === 'lunch' || (k === 'night' && !p.bus) ? p.compactNext : null,
    ]);
  };
  return key(a) === key(b);
}

/**
 * The bus between two stops for `req`: from the stop it names, else from the nearest stop within MAX_WALK_M
 * with a line to the destination, else from the home stop. undefined while the timetable loads, null when
 * there's no stop to leave from.
 */
export function resolveBus(req: BusRequest, tt: Timetable | null, homeStop: string | null): BusPlan | null | undefined {
  const { kind, context, arriveBy } = req;
  if (req.origin.kind === 'stop') return { kind, from: req.origin.name, to: req.to, context, arriveBy };
  if (!tt) return undefined;
  const near = nearestStopServing(tt, req.origin.coords, req.targets, MAX_WALK_M);
  if (near) return { kind, from: near.from, to: near.to, context, arriveBy, walkM: Math.round(near.distance) };
  return homeStop && !samePlace(homeStop, req.to) ? { kind, from: homeStop, to: req.to, context, arriveBy } : null;
}
