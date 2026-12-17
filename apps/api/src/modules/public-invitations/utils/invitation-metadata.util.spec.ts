import { InternalServerErrorException } from '@nestjs/common';
import {
  buildInvitationMetadata,
  parseSocialPreviewOptions,
} from './invitation-metadata.util';
import type { InvitationRenderData } from './invitation-render.util';

const slug = 'minh-va-linh';
const canonical = 'https://momentify.example/i/' + slug;
const cover = 'https://cdn.example/wedding.jpg';
const fallback = 'https://momentify.example/default-og.jpg';
const options = parseSocialPreviewOptions(
  'personalized',
  'https://cdn.example',
  fallback,
);
const render = (): InvitationRenderData => ({
  schema: {
    schemaVersion: 1,
    sections: [
      { id: 'hero', type: 'wedding-hero' },
      { id: 'event', type: 'event-info' },
      { id: 'gallery', type: 'gallery' },
    ],
  },
  styles: {},
  data: {
    groomName: 'Minh',
    brideName: 'Linh',
    eventDate: '2027-01-20',
    coverImage: cover,
    photos: ['https://cdn.example/gallery.jpg'],
    address: 'PRIVATE ADDRESS',
    message: 'PRIVATE MESSAGE',
  },
});
const build = (input = render(), opt = options) =>
  buildInvitationMetadata(slug, canonical, input, opt);

describe('Invitation metadata builder', () => {
  it('creates canonical, OG and Twitter metadata without unrelated data', () => {
    const result = build();
    expect(result.title).toBe('Minh & Linh – Thiệp cưới');
    expect(result.description).toContain('20/01/2027');
    expect(result.canonicalUrl).toBe(canonical);
    expect(result.openGraph).toMatchObject({
      url: canonical,
      title: result.title,
      images: [{ url: cover, alt: result.title }],
      locale: 'vi_VN',
    });
    expect(result.twitter).toMatchObject({
      card: 'summary_large_image',
      images: [cover],
    });
    expect(result.robots).toEqual({ index: false, follow: false });
    expect(JSON.stringify(result)).not.toMatch(
      /PRIVATE ADDRESS|PRIVATE MESSAGE/,
    );
    expect(result).not.toHaveProperty('data');
    expect(result).not.toHaveProperty('styles');
  });

  it.each([
    ['birthday-hero', 'birthdayName', 'An – Thiệp sinh nhật'],
    ['baby-hero', 'babyName', 'An – Thiệp mừng bé'],
  ] as const)('creates the right title for %s', (type, key, title) => {
    const input = render();
    input.schema.sections = [{ id: 'hero', type }];
    input.data[key] = 'An';
    expect(build(input).title).toBe(title);
  });

  it('does not use data from inactive sections', () => {
    const input = render();
    input.schema.sections = [{ id: 'message', type: 'message' }];
    const result = build(input);
    expect(result.title).toBe('Thiệp mời – Momentify');
    expect(result.description).not.toContain('20/01/2027');
    expect(result.twitter.images).toEqual([fallback]);
  });

  it.each([
    'http://cdn.example/pic.jpg',
    'https://cdn.example.evil.test/pic.jpg',
    'https://user:pass@cdn.example/pic.jpg',
    'https://cdn.example/pic.jpg?token=secret',
    'https://cdn.example/pic.jpg#fragment',
    'javascript:alert(1)',
  ])('ignores unsafe or untrusted cover: %s', (value) => {
    const input = render();
    input.data.coverImage = value;
    expect(build(input).twitter.images).toEqual([
      'https://cdn.example/gallery.jpg',
    ]);
  });

  it('uses the first eligible gallery image', () => {
    const input = render();
    delete input.data.coverImage;
    input.data.photos = [
      'https://other.example/a.jpg',
      'https://cdn.example/b.jpg',
    ];
    expect(build(input).twitter.images).toEqual(['https://cdn.example/b.jpg']);
  });

  it('uses generic preview without project names, date or images', () => {
    const result = build(
      render(),
      parseSocialPreviewOptions('generic', 'https://cdn.example', fallback),
    );
    expect(result.title).toBe('Thiệp mời – Momentify');
    expect(result.description).not.toContain('20/01/2027');
    expect(result.twitter.images).toEqual([fallback]);
  });

  it('omits images when there is no configured trusted origin or fallback', () => {
    expect(build(render(), parseSocialPreviewOptions()).twitter).toMatchObject({
      card: 'summary',
      images: [],
    });
  });

  it('bounds names and ignores invalid dates', () => {
    const input = render();
    input.data.groomName = '  <Minh>\n' + 'a'.repeat(500);
    input.data.eventDate = '2027-02-31';
    const result = build(input);
    expect(result.title.length).toBeLessThan(120);
    expect(result.title).not.toMatch(/[<>\n]/);
    expect(result.description).not.toContain('31/02/2027');
  });

  it('rejects invalid configuration', () => {
    expect(() => parseSocialPreviewOptions('other')).toThrow(
      InternalServerErrorException,
    );
    expect(() =>
      parseSocialPreviewOptions('personalized', 'https://cdn.example/path'),
    ).toThrow(InternalServerErrorException);
    expect(() =>
      parseSocialPreviewOptions('generic', '', 'http://cdn.example/x.jpg'),
    ).toThrow(InternalServerErrorException);
  });
});
