import {
  BadRequestException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import {
  detectImageMime,
  makeImageStorageKey,
  validateUpload,
} from './media-upload.util';

const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const file = (buffer: Buffer, mimetype = 'image/png') =>
  ({
    buffer,
    mimetype,
    size: buffer.length,
    originalname: 'C:\\fakepath\\ảnh cưới.png',
  }) as Express.Multer.File;

describe('Media upload validation', () => {
  it('identifies JPEG, PNG and WebP signatures', () => {
    expect(detectImageMime(Buffer.from([255, 216, 255]))).toBe('image/jpeg');
    expect(detectImageMime(png)).toBe('image/png');
    expect(detectImageMime(Buffer.from('RIFF0000WEBPVP8 '))).toBe('image/webp');
  });
  it('rejects missing or empty files', () => {
    expect(() => validateUpload(undefined)).toThrow(BadRequestException);
    expect(() => validateUpload(file(Buffer.alloc(0)))).toThrow(
      BadRequestException,
    );
  });
  it('rejects oversized files', () => {
    expect(() =>
      validateUpload(file(Buffer.alloc(5 * 1024 * 1024 + 1))),
    ).toThrow(PayloadTooLargeException);
  });
  it('rejects mismatched MIME and non-image signatures', () => {
    expect(() => validateUpload(file(png, 'image/jpeg'))).toThrow(
      UnsupportedMediaTypeException,
    );
    expect(() => validateUpload(file(Buffer.from('<svg/>')))).toThrow(
      UnsupportedMediaTypeException,
    );
  });
  it('rejects spoofed size metadata', () => {
    expect(() => validateUpload({ ...file(png), size: 1 })).toThrow(
      BadRequestException,
    );
  });
  it('keeps only a bounded original name for display', () => {
    expect(validateUpload(file(png)).originalName).toBe('ảnh cưới.png');
  });
  it('creates distinct UUID keys with a server-selected extension', () => {
    const a = makeImageStorageKey('user-1', 'image/png');
    const b = makeImageStorageKey('user-1', 'image/png');
    expect(a.storageKey).toMatch(/^users\/user-1\/images\/[0-9a-f-]{36}\.png$/);
    expect(a.storageKey).not.toBe(b.storageKey);
    expect(() => makeImageStorageKey('../x', 'image/png')).toThrow(
      BadRequestException,
    );
  });
});
