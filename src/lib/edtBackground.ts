// Background timetable check: about once an hour (the OS decides: WorkManager on Android,
// BGTaskScheduler on iOS, never after a force-quit), fetch the selected timetable, compare it with the
// "notified" snapshot (edtWatch.ts) and send a local notification describing what changed. Opt-in
// (Réglages → Notifications). Nothing goes to the Beacon server: one request to edt-api per run, plus a
// CAS login when the token has expired.
//
// The task may run on a locked iPhone: the token is readable after the first unlock (session.ts), the
// snapshot files too, but the prefs and CAS credentials aren't. So the favori and the language come
// from the snapshot, and an expired token is only renewed when the credentials can be read.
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
import { edt, UnauthorizedError, type RoomEvent } from './edt';
import { resetTimetableChanges } from './edtChanges';
import { describeChangeWithDay, diffEvents, type TimetableChange } from './edtDiff';
import { deleteSnapshots, NO_FAVORI, readSnapshot, writeSnapshot } from './edtWatch';
import { applySavedLang, t, tn } from './i18n';
import { getPref, removePref, setPref } from './prefs';
import { getToken, setToken } from './session';
import { renewToken } from './sessionRenew';
import { createStore } from './store';

const TASK = 'beacon-edt-check';
/** Minutes; a minimum, the OS often waits longer. */
const INTERVAL = 60;
const CHANNEL = 'timetable';
const PREF_KEY = 'edt_notify';
/** Changes listed in one notification. */
const MAX_LINES = 3;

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

/** One check: fetch, diff with the notified snapshot, save, notify. Also run by the dev tools. */
export async function checkTimetable(): Promise<TimetableChange[]> {
  const before = await readSnapshot('notified');
  // The app never loaded the timetable (or the user signed out): nothing to compare with.
  if (!before) return [];
  applySavedLang(before.lang);
  const token = await getToken();
  if (!token) return [];

  const fetchEvents = (tk: string): Promise<RoomEvent[]> =>
    before.favoriKey === NO_FAVORI ? edt.getPersonalEvents(tk) : edt.getFavoriEvents(tk, before.favoriKey);
  let events: RoomEvent[];
  try {
    events = await fetchEvents(token);
  } catch (e) {
    if (!(e instanceof UnauthorizedError)) throw e;
    // A valid token rejected for this favori: it was deleted, the app will pick another one.
    if (await edt.isTokenValid(token)) return [];
    // Expired. Renew when possible; never sign out from here, the app does it when opened.
    const renewed = await renewToken();
    if (typeof renewed !== 'object') return [];
    await setToken(renewed.token);
    events = await fetchEvents(renewed.token);
  }

  // The app may have saved a newer version meanwhile (foreground fetch, sign-out).
  const latest = await readSnapshot('notified');
  if (!latest || latest.savedAt !== before.savedAt || latest.favoriKey !== before.favoriKey) return [];

  const changes = diffEvents(before.events, before.savedAt, events);
  await writeSnapshot('notified', before.favoriKey, events, before.lang);
  if (changes.length) await notify(changes);
  return changes;
}

async function notify(changes: TimetableChange[]) {
  const lines = changes.slice(0, MAX_LINES).map(describeChangeWithDay);
  if (changes.length > MAX_LINES) lines.push(tn('edtNotif.more', changes.length - MAX_LINES));
  await Notifications.scheduleNotificationAsync({
    content: {
      title: t('edtNotif.title'),
      body: lines.join('\n'),
      data: { url: '/perso' },
    },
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

/** undefined until read from the prefs. Off by default. */
const store = createStore<{ enabled: boolean | undefined; restricted: boolean }>({ enabled: undefined, restricted: false });
let loaded: Promise<void> | null = null;

/** Reads the pref and makes the task registration match it (e.g. after a data wipe or a reinstall). */
const load = () =>
  (loaded ??= (async () => {
    const enabled = (await getPref(PREF_KEY).catch(() => null)) === '1';
    store.set({ enabled });
    try {
      const registered = await TaskManager.isTaskRegisteredAsync(TASK);
      if (enabled && !registered) await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: INTERVAL });
      if (!enabled && registered) await BackgroundTask.unregisterTaskAsync(TASK);
      store.set({ restricted: (await BackgroundTask.getStatusAsync()) === BackgroundTask.BackgroundTaskStatus.Restricted });
    } catch (e) {
      if (__DEV__) console.warn('[edtBackground] could not sync the task:', e);
    }
  })());

/** Root layout: keeps the task registered while the setting is on. */
export function useEdtTaskSync() {
  useEffect(() => {
    load();
  }, []);
}

export function useEdtNotifications() {
  useEffect(() => {
    load();
  }, []);
  return store.use();
}

/**
 * Turns the check on (asks for the notification permission first) or off.
 * Resolves to false when the permission was refused: the switch stays off.
 */
export async function setEdtNotifications(enabled: boolean): Promise<boolean> {
  if (enabled) {
    if (!(await requestPermission())) return false;
    await BackgroundTask.registerTaskAsync(TASK, { minimumInterval: INTERVAL });
  } else if (await TaskManager.isTaskRegisteredAsync(TASK)) {
    await BackgroundTask.unregisterTaskAsync(TASK);
  }
  store.set({ enabled });
  await setPref(PREF_KEY, enabled ? '1' : '0');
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

/** Sign-out: stop the check and forget the saved timetables. */
export async function clearEdtWatch() {
  resetTimetableChanges();
  deleteSnapshots();
  try {
    if (await TaskManager.isTaskRegisteredAsync(TASK)) await BackgroundTask.unregisterTaskAsync(TASK);
  } catch {
    // not registered
  }
  store.set({ enabled: false });
  await removePref(PREF_KEY);
}

// ---- Dev tools ------------------------------------------------------------------------

/**
 * Pretends the next upcoming class used to be in another room, in both snapshots: the next
 * background check notifies about it and the home alert shows it after a pull to refresh.
 */
export async function debugSimulateChange(): Promise<boolean> {
  let done = false;
  for (const kind of ['notified', 'seen'] as const) {
    const s = await readSnapshot(kind);
    const e = s?.events.find((e) => new Date(e.start).getTime() > Date.now());
    if (!s || !e) continue;
    const title = /^Salles? : /m.test(e.title) ? e.title.replace(/^(Salles?) : .*$/m, '$1 : TEST') : `${e.title}\nSalle : TEST`;
    const events = s.events.map((x) => (x === e ? { ...x, title } : x));
    await writeSnapshot(kind, s.favoriKey, events, s.lang);
    done = true;
  }
  return done;
}

/** Runs the registered task now (development builds only). */
export const debugTriggerTask = () => BackgroundTask.triggerTaskWorkerForTestingAsync();
