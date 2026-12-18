import { blockLines, hourHeight } from '../AgendaGrid';

describe('hourHeight', () => {
  it('follows the visible height, within bounds', () => {
    expect(hourHeight(600)).toBe(46); // phone in portrait
    expect(hourHeight(360)).toBe(40); // phone in landscape: the minimum
    expect(hourHeight(700)).toBe(54); // unfolded foldable
    expect(hourHeight(1000)).toBe(77); // tablet in portrait
    expect(hourHeight(1400)).toBe(84); // the maximum
  });
});

describe('blockLines', () => {
  it('shows what fits in the block', () => {
    expect(blockLines(20)).toEqual({ title: 1, meta: false, sublabel: false }); // 30 min at the minimum scale
    expect(blockLines(40)).toEqual({ title: 1, meta: true, sublabel: false }); // 1 h
    expect(blockLines(69)).toEqual({ title: 2, meta: true, sublabel: false }); // 1 h 30 on a phone
    expect(blockLines(115)).toEqual({ title: 2, meta: true, sublabel: true }); // 1 h 30 on a tablet
  });
});
