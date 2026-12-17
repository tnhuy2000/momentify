import { BadRequestException } from '@nestjs/common';
import {
  getDefaultProjectData,
  PROJECT_DATA_MAX_BYTES,
  PROJECT_DATA_MAX_DEPTH,
  validateProjectData,
} from './project-data.util';

describe('project data validation', () => {
  it('accepts nested JSON and reads defaultData', () => {
    const data = {
      brideName: 'Linh',
      photos: ['https://example.test/a.jpg'],
      event: { guests: 50 },
      enabled: true,
      note: null,
    };
    expect(validateProjectData(data)).toEqual(data);
    expect(getDefaultProjectData({ defaultData: data })).toEqual(data);
  });

  it.each([[null], [[]], ['text'], [42], [undefined]])(
    'rejects non-object root %s',
    (value) => {
      expect(() => validateProjectData(value)).toThrow(BadRequestException);
    },
  );

  it.each([
    '{"__proto__":{"polluted":true}}',
    '{"event":{"constructor":{"prototype":{"polluted":true}}}}',
    '{"prototype":{}}',
  ])('rejects dangerous JSON key: %s', (json) => {
    expect(() => validateProjectData(JSON.parse(json))).toThrow(
      BadRequestException,
    );
  });

  it.each([
    'javascript:alert(1)',
    'java\nscript:alert(1)',
    'data:image/svg+xml,abc',
    'file:///etc/passwd',
  ])('rejects unsafe URL scheme %s', (url) => {
    expect(() => validateProjectData({ image: url })).toThrow(
      BadRequestException,
    );
  });

  it('rejects oversize and excessively deep JSON', () => {
    expect(() =>
      validateProjectData({ text: 'a'.repeat(PROJECT_DATA_MAX_BYTES) }),
    ).toThrow(BadRequestException);
    let nested: Record<string, unknown> = {};
    for (let i = 0; i < PROJECT_DATA_MAX_DEPTH + 2; i++)
      nested = { child: nested };
    expect(() => validateProjectData(nested)).toThrow(BadRequestException);
  });

  it('rejects circular/non-JSON values and missing defaultData', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    expect(() => validateProjectData(circular)).toThrow(BadRequestException);
    expect(() => validateProjectData({ n: Infinity })).toThrow(
      BadRequestException,
    );
    expect(() => validateProjectData({ n: undefined })).toThrow(
      BadRequestException,
    );
    expect(() => getDefaultProjectData({ sections: [] })).toThrow(
      BadRequestException,
    );
  });
});
