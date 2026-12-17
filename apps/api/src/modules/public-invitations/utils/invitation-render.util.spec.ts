import { BadRequestException } from '@nestjs/common';
import { buildInvitationRenderData } from './invitation-render.util';

const schema = {
  schemaVersion: 1,
  sections: [
    { id: 'hero', type: 'wedding-hero' },
    { id: 'event', type: 'event-info' },
  ],
  defaultData: {
    brideName: 'Demo bride',
    groomName: 'Demo groom',
    private: 'do not expose',
  },
};
describe('Invitation render projection', () => {
  it('uses only active section fields and excludes default/private/schema/style extras', () => {
    const result = buildInvitationRenderData(
      {
        ...schema,
        internal: 'secret',
        sections: [
          ...schema.sections,
          {
            id: 'gallery',
            type: 'gallery',
            enabled: false,
            props: { secret: 1 },
          },
        ],
      },
      {
        primaryColor: '#c9a',
        fontFamily: 'Lora',
        customCss: 'body {}',
        private: 'secret',
      },
      {
        brideName: 'Linh',
        groomName: 'Minh',
        eventDate: '27/12/2026',
        address: 'Hall A',
        photos: ['https://example.test/photo.jpg'],
        email: 'private@example.test',
      },
    );
    expect(result).toEqual({
      schema: { schemaVersion: 1, sections: schema.sections },
      styles: { primaryColor: '#c9a', fontFamily: 'Lora' },
      data: {
        brideName: 'Linh',
        groomName: 'Minh',
        eventDate: '27/12/2026',
        address: 'Hall A',
      },
    });
  });

  it('supports legacy fixture and does not merge defaultData back in', () => {
    expect(
      buildInvitationRenderData(schema, null, { groomName: 'Minh' }),
    ).toEqual({
      schema: { schemaVersion: 1, sections: schema.sections },
      styles: {},
      data: { groomName: 'Minh' },
    });
  });

  it('renders gallery, birthday, date and plain text safely as typed data', () => {
    const result = buildInvitationRenderData(
      {
        schemaVersion: 1,
        sections: [
          { id: 'hero', type: 'birthday-hero' },
          { id: 'gallery', type: 'gallery' },
          { id: 'countdown', type: 'countdown' },
          { id: 'message', type: 'message' },
        ],
      },
      null,
      {
        birthdayName: 'Bông',
        age: 1,
        photos: ['https://example.test/a.jpg'],
        eventDateTime: '2027-01-01T09:00:00+07:00',
        message: 'Minh <3 Linh',
      },
    );
    expect(result.data).toEqual({
      birthdayName: 'Bông',
      age: 1,
      photos: ['https://example.test/a.jpg'],
      eventDateTime: '2027-01-01T02:00:00.000Z',
      message: 'Minh <3 Linh',
    });
  });

  it.each([
    { ...schema, schemaVersion: 999 },
    { ...schema, sections: [] },
    { ...schema, sections: [{ id: 'x', type: 'unknown' }] },
    { ...schema, sections: [{ id: 'x', type: 'constructor' }] },
    { ...schema, sections: [schema.sections[0], schema.sections[0]] },
    { ...schema, sections: [{ id: 'bad id', type: 'wedding-hero' }] },
    {
      ...schema,
      sections: [{ id: 'x', type: 'wedding-hero', enabled: false }],
    },
    {
      ...schema,
      sections: [{ id: 'x', type: 'wedding-hero', enabled: 'false' }],
    },
  ])('rejects invalid or unsupported active section %#', (input) => {
    expect(() => buildInvitationRenderData(input, null, {})).toThrow(
      BadRequestException,
    );
  });

  it.each([
    'http://example.test/a.jpg',
    '//example.test/a.jpg',
    'javascript:alert(1)',
    'https://name:pass@example.test/a.jpg',
    'https://example.test/a b.jpg',
  ])('rejects invalid media URL %#', (coverImage) => {
    expect(() =>
      buildInvitationRenderData(schema, null, { coverImage }),
    ).toThrow(BadRequestException);
  });

  it.each([
    { primaryColor: 'url(https://example.test)' },
    { fontFamily: 'arbitrary font' },
  ])('rejects invalid known style %#', (styles) => {
    expect(() => buildInvitationRenderData(schema, styles, {})).toThrow(
      BadRequestException,
    );
  });
  it('rejects invalid known field types and limits', () => {
    expect(() =>
      buildInvitationRenderData(schema, null, { brideName: { nested: 'bad' } }),
    ).toThrow(BadRequestException);
    expect(() =>
      buildInvitationRenderData(schema, null, { brideName: 'a'.repeat(4001) }),
    ).toThrow(BadRequestException);
    expect(() =>
      buildInvitationRenderData(
        schema,
        null,
        JSON.parse('{"__proto__":{"x":1}}'),
      ),
    ).toThrow(BadRequestException);
  });
});
