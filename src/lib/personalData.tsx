// The user's personal timetables, shared by "Mon EDT" and the home widgets.
// The user picks one of their favoris (saved per device; default = the
// favori marked `defaut`); events are loaded per favori and cached.
// Each load of the selected favori is reported to edtChanges.ts (home "changes since your last visit"
// alert, notification snapshot); it is fetched again when the app comes back after a while.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { edt, UnauthorizedError, type Favori, type RoomEvent } from './edt';
import { markTimetableSeen, timetableLoaded } from './edtChanges';
import { NO_FAVORI } from './edtWatch';
import { isHoliday, isTravelTime } from './events';
import { getPref, setPref } from './prefs';
import { useOnRefresh } from './refresh';
import { useSession } from './sessionContext';
import { t } from './i18n';

type PersonalData = {
  favoris: Favori[] | null;
  /** The favori currently displayed (null until favoris are loaded, or if the user has none). */
  selected: Favori | null;
  selectFavori: (id: number) => void;
  /** Classes of the selected timetable ("Temps de déplacement" slots and "Férié" markers removed). */
  events: RoomEvent[] | null;
  /** The "Temps de déplacement" slots, kept apart for the now bar. */
  travel: RoomEvent[] | null;
  /** The "Férié" (public holiday) markers, kept apart for the now bar. */
  holidays: RoomEvent[] | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
};

const PersonalDataContext = createContext<PersonalData | null>(null);

const PREF_KEY = 'favori_id';
/** Back from the background after this long: fetch the timetable again. */
const RESUME_REFRESH_MS = 5 * 60_000;

/** The default favori (the one marked `defaut`, else the first). */
export const defaultFavori = (favoris: Favori[] | null) => favoris?.find((f) => f.defaut) ?? favoris?.[0];

export function PersonalDataProvider({ children }: { children: ReactNode }) {
  const { token, expire } = useSession();
  const [favoris, setFavoris] = useState<Favori[] | null>(null);
  // undefined = preference not read yet (wait for it, to avoid loading the default first).
  const [storedId, setStoredId] = useState<number | null | undefined>(undefined);
  const [cache, setCache] = useState<Record<number, RoomEvent[]>>({});
  const [error, setError] = useState<string | null>(null);
  const [reloads, setReloads] = useState(0);

  const fail = useCallback(
    async (e: unknown) => {
      if (token && e instanceof UnauthorizedError && !(await edt.isTokenValid(token))) {
        // Renews the token (effects re-run with it) or logs out; false = couldn't reach CAS.
        if (!(await expire())) setError(t('session.renewFailed'));
      } else setError(e instanceof Error ? e.message : String(e));
    },
    [token, expire],
  );

  useEffect(() => {
    getPref(PREF_KEY).then((v) => setStoredId(v && /^\d+$/.test(v) ? Number(v) : null));
  }, []);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    edt
      .getFavoris(token)
      .then((f) => !cancelled && setFavoris(f))
      .catch((e) => {
        if (!cancelled) fail(e);
      });
    return () => {
      cancelled = true;
    };
  }, [token, reloads, fail]);

  const selected = useMemo(
    () => (favoris ? (favoris.find((f) => f.id === storedId) ?? defaultFavori(favoris) ?? null) : null),
    [favoris, storedId],
  );
  const key = favoris === null || storedId === undefined ? null : (selected?.id ?? NO_FAVORI);

  useEffect(() => {
    if (!token || key === null || cache[key]) return;
    let cancelled = false;
    (key === NO_FAVORI ? edt.getPersonalEvents(token) : edt.getFavoriEvents(token, key))
      .then((ev) => {
        if (cancelled) return;
        setCache((c) => ({ ...c, [key]: ev }));
        timetableLoaded(key, ev);
      })
      .catch((e) => {
        if (!cancelled) fail(e);
      });
    return () => {
      cancelled = true;
    };
  }, [token, key, cache, fail]);

  const selectFavori = useCallback((id: number) => {
    setStoredId(id);
    setError(null);
    setPref(PREF_KEY, String(id));
  }, []);

  // Pull to refresh (home): replaces the data once it has arrived; other favoris are fetched again when picked.
  const refresh = async () => {
    if (!token || key === null) return;
    try {
      const [f, ev] = await Promise.all([
        edt.getFavoris(token),
        key === NO_FAVORI ? edt.getPersonalEvents(token) : edt.getFavoriEvents(token, key),
      ]);
      setFavoris(f);
      setCache({ [key]: ev });
      setError(null);
      timetableLoaded(key, ev);
    } catch (e) {
      await fail(e);
    }
  };
  useOnRefresh(refresh);

  // Leaving the app = the user has seen this timetable. Coming back after a while: fetch it again,
  // so the home alert shows what changed meanwhile.
  const latestRefresh = useRef(refresh);
  useEffect(() => {
    latestRefresh.current = refresh;
  });
  useEffect(() => {
    let leftAt: number | null = null;
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') {
        leftAt = Date.now();
        markTimetableSeen();
      } else if (state === 'active' && leftAt !== null) {
        if (Date.now() - leftAt > RESUME_REFRESH_MS) latestRefresh.current();
        leftAt = null;
      }
    });
    return () => sub.remove();
  }, []);

  const reload = useCallback(() => {
    setFavoris(null);
    setCache({});
    setError(null);
    setReloads((n) => n + 1);
  }, []);

  const raw = key === null ? null : (cache[key] ?? null);
  const { events, travel, holidays } = useMemo(
    () =>
      raw
        ? {
            events: raw.filter((e) => !isTravelTime(e) && !isHoliday(e)),
            travel: raw.filter(isTravelTime),
            holidays: raw.filter(isHoliday),
          }
        : { events: null, travel: null, holidays: null },
    [raw],
  );
  const value = useMemo(
    () => ({ favoris, selected, selectFavori, events, travel, holidays, error, loading: !events && !error, reload }),
    [favoris, selected, selectFavori, events, travel, holidays, error, reload],
  );
  return <PersonalDataContext.Provider value={value}>{children}</PersonalDataContext.Provider>;
}

export function usePersonalData(): PersonalData {
  const v = useContext(PersonalDataContext);
  if (!v) throw new Error('usePersonalData must be used inside <PersonalDataProvider>');
  return v;
}
