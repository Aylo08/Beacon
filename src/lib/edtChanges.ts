// "Your timetable changed since your last visit": the home alert (TimetableChangesBanner) lists the
// differences between the timetable the user last saw (the "seen" snapshot, edtWatch.ts) and the one
// just loaded. PersonalDataProvider reports each load of the selected favori (timetableLoaded) and
// marks it seen when the app goes to the background (markTimetableSeen), so each opening shows what
// changed since the previous one. Works without notifications: it only needs the foreground fetch.
import type { RoomEvent } from './edt-core';
import { diffEvents, type TimetableChange } from './edtDiff';
import { readSnapshot, writeSnapshot } from './edtWatch';
import { createStore } from './store';

const store = createStore<{ changes: TimetableChange[] }>({ changes: [] });

/** The timetable currently shown (null until loaded). */
let current: { favoriKey: number; events: RoomEvent[] } | null = null;

/** Called with the selected favori's events every time they are fetched in the foreground. */
export async function timetableLoaded(favoriKey: number, events: RoomEvent[]) {
  const load = (current = { favoriKey, events });
  // The user sees this version now: the background check must not notify about it again.
  await writeSnapshot('notified', favoriKey, events);
  const seen = await readSnapshot('seen');
  if (current !== load) return; // a newer load arrived meanwhile
  if (!seen || seen.favoriKey !== favoriKey) {
    // First launch or another favori: nothing to compare with yet.
    await writeSnapshot('seen', favoriKey, events);
    store.set({ changes: [] });
    return;
  }
  store.set({ changes: diffEvents(seen.events, seen.savedAt, events) });
}

/** The user has seen the current timetable (app sent to the background, alert dismissed). */
export async function markTimetableSeen() {
  if (!current) return;
  if (store.get().changes.length) store.set({ changes: [] });
  await writeSnapshot('seen', current.favoriKey, current.events);
}

/** Forget everything (sign-out). */
export function resetTimetableChanges() {
  current = null;
  store.set({ changes: [] });
}

export const useTimetableChanges = () => store.use().changes;
