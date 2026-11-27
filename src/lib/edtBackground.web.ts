// Web: no background tasks or local notifications (see edtBackground.ts). Same API, all inert.
import type { TimetableChange } from './edtDiff';
import { deleteSnapshots } from './edtWatch';
import { resetTimetableChanges } from './edtChanges';

export const checkTimetable = async (): Promise<TimetableChange[]> => [];
export const useNotificationTaps = () => {};
export const useEdtTaskSync = () => {};
export const useEdtNotifications = () => ({ enabled: false as boolean | undefined, restricted: false });
export const setEdtNotifications = async (_enabled: boolean) => false;
export async function clearEdtWatch() {
  resetTimetableChanges();
  deleteSnapshots();
}
export const debugSimulateChange = async () => false;
export const debugTriggerTask = async () => false;
