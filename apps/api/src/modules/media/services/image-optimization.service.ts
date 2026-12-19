import {
  BadRequestException,
  Injectable,
  PayloadTooLargeException,
  ServiceUnavailableException,
} from '@nestjs/common';
import sharp from 'sharp';
import {
  MEDIA_MAX_INPUT_PIXELS,
  MEDIA_MAX_OUTPUT_BYTES,
  MEDIA_MAX_OUTPUT_EDGE,
  MEDIA_WEBP_QUALITY,
} from '../constants/media-upload.constants';
import { prepareImage } from '../utils/media-image-validation.util';

@Injectable()
export class ImageOptimizationService {
  async optimize(file: Express.Multer.File | undefined) {
    const { upload, image } = await prepareImage(file);

    // Decode the entire compressed input exactly once, preserving alpha.
    // Rotate/flip according to EXIF before discarding the source metadata.
    // This deliberately avoids shrink-on-load skipping portions of input.
    const decoded = await image
      .autoOrient()
      .toColourspace('srgb')
      .raw({ depth: 'uchar' })
      .toBuffer({ resolveWithObject: true })
      .catch(() => {
        throw new BadRequestException('Ảnh bị lỗi hoặc không thể giải mã');
      });

    const { width, height, channels } = decoded.info;
    // The sRGB raw buffer is expected to have 3 or 4 channels.
    if (
      !Number.isSafeInteger(width) ||
      !Number.isSafeInteger(height) ||
      width < 1 ||
      height < 1 ||
      width * height > MEDIA_MAX_INPUT_PIXELS ||
      (channels !== 3 && channels !== 4) ||
      decoded.data.length !== width * height * channels
    ) {
      throw new BadRequestException('Dữ liệu pixel của ảnh không hợp lệ');
    }

    // Read RAW pixels, not the compressed original. No EXIF, ICC, XMP, GPS
    // or other original container chunks are carried into the output.
    const { data, info } = await sharp(decoded.data, {
      raw: { width, height, channels },
      limitInputPixels: MEDIA_MAX_INPUT_PIXELS,
      failOn: 'warning',
    })
      .resize({
        width: MEDIA_MAX_OUTPUT_EDGE,
        height: MEDIA_MAX_OUTPUT_EDGE,
        fit: 'inside',
        withoutEnlargement: true,
      })
      .webp({ quality: MEDIA_WEBP_QUALITY, alphaQuality: 100 })
      .toBuffer({ resolveWithObject: true })
      .catch(() => {
        throw new ServiceUnavailableException(
          'Không thể tối ưu ảnh, vui lòng thử lại',
        );
      });

    if (data.length > MEDIA_MAX_OUTPUT_BYTES) {
      throw new PayloadTooLargeException(
        'Ảnh sau xử lý vượt giới hạn lưu trữ 5 MiB',
      );
    }
    if (
      info.format !== 'webp' ||
      info.width < 1 ||
      info.height < 1 ||
      info.width > MEDIA_MAX_OUTPUT_EDGE ||
      info.height > MEDIA_MAX_OUTPUT_EDGE ||
      data.length === 0
    ) {
      throw new ServiceUnavailableException('Kết quả tối ưu ảnh không hợp lệ');
    }

    return {
      body: data,
      mimeType: 'image/webp' as const,
      originalName: upload.originalName,
      originalSizeBytes: upload.body.length,
      sizeBytes: data.length,
      width: info.width,
      height: info.height,
    };
  }
}
