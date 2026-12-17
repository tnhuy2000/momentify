import {
  isSafeMediaUrl,
  getSafeMediaUrl,
  isAllowedSectionType,
  isSafeColor,
  getSafeColor,
  isAllowedFont,
  getSafeFont,
  getSafeBorderRadius,
  getSafeFontSize,
  getPlainText,
} from './theme-security.util';

describe('Theme Security Utility', () => {
  describe('Media URL', () => {
    it.each([
      'https://example.com/image.jpg',
      'https://cdn.example.com/music.mp3',
      'https://example.com/image.jpg?v=1',
    ])('accepts HTTPS URL: %s', (value) => {
      expect(isSafeMediaUrl(value)).toBe(true);
    });

    it.each([
      '',
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      'data:image/png;base64,AAAA',
      'file:///etc/passwd',
      'ftp://example.com/file',
      'http://example.com/image.jpg',
      '//example.com/image.jpg',
      'not-a-url',
      'https://',
      'https://user:password@example.com/image.jpg',
      'https://example.com/invalid path',
      ' https://example.com/image.jpg',
      'https://example.com/\\image.jpg',
      'https://example.com/\nimage.jpg',
    ])('rejects invalid URL: %s', (value) => {
      expect(isSafeMediaUrl(value)).toBe(false);
    });

    it('rejects non-string values', () => {
      expect(isSafeMediaUrl(null)).toBe(false);
      expect(isSafeMediaUrl(123)).toBe(false);
      expect(isSafeMediaUrl({})).toBe(false);
    });

    it('rejects oversized URLs', () => {
      const url = 'https://example.com/' + 'a'.repeat(2048);

      expect(isSafeMediaUrl(url)).toBe(false);
    });

    it('returns safe fallback URL', () => {
      expect(
        getSafeMediaUrl(
          'javascript:alert(1)',
          'https://example.com/fallback.jpg',
        ),
      ).toBe('https://example.com/fallback.jpg');
    });

    it('rejects unsafe fallback URL', () => {
      expect(
        getSafeMediaUrl('javascript:alert(1)', 'data:image/png;base64,AAAA'),
      ).toBe('');
    });
  });

  describe('Section Type', () => {
    it.each([
      'wedding-hero',
      'birthday-hero',
      'baby-hero',
      'longevity-hero',
      'event-info',
      'rsvp-form',
      'thank-you',
    ])('accepts section: %s', (value) => {
      expect(isAllowedSectionType(value)).toBe(true);
    });

    it.each([
      'unknown-component',
      'custom-script',
      '__proto__',
      'constructor',
      'prototype',
      '',
    ])('rejects section: %s', (value) => {
      expect(isAllowedSectionType(value)).toBe(false);
    });
  });

  describe('Color', () => {
    it.each(['#FFF', '#FFFFFF', '#A67C52', '#1234', '#11223344'])(
      'accepts color: %s',
      (value) => {
        expect(isSafeColor(value)).toBe(true);
      },
    );

    it.each([
      'red',
      'rgb(255,0,0)',
      'url(example.com)',
      '#ZZZZZZ',
      '#12345',
      '',
    ])('rejects color: %s', (value) => {
      expect(isSafeColor(value)).toBe(false);
    });

    it('returns safe fallback color', () => {
      expect(getSafeColor('invalid', '#FFFFFF')).toBe('#FFFFFF');
    });

    it('rejects invalid fallback color', () => {
      expect(getSafeColor('invalid', 'invalid')).toBe('#333333');
    });
  });

  describe('Font', () => {
    it('accepts allowed font', () => {
      expect(isAllowedFont('Playfair Display')).toBe(true);
    });

    it('rejects unknown font', () => {
      expect(isAllowedFont('Unknown Font')).toBe(false);
    });

    it('returns safe fallback font', () => {
      expect(getSafeFont('Unknown Font', 'Roboto')).toBe('Roboto');
    });

    it('rejects invalid fallback font', () => {
      expect(getSafeFont('Unknown', 'Unknown')).toBe('Inter');
    });
  });

  describe('Border Radius', () => {
    it('accepts valid radius', () => {
      expect(getSafeBorderRadius(12)).toBe(12);
    });

    it('clamps negative radius', () => {
      expect(getSafeBorderRadius(-20)).toBe(0);
    });

    it('clamps oversized radius', () => {
      expect(getSafeBorderRadius(999)).toBe(100);
    });

    it('rejects non-finite radius', () => {
      expect(getSafeBorderRadius(Infinity)).toBe(0);
    });

    it('clamps fallback radius', () => {
      expect(getSafeBorderRadius(null, 999)).toBe(100);
    });
  });

  describe('Font Size', () => {
    it('accepts valid font size', () => {
      expect(getSafeFontSize(24)).toBe(24);
    });

    it('clamps small font size', () => {
      expect(getSafeFontSize(1)).toBe(8);
    });

    it('clamps oversized font size', () => {
      expect(getSafeFontSize(999)).toBe(120);
    });

    it('returns fallback for invalid size', () => {
      expect(getSafeFontSize('24px')).toBe(16);
    });

    it('clamps fallback font size', () => {
      expect(getSafeFontSize(null, 999)).toBe(120);
    });
  });

  describe('Plain Text', () => {
    it('accepts plain text', () => {
      expect(getPlainText('Minh & Linh')).toBe('Minh & Linh');
    });

    it('returns fallback for non-string input', () => {
      expect(getPlainText(null, 'Default')).toBe('Default');
    });

    it('limits text length', () => {
      expect(getPlainText('a'.repeat(6000))).toHaveLength(5000);
    });

    it('preserves text without interpreting HTML', () => {
      const text = '<script>alert(1)</script>';

      expect(getPlainText(text)).toBe(text);
    });
  });
});
