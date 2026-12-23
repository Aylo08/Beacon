import { allowsLandscape, modalOrientations, orientationFor } from '../orientation';

test('only Mon EDT and Salles may turn to landscape', () => {
  expect(allowsLandscape(['(tabs)', 'perso'])).toBe(true);
  expect(allowsLandscape(['(tabs)', 'salles'])).toBe(true);
  expect(orientationFor(['(tabs)', 'perso'])).toBe('default');
});

test('every other screen stays in portrait', () => {
  for (const segments of [[], ['(tabs)'], ['(tabs)', 'pay'], ['settings'], ['card'], ['changes'], ['perso']]) {
    expect(allowsLandscape(segments)).toBe(false);
    expect(orientationFor(segments)).toBe('portrait');
  }
});

test('modals follow the screen below them', () => {
  expect(modalOrientations(true)).toEqual(['portrait', 'landscape']);
  expect(modalOrientations(false)).toEqual(['portrait']);
});
