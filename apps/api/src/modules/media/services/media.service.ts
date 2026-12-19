import {
  Inject,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { MediaBucket, MediaStatus, MediaType } from '@prisma/client';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../../database/prisma.service';
import { STORAGE_PROVIDER } from '../storage/storage.constants';
import type { StorageProvider } from '../storage/storage-provider.interface';
import { makeImageStorageKey } from '../utils/media-upload.util';
import { ImageOptimizationService } from './image-optimization.service';

const readyMediaSelect = {
  id: true,
  fileName: true,
  originalName: true,
  mimeType: true,
  sizeBytes: true,
  originalSizeBytes: true,
  status: true,
  type: true,
  width: true,
  height: true,
  createdAt: true,
} satisfies Prisma.MediaAssetSelect;

@Injectable()
export class MediaService {
  private readonly logger = new Logger(MediaService.name);

  constructor(
    private readonly prisma: PrismaService,
    @Inject(STORAGE_PROVIDER) private readonly storage: StorageProvider,
    private readonly imageOptimization: ImageOptimizationService,
  ) {}

  async uploadImage(userId: string, file: Express.Multer.File | undefined) {
    if (typeof userId !== 'string' || !userId.trim())
      throw new UnauthorizedException();
    const image = await this.imageOptimization.optimize(file);
    const { fileName, storageKey } = makeImageStorageKey(
      userId,
      image.mimeType,
    );

    // Persist key first. If create fails, storage is never called.
    const pending = await this.prisma.mediaAsset.create({
      data: {
        userId,
        fileName,
        originalName: image.originalName,
        storageKey,
        publicUrl: null,
        mimeType: image.mimeType,
        width: image.width,
        height: image.height,
        sizeBytes: BigInt(image.sizeBytes),
        originalSizeBytes: BigInt(image.originalSizeBytes),
        bucket: MediaBucket.PRIVATE,
        type: MediaType.IMAGE,
        status: MediaStatus.PENDING,
        storageProvider: 's3',
      },
      select: { id: true },
    });

    try {
      await this.storage.upload({
        bucket: 'private',
        key: storageKey,
        body: image.body,
        contentType: image.mimeType,
      });
    } catch {
      // A timeout can mean PUT actually succeeded. Never delete blindly.
      // Retain the durable record/key for a reconciliation/cleanup job.
      try {
        await this.prisma.mediaAsset.updateMany({
          where: { id: pending.id, status: MediaStatus.PENDING },
          data: { status: MediaStatus.FAILED },
        });
      } catch {
        this.logger.warn('Unable to mark failed media: ' + pending.id);
      }
      this.logger.warn(
        'Storage upload failed or uncertain for media: ' + pending.id,
      );
      throw new ServiceUnavailableException(
        'Không thể tải ảnh lên, vui lòng thử lại',
      );
    }

    try {
      const asset = await this.prisma.mediaAsset.update({
        where: { id: pending.id, status: MediaStatus.PENDING },
        data: { status: MediaStatus.READY },
        select: readyMediaSelect,
      });
      // BigInt cannot be serialized directly as JSON.
      return {
        ...asset,
        sizeBytes: asset.sizeBytes.toString(),
        originalSizeBytes: asset.originalSizeBytes?.toString() ?? null,
      };
    } catch {
      // The DB may have committed before losing the connection. Do not delete bytes.
      this.logger.warn(
        'Media finalize uncertain; reconcile media: ' + pending.id,
      );
      throw new ServiceUnavailableException('Chưa thể xác nhận ảnh đã tải lên');
    }
  }
}
