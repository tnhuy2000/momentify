import {
  BadRequestException,
  InternalServerErrorException,
} from '@nestjs/common';
import {
  buildProjectPublicUrl,
  isStoredProjectSlug,
  normalizeProjectSlug,
} from './project-slug.util';

describe('Project slug normalization', () => {
  it.each([
    [' Đám cưới Minh & Linh ', 'dam-cuoi-minh-linh'],
    ['MINH---VÀ---LINH', 'minh-va-linh'],
    ['   Sinh nhật Bé Bông 2027   ', 'sinh-nhat-be-bong-2027'],
    ['  minh_va_linh  ', 'minh-va-linh'],
  ])('normalizes %s to %s', (input, expected) => {
    expect(normalizeProjectSlug(input)).toBe(expected);
  });

  it.each([
    '',
    '  ',
    'a',
    '12',
    '🎉',
    'admin',
    'ADMIN',
    'api',
    'preview',
    'inv',
    'inv-custom',
    '/i/example',
    'hello/world',
    'hello\\world',
    'hello?x=1',
    'hello#fragment',
    'hello%20world',
    'https://other.test',
    'abc\u0000def',
    'abc\ndef',
    'a'.repeat(81),
    'a'.repeat(151),
    null,
    undefined,
    123,
  ])('rejects invalid/reserved input %#', (input) => {
    expect(() => normalizeProjectSlug(input)).toThrow(BadRequestException);
  });

  it('accepts exact boundary lengths', () => {
    expect(normalizeProjectSlug('abc')).toBe('abc');
    expect(normalizeProjectSlug('a'.repeat(80))).toBe('a'.repeat(80));
  });

  it('recognizes legacy and auto-generated slugs without allowing them as custom input', () => {
    const auto = 'inv-' + 'a'.repeat(32);
    expect(isStoredProjectSlug(auto)).toBe(true);
    expect(isStoredProjectSlug('ab')).toBe(true);
    expect(() => normalizeProjectSlug(auto)).toThrow(BadRequestException);
    expect(isStoredProjectSlug(null)).toBe(false);
    expect(isStoredProjectSlug('hello\n')).toBe(false);
    expect(isStoredProjectSlug('hello/world')).toBe(false);
    expect(isStoredProjectSlug('HELLO')).toBe(false);
  });
});

describe('Public URL construction', () => {
  it('uses storefront origin and the /i/ route', () => {
    expect(
      buildProjectPublicUrl('http://localhost:3000/', 'minh-va-linh'),
    ).toBe('http://localhost:3000/i/minh-va-linh');
    expect(
      buildProjectPublicUrl(
        'https://momentify.example',
        'inv-existing',
        'production',
      ),
    ).toBe('https://momentify.example/i/inv-existing');
  });

  it.each([
    undefined,
    '',
    'not-a-url',
    'https:momentify.example',
    'https://momentify.example/path',
    'https://momentify.example?x=1',
    'https://momentify.example#test',
    'https://momentify.example?',
    'https://user:secret@momentify.example',
    'javascript:alert(1)',
    'ftp://momentify.example',
    'https://momentify.example\\evil',
  ])('rejects invalid origins %#', (origin) => {
    expect(() => buildProjectPublicUrl(origin, 'minh-va-linh')).toThrow(
      InternalServerErrorException,
    );
  });

  it('requires HTTPS in production', () => {
    expect(() =>
      buildProjectPublicUrl(
        'http://momentify.example',
        'minh-va-linh',
        'production',
      ),
    ).toThrow(InternalServerErrorException);
  });

  it('does not build URL from unsafe stored slug', () => {
    expect(() =>
      buildProjectPublicUrl('https://momentify.example', '../escape'),
    ).toThrow(InternalServerErrorException);
  });
});
