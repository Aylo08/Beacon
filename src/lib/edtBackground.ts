// Timetable change notifications, "periodic" mode: about every two hours (the OS decides: WorkManager on
// Android, BGTaskScheduler on iOS, never after a force-quit), download the watched timetable's ICS export,
// compare it with the "notified" snapshot (edtWatch.ts), record the changes in the history (edtHistory.ts)
// and show a generic notification ("Your timetable has changed") that opens the history. Opt-in (Réglages →
// Notifications). Nothing goes to the Beacon server: one request to edt-api per run.
//
// The export needs no token or credentials (its key is the `hashUrl` saved by the foreground loads), so the
// check works on a locked iPhone and never logs in. The favori and the language come from the snapshot (the
// prefs are unreadable while locked). A refused or outdated link is left for the next foreground load to
// replace.
//
// Must be imported from the root layout: TaskManager.defineTask runs at module level, because no
// component mounts when the OS starts the app in the background.
import { useEffect } from 'react';
import { Platform } from 'react-native';
import * as BackgroundTask from 'expo-background-task';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { router, type Href } from 'expo-router';
import { edt, IcsUnavailableError } from './edt';
import { resetTimetableChanges } from './edtChanges';
import { diffEvents, type TimetableChange } from './edtDiff';
import { addChanges, deleteChangeHistory } from './edtHistory';
import {
  clearWatchLink,
  deleteSnapshot,
  getWatchLink,
  readSnapshot,
  resetWatch,
  updateWatchLink,
  writeSnapshot,
} from './edtWatch';
import { parseIcs } from './ics';
import { applySavedLang, t } from './i18n';
import { getPref, removePref, setPref } from './prefs';
import { createStore } from './store';

const TASK = 'beacon-edt-check';
/** Minutes; a minimum, the OS often waits longer. */
const INTERVAL = 120;
const CHANNEL = 'timetable';
const MODE_PREF = 'edt_notify_mode';
/** Screen a change notification opens. */
export const CHANGES_ROUTE = '/changes';

/** "instant" (push from the Beacon server) will be added here. */
export type NotifyMode = 'off' | 'periodic';
const MODES: readonly NotifyMode[] = ['off', 'periodic'];

// ---- Task ---------------------------------------------------------------------------

TaskManager.defineTask(TASK, async () => {
  try {
    await checkTimetable();
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch (e) {
    if (__DEV__) console.warn('[edtBackground] check failed:', e);
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

/** One check: fetch the export, diff with the notified snapshot, save, record, notify. Also run by the dev tools. */
export async function checkTimetable(now = Date.now()): Promise<TimetableChange[]> {
  const before = await readSnapshot();
  // The app never loaded the timetable (or the user signed out): nothing to compare with.
  if (!before) return [];
  const link = await getWatchLink();
  // No link for this timetable yet, or one the next foreground load must replace.
  if (!link || link.favoriKey !== before.favoriKey || link.broken) return [];
  if (link.validUntil !== null && now >= link.validUntil) return [];
  applySavedLang(before.lang);

  let text: string;
  try {
    text = await edt.getIcs(link.hashUrl);
  } catch (e) {
    if (e instanceof IcsUnavailableError) await updateWatchLink({ hashUrl: link.hashUrl, broken: true });
    throw e;
  }
  const cal = parseIcs(text);
  if (cal.validUntil !== link.validUntil) await updateWatchLink({ hashUrl: link.hashUrl, validUntil: cal.validUntil });
  // Outside its period, every class would look removed: wait for a fresh link.
  if (cal.validUntil !== null && now >= cal.validUntil) return [];

  // The app may have saved a newer version meanwhile (foreground fetch, sign-out).
  const latest = await readSnapshot();
  if (!latest || latest.savedAt !== before.savedAt || latest.favoriKey !== before.favoriKey) return [];

  const changes = diffEvents(before.events, before.savedAt, cal.events, now);
  await writeSnapshot(before.favoriKey, cal.events, before.lang);
  if (changes.length) {
    await addChanges(changes, now);
    await notify();
  }
  return changes;
}

async function notify() {
  await Notifications.scheduleNotificationAsync({
    content: { title: t('edtNotif.title'), body: t('edtNotif.body'), data: { url: CHANGES_ROUTE } },
    trigger: Platform.OS === 'android' ? { channelId: CHANNEL } : null,
  });
}

// ---- Notification display and taps ----------------------------------------------------

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  }),
});

