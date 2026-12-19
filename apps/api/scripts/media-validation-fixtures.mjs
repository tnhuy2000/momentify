import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';

const directory = await mkdtemp(join(tmpdir(), 'momentify-media-'));
const image = (width = 640, height = 480) =>
  sharp({ create: { width, height, channels: 3, background: '#F2B8A2' } });
const png = await image().png().toBuffer();
const jpeg = await image().jpeg().toBuffer();
await Promise.all([
  writeFile(join(directory, 'valid.png'), png),
  writeFile(join(directory, 'valid.jpg'), jpeg),
  writeFile(join(directory, 'valid.webp'), await image().webp().toBuffer()),
  writeFile(join(directory, 'fake.png'), Buffer.from('not a real image')),
  writeFile(join(directory, 'truncated.jpg'), jpeg.subarray(0, 32)),
  writeFile(join(directory, 'too-wide.png'), await image(10_001, 1).png().toBuffer()),
  writeFile(join(directory, 'too-many-pixels.png'), await image(5000, 4001).png().toBuffer()),
  writeFile(join(directory, 'too-large.png'), Buffer.alloc(5 * 1024 * 1024 + 1)),
]);
console.log('Synthetic development fixtures:', directory);
