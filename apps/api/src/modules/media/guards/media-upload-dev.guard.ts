import { Injectable, NotFoundException } from '@nestjs/common';
import type { CanActivate } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class MediaUploadDevGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(): boolean {
    // Fail closed, including missing NODE_ENV. Do not expose staged raw upload in prod.
    const environment = this.config.get<string>('NODE_ENV');
    if (
      (environment !== 'development' && environment !== 'test') ||
      this.config.get<string>('MEDIA_UPLOAD_ENABLED') !== 'true'
    ) {
      throw new NotFoundException();
    }
    return true;
  }
}
