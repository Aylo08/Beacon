import { getRandomValues } from 'expo-crypto';
import { likeHermes } from '../../../tests/helpers';
import { randomHex } from '../random';

describe('randomHex', () => {
  let restore: () => void;
  beforeEach(() => {
    restore = likeHermes();
  });
  afterEach(() => restore());

  it('reads the OS random source through expo-crypto', () => {
    const hex = randomHex(16);
    expect(hex).toMatch(/^[0-9a-f]{32}$/);
    expect(getRandomValues).toHaveBeenCalledWith(expect.any(Uint8Array));
    expect(randomHex(16)).not.toBe(hex);
  });

  it('has two hex digits per byte, leading zeros included', () => {
    (getRandomValues as jest.Mock).mockImplementationOnce((a: Uint8Array) => a.fill(0x0a));
    expect(randomHex(3)).toBe('0a0a0a');
  });
});
