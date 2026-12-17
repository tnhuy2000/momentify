import {
  BadRequestException,
  PayloadTooLargeException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { MEDIA_UPLOAD_MAX_BYTES } from '../constants/media-upload.constants';
import type { StorageImageMime } from '../storage/storage-provider.interface';
import { assertStorageKey } from '../storage/storage-key.util';

// Preliminary signature check only. Full decoding/re-encoding belongs to 3.10.4–3.10.5.
export function detectImageMime(body: Buffer): StorageImageMime | undefined {
  if (
    body.length >= 3 &&
    body[0] === 0xff &&
    body[1] === 0xd8 &&
    body[2] === 0xff
  )
    return 'image/jpeg';
  if (
    body.length >= 8 &&
    body.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return 'image/png';
  if (
    body.length >= 16 &&
    body.toString('latin1', 0, 4) === 'RIFF' &&
    body.toString('latin1', 8, 12) === 'WEBP' &&
    ['VP8 ', 'VP8L', 'VP8X'].includes(body.toString('latin1', 12, 16))
  )
    return 'image/webp';
  return undefined;
}

export function validateUpload(file: Express.Multer.File | undefined) {
  if (!file || !Buffer.isBuffer(file.buffer) || file.buffer.length === 0) {
    throw new BadRequestException('Vui lòng chọn ảnh');
  }
  if (file.buffer.length > MEDIA_UPLOAD_MAX_BYTES) {
    throw new PayloadTooLargeException('Ảnh không được vượt quá 5 MiB');
  }
  if (file.size !== file.buffer.length)
    throw new BadRequestException('Dung lượng file không hợp lệ');
  const mimeType = detectImageMime(file.buffer);
  if (!mimeType || file.mimetype !== mimeType) {
    throw new UnsupportedMediaTypeException(
      'Chỉ hỗ trợ ảnh JPEG, PNG, WebP đúng định dạng',
    );
  }
  const originalName =
    Array.from(
      (typeof file.originalname === 'string'
        ? file.originalname.split(/[\\/]/).pop() || ''
        : ''
      )
        .normalize('NFC')
        .replace(
          /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069<>]/g,
          '',
        )
        .trim(),
    )
      .slice(0, 120)
      .join('') || 'image';
  return { mimeType, originalName, body: file.buffer };
}

export function makeImageStorageKey(
  userId: string,
  mimeType: StorageImageMime,
) {
  // JWT subject comes from existing auth; validate before using it in a key.
  if (
    typeof userId !== 'string' ||
    !/^[a-zA-Z0-9_-]{1,128}$/.test(userId) ||
    /[^a-zA-Z0-9_-]/.test(userId)
  ) {
    throw new BadRequestException('User ID không hợp lệ');
  }
  const extensions: Record<StorageImageMime, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
  };
  const fileName = randomUUID() + '.' + extensions[mimeType];
  const storageKey = 'users/' + userId + '/images/' + fileName;
  assertStorageKey(storageKey);
  return { fileName, storageKey };
}
