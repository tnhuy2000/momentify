import { BadRequestException } from '@nestjs/common';
import {
  getDefaultProjectData,
  PROJECT_DATA_MAX_BYTES,
  PROJECT_DATA_MAX_DEPTH,
  PROJECT_DATA_MAX_NODES,
  validateProjectData,
} from './project-data.util';

describe('Project data security regression', () => {
  it('enforces exact UTF-8 serialized payload limit (including overhead)', () => {
    const overhead = Buffer.byteLength(JSON.stringify({ text: '' }), 'utf8');
    const data = { text: 'a'.repeat(PROJECT_DATA_MAX_BYTES - overhead) };
    expect(() => validateProjectData(data)).not.toThrow();
    expect(() => validateProjectData({ text: data.text + 'a' })).toThrow(
      BadRequestException,
    );
    expect(() =>
      validateProjectData({ text: 'ắ'.repeat(PROJECT_DATA_MAX_BYTES / 2) }),
    ).toThrow(BadRequestException);
    expect(() =>
      validateProjectData({ text: '"'.repeat(PROJECT_DATA_MAX_BYTES / 2) }),
    ).toThrow(BadRequestException);
  });

  it('bounds node count independently of payload bytes', () => {
    expect(() =>
      validateProjectData({ list: Array(PROJECT_DATA_MAX_NODES - 2).fill(0) }),
    ).not.toThrow();
    expect(() =>
      validateProjectData({ list: Array(PROJECT_DATA_MAX_NODES - 1).fill(0) }),
    ).toThrow(BadRequestException);
  });

  it('enforces depth at the exact boundary', () => {
    let data: unknown = 'end';
    for (let i = 0; i < PROJECT_DATA_MAX_DEPTH; i++) data = { child: data };
    expect(() => validateProjectData(data)).not.toThrow();
    expect(() => validateProjectData({ child: data })).toThrow(
      BadRequestException,
    );
  });

  it.each([
    '  JAVASCRIPT:alert(1)',
    'java\tscript:alert(1)',
    'vbscript:msgbox(1)',
    'data:text/html,test',
    'file:///tmp/test',
    'blob:https://example.test/a',
  ])('rejects unsafe URI schemes: %s', (value) => {
    expect(() => validateProjectData({ image: value })).toThrow(
      BadRequestException,
    );
  });

  it.each([
    { text: '\u0000' },
    { text: '\ud800' },
    { text: '\udc00' },
    { ['bad\ud800']: 1 },
    { ['bad\u0000']: 1 },
  ])('rejects invalid database Unicode %#', (value) => {
    expect(() => validateProjectData(value)).toThrow(BadRequestException);
  });

  it('preserves valid Unicode and plain text rather than claiming to sanitize HTML', () => {
    const data = {
      title: 'Đám cưới 💐',
      text: 'Minh <3 Linh',
      photos: ['https://example.test/a.jpg'],
    };
    expect(validateProjectData(data)).toEqual(data);
    // These values remain text; the renderer must not interpret them as HTML.
  });

  it('returns a detached JSON snapshot', () => {
    const value = {
      nested: { name: 'Linh' },
      images: ['https://example.test/a.jpg'],
    };
    const result = validateProjectData(value);
    value.nested.name = 'Changed';
    value.images[0] = 'javascript:alert(1)';
    expect(result).toEqual({
      nested: { name: 'Linh' },
      images: ['https://example.test/a.jpg'],
    });
  });

  it('rejects getters without invoking them', () => {
    const getter = jest.fn(() => 'unsafe');
    const input = Object.defineProperty({}, 'name', {
      enumerable: true,
      get: getter,
    });
    expect(() => validateProjectData(input)).toThrow(BadRequestException);
    expect(getter).not.toHaveBeenCalled();
    const schema = Object.defineProperty({}, 'defaultData', {
      enumerable: true,
      get: getter,
    });
    expect(() => getDefaultProjectData(schema)).toThrow(BadRequestException);
    expect(getter).not.toHaveBeenCalled();
  });

  it('rejects Array subclasses with inherited toJSON without invoking it', () => {
    const serializer = jest.fn(() => 'unsafe');
    class UnsafeArray extends Array {
      toJSON() {
        return serializer();
      }
    }
    expect(() =>
      validateProjectData({ images: new UnsafeArray('safe') }),
    ).toThrow(BadRequestException);
    expect(serializer).not.toHaveBeenCalled();
  });

  it('rejects sparse arrays and objects with non-JSON properties', () => {
    const sparse = Array(2);
    const arr = ['safe'] as string[] & { extra?: string };
    arr.extra = 'extra';
    expect(() => validateProjectData({ images: sparse })).toThrow(
      BadRequestException,
    );
    expect(() => validateProjectData({ images: arr })).toThrow(
      BadRequestException,
    );
    expect(() => validateProjectData({ value: new Date() })).toThrow(
      BadRequestException,
    );
    expect(() => validateProjectData({ value: NaN })).toThrow(
      BadRequestException,
    );
    expect(() => validateProjectData({ value: BigInt(1) })).toThrow(
      BadRequestException,
    );
  });

  it('does not pollute prototypes from nested request JSON', () => {
    const payload = JSON.parse(
      '{"event":{"__proto__":{"momentifyPolluted":true}}}',
    );
    expect(() => validateProjectData(payload)).toThrow(BadRequestException);
    expect(Object.prototype).not.toHaveProperty('momentifyPolluted');
  });
});
