import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DatabaseModule } from '../database/database.module';
import { StorageModule } from '../modules/media/storage/storage.module';
import { MediaCleanupService } from '../modules/media/services/media-cleanup.service';
import { MediaReferenceService } from '../modules/media/services/media-reference.service';

// Do not boot AppModule, HTTP listeners, or background jobs.
@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: '.env' }),
    DatabaseModule,
    StorageModule,
  ],
  providers: [MediaCleanupService, MediaReferenceService],
})
class MediaCleanupCliModule {}

async function main() {
  const [mode, id, ...flags] = process.argv.slice(2);
  const apply = mode === '--apply';
  const inspect = mode === '--inspect';
  if (
    !id ||
    (!apply && !inspect) ||
    (inspect && flags.length !== 0) ||
    (apply &&
      (flags.length !== 2 ||
        !flags.includes('--confirm-offline') ||
        !flags.includes('--confirm-backup')))
  ) {
    console.error(
      'Usage: --inspect ID OR --apply ID --confirm-offline --confirm-backup',
    );
    process.exitCode = 1;
    return;
  }
  const app = await NestFactory.createApplicationContext(
    MediaCleanupCliModule,
    { logger: ['error', 'warn'], abortOnError: false },
  );
  try {
    const service = app.get(MediaCleanupService);
    const result = apply
      ? await service.purgeOffline(id, true)
      : await service.inspect(id);
    console.log(JSON.stringify(result, null, 2));
  } finally {
    await app.close();
  }
}

main().catch((error: unknown) => {
  // Never dump raw Prisma or SDK exceptions/credentials into logs.
  const status = (error as { getStatus?: () => number } | null)?.getStatus?.();
  console.error(
    'Media cleanup stopped; inspect durable DB state. HTTP-style status:',
    status ?? 'unknown',
  );
  process.exitCode = 1;
});
