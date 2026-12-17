import { generateSlug, isReservedSlug, isValidSlug } from './slug.util';

describe('slug utility', () => {
  describe('generateSlug', () => {
    it.each([
      ['Thiệp Cưới', 'thiep-cuoi'],
      ['  Đám cưới  ', 'dam-cuoi'],
      ['Sinh   Nhật', 'sinh-nhat'],
      ['Thôi nôi 2026', 'thoi-noi-2026'],
    ])('normalizes %s to %s', (input, expected) => {
      expect(generateSlug(input)).toBe(expected);
    });
  });

  describe('isValidSlug', () => {
    it.each(['thiep-cuoi', 'sinh-nhat-2026', 'ab', 'a'.repeat(150)])('accepts %s', (slug) => {
      expect(isValidSlug(slug)).toBe(true);
    });
    it.each(['', 'a', 'a'.repeat(151), 'Thiệp cưới', 'admin', 'api', 'foo/bar', '-abc', 'abc-'])('rejects %s', (slug) => {
      expect(isValidSlug(slug)).toBe(false);
    });
  });

  describe('isReservedSlug', () => {
    it.each(['admin', 'api', 'auth', 'login', 'dashboard'])('reserves %s', (slug) => {
      expect(isReservedSlug(slug)).toBe(true);
    });
    it('does not reserve a valid theme-specific slug', () => {
      expect(isReservedSlug('thiep-cuoi')).toBe(false);
    });
  });
});
