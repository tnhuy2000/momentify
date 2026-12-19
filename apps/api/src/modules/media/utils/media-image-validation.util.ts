import {
  BadRequestException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import sharp from 'sharp';
import {
  MEDIA_MAX_INPUT_EDGE,
  MEDIA_MAX_INPUT_PIXELS,
} from '../constants/media-upload.constants';
import { validateUpload } from './media-upload.util';

const invalidImage = () =>
  new BadRequestException('Ảnh bị lỗi hoặc không thể giải mã');
const animatedImage = () =>
  new UnsupportedMediaTypeException('Chưa hỗ trợ ảnh động');

// Some PNG decoders return only the first frame of APNG. Inspect chunk boundaries,
// not arbitrary strings inside image data. Also reject data after IEND.
function checkPngChunks(body: Buffer): void {
  let offset = 8;
  while (offset + 12 <= body.length) {
    const length = body.readUInt32BE(offset);
    const type = body.toString('ascii', offset + 4, offset + 8);
    const end = offset + 12 + length;
    if (end > body.length) throw invalidImage();
    if (['acTL', 'fcTL', 'fdAT'].includes(type)) throw animatedImage();
    if (type === 'IEND') {
      if (length !== 0 || end !== body.length) throw invalidImage();
      return;
    }
    offset = end;
  }
  throw invalidImage();
}

function checkWebpChunks(body: Buffer): void {
  if (body.length < 12 || body.readUInt32LE(4) + 8 !== body.length) {
    throw invalidImage();
  }
  let offset = 12;
  while (offset + 8 <= body.length) {
    const type = body.toString('ascii', offset, offset + 4);
    const length = body.readUInt32LE(offset + 4);
    const end = offset + 8 + length + (length % 2);
    if (end > body.length) throw invalidImage();
    if (type === 'ANIM' || type === 'ANMF') throw animatedImage();
    if (type === 'VP8X') {
      if (length !== 10) throw invalidImage();
      if ((body[offset + 8] & 0x02) !== 0) throw animatedImage();
    }
    offset = end;
  }
  if (offset !== body.length) throw invalidImage();
}

export async function prepareImage(file: Express.Multer.File | undefined) {
  const upload = validateUpload(file);
  if (upload.mimeType === 'image/png') checkPngChunks(upload.body);
  if (upload.mimeType === 'image/webp') checkWebpChunks(upload.body);

  const image = sharp(upload.body, {
    failOn: 'warning',
    limitInputPixels: MEDIA_MAX_INPUT_PIXELS,
    sequentialRead: true,
    animated: false,
  });

  let metadata: Awaited<ReturnType<typeof image.metadata>>;
  try {
    metadata = await image.metadata();
  } catch {
    // Sharp may reject an oversized header at this point as well.
    throw invalidImage();
  }

  const format = {
    'image/jpeg': 'jpeg',
    'image/png': 'png',
    'image/webp': 'webp',
  } as const;
  if (metadata.format !== format[upload.mimeType]) {
    throw new UnsupportedMediaTypeException('Định dạng ảnh không khớp');
  }
  if ((metadata.pages ?? 1) !== 1) throw animatedImage();
  const { width, height } = metadata;
  if (
    !width ||
    !height ||
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1
  ) {
    throw invalidImage();
  }
  if (
    width > MEDIA_MAX_INPUT_EDGE ||
    height > MEDIA_MAX_INPUT_EDGE ||
    width * height > MEDIA_MAX_INPUT_PIXELS
  ) {
    throw new PayloadTooLargeException(
      'Ảnh vượt giới hạn kích thước hoặc 20 megapixel',
    );
  }

  return { upload, image, width, height };
}

// Retain the validation-only API and its existing tests. The upload path in
// 3.10.5 uses prepareImage + a single full decode in ImageOptimizationService.
export async function validateImage(file: Express.Multer.File | undefined) {
  const { upload, image, width, height } = await prepareImage(file);
  try {
    await image.toColourspace('srgb').raw({ depth: 'uchar' }).toBuffer();
  } catch {
    throw invalidImage();
  }
  return { ...upload, width, height };
}