/** Root layout: opens the screen a tapped notification points to (also when it launched the app). */
export function useNotificationTaps() {
  useEffect(() => {
    const open = (response: Notifications.NotificationResponse | null) => {
      const url = response?.notification.request.content.data?.url;
      if (typeof url === 'string' && url.startsWith('/')) router.push(url as Href);
    };
    Notifications.getLastNotificationResponseAsync()
      .then((r) => {
        open(r);
        if (r) Notifications.clearLastNotificationResponseAsync().catch(() => {});
      })
      .catch(() => {});
    const sub = Notifications.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, []);
}

// ---- Setting (Réglages → Notifications) -------------------------------------------------

/** `mode`: undefined until read from the prefs. Off by default. */
const store = createStore<{ mode: NotifyMode | undefined; restricted: boolean }>({ mode: undefined, restricted: false });
let loaded: Promise<void> | null = null;

const parseMode = (v: string | null): NotifyMode => ((MODES as readonly string[]).includes(v ?? '') ? (v as NotifyMode) : 'off');

/** Reads the pref and makes the task registration match it (e.g. after a data wipe or a reinstall). */
const load = () =>
  (loaded ??= (async () => {
    const mode = parseMode(await getPref(MODE_PREF).catch(() => null));
    store.set({ mode });
    try {
      const registered = await TaskManager.isTaskRegisteredAsync(TASK);
      if (mode === 'periodic' && !registered) await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: INTERVAL });
      if (mode !== 'periodic' && registered) await BackgroundTask.unregisterTaskAsync(TASK);
      store.set({ restricted: (await BackgroundTask.getStatusAsync()) === BackgroundTask.BackgroundTaskStatus.Restricted });
    } catch (e) {
      if (__DEV__) console.warn('[edtBackground] could not sync the task:', e);
    }
  })());

/** Root layout: keeps the task registered while periodic mode is on. */
export function useEdtTaskSync() {
  useEffect(() => {
    load();
  }, []);
}

export function useEdtNotifyMode() {
  useEffect(() => {
    load();
  }, []);
  return store.use();
}

/**
 * Switches mode (asks for the notification permission first when one is needed). Resolves to false when
 * the permission was refused: the mode stays as it was.
 */
export async function setEdtNotifyMode(mode: NotifyMode): Promise<boolean> {
  if (mode === 'periodic') {
    if (!(await requestPermission())) return false;
    await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: INTERVAL });
  } else if (await TaskManager.isTaskRegisteredAsync(TASK)) {
    await BackgroundTask.unregisterTaskAsync(TASK);
  }
  store.set({ mode });
  if (mode === 'off') await removePref(MODE_PREF);
  else await setPref(MODE_PREF, mode);
  return true;
}

async function requestPermission(): Promise<boolean> {
  // Android 13+ only shows the permission prompt once a channel exists.
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: t('edtNotif.channel'),
      importance: AndroidImportance.DEFAULT,
    });
  }
  const current = await Notifications.getPermissionsAsync();
  if (current.granted) return true;
  if (!current.canAskAgain) return false;
  return (await Notifications.requestPermissionsAsync()).granted;
}

/** Sign-out: stop the check and forget the watched timetable, its link, its snapshot and the history. */
export async function clearEdtWatch() {
  resetTimetableChanges();
  deleteSnapshot();
  deleteChangeHistory();
  try {
    if (await TaskManager.isTaskRegisteredAsync(TASK)) await BackgroundTask.unregisterTaskAsync(TASK);
  } catch {
    // not registered
  }
  store.set({ mode: 'off' });
  await Promise.all([removePref(MODE_PREF), clearWatchLink(), resetWatch()]);
}

// ---- Dev tools ------------------------------------------------------------------------

/**
 * Pretends the next upcoming class used to be in another room in the snapshot: the next check (or pull
 * to refresh) reports it.
 */
export async function debugSimulateChange(): Promise<boolean> {
  const s = await readSnapshot();
  const e = s?.events.find((e) => new Date(e.start).getTime() > Date.now());
  if (!s || !e) return false;
  const title = /^Salles? : /m.test(e.title) ? e.title.replace(/^(Salles?) : .*$/m, '$1 : TEST') : `${e.title}\nSalle : TEST`;
  const events = s.events.map((x) => (x === e ? { ...x, title } : x));
  // writeSnapshot keeps only the window from now: the event is in it.
  await writeSnapshot(s.favoriKey, events, s.lang);
  return true;
}

/** Runs the registered task now (development builds only). */
export const debugTriggerTask = () => BackgroundTask.triggerTaskWorkerForTestingAsync();
