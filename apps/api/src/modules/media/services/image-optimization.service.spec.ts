import {
  BadRequestException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import sharp from 'sharp';
import { ImageOptimizationService } from './image-optimization.service';

const file = (buffer: Buffer, format = 'png') =>
  ({
    buffer,
    size: buffer.length,
    mimetype: 'image/' + format,
    originalname: 'photo.' + format,
  }) as Express.Multer.File;
const fixture = (width = 32, height = 24) =>
  sharp({ create: { width, height, channels: 3, background: '#dca98f' } });

describe('ImageOptimizationService', () => {
  const service = new ImageOptimizationService();

  it.each(['jpeg', 'png', 'webp'] as const)(
    're-encodes %s to WebP',
    async (format) => {
      const input = await fixture().toFormat(format).toBuffer();
      const result = await service.optimize(file(input, format));
      const metadata = await sharp(result.body).metadata();
      expect(result).toMatchObject({
        mimeType: 'image/webp',
        originalName: 'photo.' + format,
        originalSizeBytes: input.length,
        sizeBytes: result.body.length,
        width: 32,
        height: 24,
      });
      expect(metadata).toMatchObject({ format: 'webp', width: 32, height: 24 });
      expect(metadata.exif).toBeUndefined();
    },
  );

  it('downscales a large landscape without cropping', async () => {
    const input = await fixture(4000, 3000).jpeg().toBuffer();
    const result = await service.optimize(file(input, 'jpeg'));
    expect(result).toMatchObject({ width: 2048, height: 1536 });
    expect(await sharp(result.body).metadata()).toMatchObject({
      width: 2048,
      height: 1536,
    });
  });

  it('downscales a portrait without cropping', async () => {
    const input = await fixture(2000, 4000).png().toBuffer();
    const result = await service.optimize(file(input));
    expect(result).toMatchObject({ width: 1024, height: 2048 });
  });

  it('does not upscale small images', async () => {
    const result = await service.optimize(
      file(await fixture(100, 80).png().toBuffer()),
    );
    expect(result).toMatchObject({ width: 100, height: 80 });
  });

  it('automatically rotates EXIF orientation and drops original EXIF (including GPS) and ICC', async () => {
    const input = await fixture(80, 40)
      .withMetadata({ orientation: 6 })
      .withExifMerge({
        IFD0: { Artist: 'Synthetic fixture' },
        IFD3: {
          GPSLatitudeRef: 'N',
          GPSLatitude: '0/1 0/1 0/1',
          GPSLongitudeRef: 'E',
          GPSLongitude: '0/1 0/1 0/1',
        },
      })
      .jpeg()
      .toBuffer();
    const originalMetadata = await sharp(input).metadata();
    expect(originalMetadata.orientation).toBe(6);
    expect(originalMetadata.exif).toBeDefined();
    expect(originalMetadata.icc).toBeDefined();
    const result = await service.optimize(file(input, 'jpeg'));
    const metadata = await sharp(result.body).metadata();
    expect(result).toMatchObject({ width: 40, height: 80 });
    expect(metadata).toMatchObject({ format: 'webp', width: 40, height: 80 });
    expect(metadata.orientation).toBeUndefined();
    expect(metadata.exif).toBeUndefined();
    expect(metadata.icc).toBeUndefined();
    expect(metadata.xmp).toBeUndefined();
    expect(metadata.iptc).toBeUndefined();
  });

  it('preserves transparency', async () => {
    const input = await sharp({
      create: {
        width: 20,
        height: 20,
        channels: 4,
        background: { r: 255, g: 20, b: 30, alpha: 0.5 },
      },
    })
      .png()
      .toBuffer();
    const result = await service.optimize(file(input));
    expect((await sharp(result.body).metadata()).hasAlpha).toBe(true);
    const { data, info } = await sharp(result.body)
      .ensureAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(info.channels).toBe(4);
    expect(data[3]).toBeGreaterThan(0);
    expect(data[3]).toBeLessThan(255);
  });

  it('supports grayscale input by converting to sRGB', async () => {
    const input = await fixture(32, 24).toColourspace('b-w').png().toBuffer();
    expect((await sharp(input).metadata()).channels).toBe(1);
    const result = await service.optimize(file(input));
    expect(await sharp(result.body).metadata()).toMatchObject({
      format: 'webp',
      width: 32,
      height: 24,
    });
  });

  it('rejects corrupted compressed pixels before producing an output', async () => {
    const input = await fixture().png().toBuffer();
    let offset = 8;
    while (offset + 12 <= input.length) {
      const length = input.readUInt32BE(offset);
      if (
        input.toString('ascii', offset + 4, offset + 8) === 'IDAT' &&
        length > 0
      ) {
        input[offset + 8] ^= 0xff;
        break;
      }
      offset += length + 12;
    }
    await expect(service.optimize(file(input))).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('retains size and MIME restrictions', async () => {
    await expect(service.optimize(undefined)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      service.optimize(file(Buffer.alloc(5 * 1024 * 1024 + 1))),
    ).rejects.toBeInstanceOf(PayloadTooLargeException);
    await expect(
      service.optimize(file(Buffer.from('<svg/>'))),
    ).rejects.toBeInstanceOf(UnsupportedMediaTypeException);
    const png = await fixture(10001, 1).png().toBuffer();
    await expect(service.optimize(file(png))).rejects.toBeInstanceOf(
      PayloadTooLargeException,
    );
  });

  it('rejects an animation marker before decoding', async () => {
    const png = await fixture().png().toBuffer();
    const chunk = Buffer.alloc(20);
    chunk.writeUInt32BE(8, 0);
    chunk.write('acTL', 4, 'ascii');
    // Synthetic marker at a valid chunk boundary (not a valid animation fixture).
    const animated = Buffer.concat([
      png.subarray(0, 33),
      chunk,
      png.subarray(33),
    ]);
    await expect(service.optimize(file(animated))).rejects.toBeInstanceOf(
      UnsupportedMediaTypeException,
    );
  });
});
