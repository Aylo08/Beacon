// Which screens may turn to landscape. Only the two grids gain from a wide window (Mon EDT shows the week, Salles
// more hours): every other screen stays in portrait. The root stack sets its `orientation` option from the current
// route (`orientationFor`), and modals (sheets) read `useLandscapeAllowed()` so they never turn a portrait screen.
import { createContext, useContext } from 'react';

/** Tabs (route names under `(tabs)`) that follow the device's rotation. */
export const LANDSCAPE_TABS: readonly string[] = ['perso', 'salles'];

/** True when the route (Expo Router segments, e.g. `['(tabs)', 'perso']`) may be shown in landscape. */
export function allowsLandscape(segments: readonly string[]): boolean {
  return segments[0] === '(tabs)' && segments.length === 2 && LANDSCAPE_TABS.includes(segments[1]);
}

/**
 * Native stack `orientation` for a route: `default` follows the device (Android: the system auto-rotate setting,
 * iOS: the Control Center lock), `portrait` locks it.
 */
export function orientationFor(segments: readonly string[]): 'default' | 'portrait' {
  return allowsLandscape(segments) ? 'default' : 'portrait';
}

const LandscapeContext = createContext(false);

/** Provided by the root layout: true while the current screen may be shown in landscape. */
export const LandscapeProvider = LandscapeContext.Provider;

/** Whether the current screen may be shown in landscape (modals declare their `supportedOrientations` from it). */
export function useLandscapeAllowed(): boolean {
  return useContext(LandscapeContext);
}

/** `supportedOrientations` of a `Modal` shown over the current screen. iOS modals are portrait-only by default. */
export function modalOrientations(landscape: boolean): ('portrait' | 'landscape')[] {
  return landscape ? ['portrait', 'landscape'] : ['portrait'];
}
