import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';

// Synthetic fixtures only; no real customer media or private GPS location.
const dir = await mkdtemp(join(tmpdir(), 'momentify-optimization-'));
const image = (width = 640, height = 480) =>
  sharp({ create: { width, height, channels: 3, background: '#efb8a5' } });

const fixtures = [
  ['landscape.jpg', await image(4000, 3000).jpeg().toBuffer()],
  ['portrait.png', await image(2000, 4000).png().toBuffer()],
  ['small.webp', await image(320, 240).webp().toBuffer()],
  ['orientation.jpg', await image(800, 400)
    .withMetadata({ orientation: 6 })
    .withExifMerge({
      IFD0: { Artist: 'Synthetic fixture' },
      IFD3: {
        GPSLatitudeRef: 'N', GPSLatitude: '0/1 0/1 0/1',
        GPSLongitudeRef: 'E', GPSLongitude: '0/1 0/1 0/1',
      },
    }).jpeg().toBuffer()],
  ['transparent.png', await sharp({
    create: { width: 200, height: 200, channels: 4,
      background: { r: 255, g: 0, b: 0, alpha: 0.5 } },
  }).png().toBuffer()],
  ['invalid.jpg', Buffer.from([0xff, 0xd8, 0xff])],
];

for (const [name, buffer] of fixtures) {
  await writeFile(join(dir, name), buffer);
  console.log(name, buffer.length, 'bytes');
}
console.log('Synthetic development fixtures:', dir);
