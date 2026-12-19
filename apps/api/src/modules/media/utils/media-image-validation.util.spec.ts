import {
  BadRequestException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import sharp from 'sharp';
import { validateImage } from './media-image-validation.util';

const file = (buffer: Buffer, mimetype = 'image/png') =>
  ({
    buffer,
    mimetype,
    size: buffer.length,
    originalname: 'test.png',
  }) as Express.Multer.File;

const fixture = (width = 32, height = 24) =>
  sharp({ create: { width, height, channels: 3, background: '#ddaa99' } });

describe('Media image validation', () => {
  it.each(['jpeg', 'png', 'webp'] as const)(
    'decodes a real %s image',
    async (format) => {
      const buffer = await fixture().toFormat(format).toBuffer();
      await expect(
        validateImage(file(buffer, 'image/' + format)),
      ).resolves.toMatchObject({
        width: 32,
        height: 24,
        mimeType: 'image/' + format,
      });
    },
  );

  it('rejects missing file, fake PNG, and truncated JPEG', async () => {
    await expect(validateImage(undefined)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      validateImage(file(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))),
    ).rejects.toBeInstanceOf(BadRequestException);
    const jpeg = await fixture().jpeg().toBuffer();
    await expect(
      validateImage(file(jpeg.subarray(0, 32), 'image/jpeg')),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a PNG with corrupted compressed pixel data', async () => {
    const png = await fixture().png().toBuffer();
    // Corrupt the first IDAT payload byte without updating its CRC.
    let offset = 8;
    while (offset + 12 <= png.length) {
      const len = png.readUInt32BE(offset);
      if (png.toString('ascii', offset + 4, offset + 8) === 'IDAT' && len > 0) {
        png[offset + 8] ^= 0xff;
        break;
      }
      offset += len + 12;
    }
    await expect(validateImage(file(png))).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('rejects mismatched MIME, SVG, and oversized buffers', async () => {
    const png = await fixture().png().toBuffer();
    await expect(validateImage(file(png, 'image/jpeg'))).rejects.toBeInstanceOf(
      UnsupportedMediaTypeException,
    );
    await expect(
      validateImage(file(Buffer.from('<svg/>'))),
    ).rejects.toBeInstanceOf(UnsupportedMediaTypeException);
    await expect(
      validateImage(file(Buffer.alloc(5 * 1024 * 1024 + 1))),
    ).rejects.toBeInstanceOf(PayloadTooLargeException);
  });

  it('rejects excessive width even if compressed bytes are small', async () => {
    const png = await fixture(10_001, 1).png().toBuffer();
    await expect(validateImage(file(png))).rejects.toBeInstanceOf(
      PayloadTooLargeException,
    );
  });

  it('rejects more than 20 million pixels before full decode', async () => {
    const png = await fixture(5000, 4001).png().toBuffer();
    // Sharp may reject at metadata lookup or our explicit dimension check.
    const result = await validateImage(file(png)).then(
      () => 0,
      (error: unknown) =>
        error instanceof BadRequestException ||
        error instanceof PayloadTooLargeException
          ? error.getStatus()
          : -1,
    );
    expect([400, 413]).toContain(result);
  });

  it('rejects APNG animation chunks instead of silently taking frame 1', async () => {
    const png = await fixture().png().toBuffer();
    // Synthetic APNG marker at a real chunk boundary; CRC not needed for
    // this early-rejection fixture (not an otherwise valid APNG).
    const chunk = Buffer.alloc(20);
    chunk.writeUInt32BE(8, 0);
    chunk.write('acTL', 4, 'ascii');
    const animated = Buffer.concat([
      png.subarray(0, 33),
      chunk,
      png.subarray(33),
    ]);
    await expect(validateImage(file(animated))).rejects.toBeInstanceOf(
      UnsupportedMediaTypeException,
    );
  });

  it('rejects the WebP animation flag even before decoding', async () => {
    const webp = await fixture().webp().toBuffer();
    const chunk = Buffer.alloc(18);
    chunk.write('VP8X', 0, 'ascii');
    chunk.writeUInt32LE(10, 4);
    chunk[8] = 0x02;
    const animated = Buffer.concat([
      webp.subarray(0, 12),
      chunk,
      webp.subarray(12),
    ]);
    animated.writeUInt32LE(animated.length - 8, 4);
    await expect(
      validateImage(file(animated, 'image/webp')),
    ).rejects.toBeInstanceOf(UnsupportedMediaTypeException);
  });

  it('rejects trailing bytes after PNG IEND', async () => {
    const png = await fixture().png().toBuffer();
    await expect(
      validateImage(file(Buffer.concat([png, Buffer.from('extra')]))),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
