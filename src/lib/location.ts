// The device's position, for "Locate me" (bus widget) and journeys from "My position" (itinerary). Used only
// on the device, when the user asks: never stored or sent (onboarding privacy text).
import * as Location from 'expo-location';

/** Current position: a recent fix if there is one (fast), else a fresh one. Stops are a few hundred metres apart. */
export async function currentPosition(): Promise<[number, number]> {
  const pos =
    (await Location.getLastKnownPositionAsync({ maxAge: 60_000, requiredAccuracy: 100 })) ??
    (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }));
  return [pos.coords.latitude, pos.coords.longitude];
}

/** Asks for the permission if needed, then the position; null when the user refuses. */
export async function requestPosition(): Promise<[number, number] | null> {
  const permission = await Location.requestForegroundPermissionsAsync();
  return permission.granted ? currentPosition() : null;
}

/** A position and its accuracy radius in metres (null when the OS doesn't say). */
export type Fix = { coords: [number, number]; accuracy: number | null };

/**
 * Position for the now bar's location context (opt-in, read every minute while the home screen is shown, see
 * placeContext.ts): a fix from the last minute if there is one, else a Balanced one (≈ 100 m, Wi-Fi and cell
 * towers rather than GPS, kinder to the battery). Never asks for the permission: null without it.
 */
export async function approximatePosition(): Promise<Fix | null> {
  if (!(await Location.getForegroundPermissionsAsync()).granted) return null;
  const pos =
    (await Location.getLastKnownPositionAsync({ maxAge: 60_000, requiredAccuracy: 200 })) ??
    (await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }));
  return { coords: [pos.coords.latitude, pos.coords.longitude], accuracy: pos.coords.accuracy ?? null };
}
