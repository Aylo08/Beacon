// Where the user is, for the now bar's location context (opt-in: pref `now_location`, off by default, turned on
// in the onboarding or Réglages). The position is read on the device when the home screen shows and then every
// minute while it stays shown with the app in the foreground (no background location), reduced to "on which
// campus, or off campus and whether near the home stop", and kept in memory only: never stored or sent
// (onboarding privacy text). Campus zones are circles around the campus buildings, wider to leave than to
// enter, so the now bar doesn't flicker at their edge. Without the permission, a usable fix or the pref, the
// place is null and the now bar follows the timetable alone (see nowPlan.ts).
import { useEffect } from 'react';
import * as Location from 'expo-location';
import { distanceM, loadTimetable } from './bus';
import { approximatePosition, type Fix } from './location';
import { getPref, setPref } from './prefs';
import { createStore } from './store';
import { useNow } from './useLive';

/** The feature's name in the app, as a brand: never translated. */
export const LOCATION_CONTEXT_NAME = 'Dynamic Location Context';

export type Site = 'centre' | 'agroparc';
export const SITES: readonly Site[] = ['centre', 'agroparc'];

/** Campus buildings (OpenStreetMap): Hannah Arendt (Centre-ville); CERI and IUT, then Agrosciences (Agroparc). */
const CAMPUS_POINTS: Record<Site, [number, number][]> = {
  centre: [[43.9492, 4.818]],
  agroparc: [
    [43.91, 4.8888],
    [43.9123, 4.8893],
  ],
};

/** On a campus within this distance of its buildings… */
export const CAMPUS_ENTER_M = 300;
/** …and until this far once there. */
export const CAMPUS_LEAVE_M = 450;
/** Near home: within this distance of the home stop (the bus then leaves from it)… */
export const HOME_ENTER_M = 500;
/** …and until this far once there. */
export const HOME_LEAVE_M = 600;
/** Fixes less precise than this (cell towers only, iOS "approximate location") can't tell. */
export const MAX_ACCURACY_M = 500;
/** How often the position is read while the home screen is shown. */
export const READ_MS = 60_000;
/** A place older than this (failed reads, back from the background) isn't used any more. */
export const PLACE_MAX_AGE_MS = 3 * 60_000;

export type Place = {
  /** When the position was read. */
  at: number;
  coords: [number, number];
  /** Campus the user is on, null off campus. */
  site: Site | null;
  /** Within HOME_ENTER_M of the home stop. */
  nearHome: boolean;
  /** Distance to each campus's nearest building, in metres. */
  distance: Record<Site, number>;
};

const campusDistance = (site: Site, here: [number, number]) => Math.min(...CAMPUS_POINTS[site].map((p) => distanceM(here, p)));

/**
 * The place of `fix`, or null when it is too imprecise. `home`: the home stop's coordinates. `previous`: the
 * last place (recent), for the wider radius when leaving a zone.
 */
export function classify(fix: Fix, home: [number, number] | null, previous: Place | null, at: number): Place | null {
  if (fix.accuracy != null && fix.accuracy > MAX_ACCURACY_M) return null;
  const distance = { centre: campusDistance('centre', fix.coords), agroparc: campusDistance('agroparc', fix.coords) };
  let site: Site | null = null;
  for (const s of SITES) {
    const radius = previous?.site === s ? CAMPUS_LEAVE_M : CAMPUS_ENTER_M;
    if (distance[s] <= radius && (!site || distance[s] < distance[site])) site = s;
  }
  const nearHome = !!home && distanceM(fix.coords, home) <= (previous?.nearHome ? HOME_LEAVE_M : HOME_ENTER_M);
  return { at, coords: fix.coords, site, nearHome, distance };
}

/** The campus nearest to `place` (the one it is on, if any). */
export const nearestSite = (place: Place): Site =>
  place.site ?? (place.distance.centre <= place.distance.agroparc ? 'centre' : 'agroparc');

// ---------- preference + current place ----------

const PREF = 'now_location';

/** `enabled`: undefined until read from the prefs. `place`: the last place read, null when unknown. */
const store = createStore<{ enabled: boolean | undefined; place: Place | null }>({ enabled: undefined, place: null });
let loaded: Promise<void> | null = null;
const load = () =>
  (loaded ??= getPref(PREF)
    .then((v) => store.set({ enabled: v === '1' }))
    .catch(() => store.set({ enabled: false })));

export function useLocationContextEnabled(): boolean | undefined {
  useEffect(() => {
    load();
  }, []);
  return store.use().enabled;
}

/**
 * Turns the location context on, after asking for the location permission (it stays off when refused: returns
 * false), or off (the place is forgotten).
 */
export async function setLocationContext(on: boolean): Promise<boolean> {
  if (on) {
    const permission = await Location.requestForegroundPermissionsAsync().catch(() => null);
    if (!permission?.granted) return false;
  }
  store.set(on ? { enabled: true } : { enabled: false, place: null });
  await setPref(PREF, on ? '1' : '0');
  return true;
}

const homeCoords = async (homeStop: string | null) =>
  homeStop ? ((await loadTimetable().catch(() => null))?.stopCoords[homeStop] ?? null) : null;

const fresh = (place: Place | null, now: number) => (place && now - place.at < PLACE_MAX_AGE_MS ? place : null);

let reading: Promise<void> | null = null;

/** Reads the position once and updates the place (one read at a time). */
export function readPlace(homeStop: string | null): Promise<void> {
  reading ??= (async () => {
    let next: Place | null | 'keep';
    try {
      const [fix, home] = await Promise.all([approximatePosition(), homeCoords(homeStop)]);
      // No permission any more: unknown at once. An imprecise fix: keep the last place while it's recent.
      next = fix ? (classify(fix, home, fresh(store.get().place, Date.now()), Date.now()) ?? 'keep') : null;
    } catch {
      next = 'keep'; // location services off, timeout…
    }
    if (!store.get().enabled) return; // turned off meanwhile
    if (next === 'keep') next = fresh(store.get().place, Date.now());
    store.set({ place: next });
  })().finally(() => {
    reading = null;
  });
  return reading;
}

/**
 * The user's place, read when `active` (home screen focused) turns true and then every READ_MS while it stays
 * so with the app in the foreground. Null when the location context is off, without permission or a recent fix.
 */
export function usePlace(active: boolean, homeStop: string | null): Place | null {
  useEffect(() => {
    load();
  }, []);
  const { enabled, place } = store.use();
  const on = active && enabled === true;
  const tick = useNow(READ_MS, on);
  useEffect(() => {
    if (on) readPlace(homeStop).catch(() => {});
  }, [on, tick, homeStop]);
  return enabled ? fresh(place, tick) : null;
}

/** Debug panel (dev builds): a fake place. `home`: the home stop's coordinates. */
export type FakePlace = 'home' | 'centre' | 'agroparc' | 'away';

/** Avignon train station: off campus, more than a kilometre from both. */
const AWAY: [number, number] = [43.942, 4.805];

export function fakePlace(kind: FakePlace, home: [number, number] | null, at: number): Place | null {
  const coords = kind === 'home' ? (home ?? AWAY) : kind === 'away' ? AWAY : CAMPUS_POINTS[kind][0];
  return classify({ coords, accuracy: 0 }, home, null, at);
}
