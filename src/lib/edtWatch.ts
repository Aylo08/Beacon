// Saved copies of the selected timetable, compared with fresh data to find changes (edtDiff.ts).
// Two files in Paths.document (readable after the first unlock, so also by background tasks on a
// locked iPhone, unlike the keychain prefs):
// - "notified" (edt-snapshot.json): the last version the background check knows about. Updated by
//   every fetch, foreground or background, so a notification is never sent twice for one change.
// - "seen" (edt-seen.json): the version the user last saw, baseline of the home "changes since your
//   last visit" alert (edtChanges.ts). Updated when the app goes to the background.
// Only the watched window is kept (watchWindow: the next WATCH_DAYS days).
import { File, Paths } from 'expo-file-system';
import type { RoomEvent } from './edt-core';
import { watchWindow } from './edtDiff';
import { getLang } from './i18n';

/** Bump when the saved shape changes: older files are then ignored. */
const VERSION = 1;

/** Favori key used when the user has no favoris (events_perso). */
export const NO_FAVORI = -1;

export type Snapshot = {
  version: number;
  /** Favori id, or NO_FAVORI. */
  favoriKey: number;
  /** App language when saved, for background notifications (the prefs may be unreadable then). */
  lang: string;
  savedAt: number;
  events: RoomEvent[];
};

export type SnapshotKind = 'notified' | 'seen';
const NAMES: Record<SnapshotKind, string> = { notified: 'edt-snapshot.json', seen: 'edt-seen.json' };
const file = (kind: SnapshotKind) => new File(Paths.document, NAMES[kind]);

export async function readSnapshot(kind: SnapshotKind): Promise<Snapshot | null> {
  try {
    const f = file(kind);
    if (!f.exists) return null;
    const s = JSON.parse(await f.text()) as Snapshot;
    return s?.version === VERSION && Array.isArray(s.events) ? s : null;
  } catch {
    return null;
  }
}

/** Saves `events` (all of them: only the watched window is kept) and returns what was saved. */
export async function writeSnapshot(
  kind: SnapshotKind,
  favoriKey: number,
  events: RoomEvent[],
  lang: string = getLang(),
): Promise<Snapshot> {
  const now = Date.now();
  const s: Snapshot = { version: VERSION, favoriKey, lang, savedAt: now, events: watchWindow(events, now) };
  try {
    await file(kind).write(JSON.stringify(s));
  } catch (e) {
    if (__DEV__) console.warn(`[edtWatch] could not save the ${kind} snapshot:`, e);
  }
  return s;
}

export function deleteSnapshots() {
  for (const kind of Object.keys(NAMES) as SnapshotKind[]) {
    try {
      const f = file(kind);
      if (f.exists) f.delete();
    } catch {
      // already gone
    }
  }
}
