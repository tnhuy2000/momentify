import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import type {
  CallHandler,
  ExecutionContext,
  NestInterceptor,
} from '@nestjs/common';
import { defer, lastValueFrom } from 'rxjs';
import type { Observable } from 'rxjs';
import { MEDIA_MAX_CONCURRENT_UPLOADS } from '../constants/media-upload.constants';

@Injectable()
export class MediaUploadLimitInterceptor implements NestInterceptor {
  private active = 0;

  intercept(
    _context: ExecutionContext,
    next: CallHandler,
  ): Observable<unknown> {
    // This interceptor must run BEFORE FileInterceptor. Singleton per API process.
    return defer(async () => {
      if (this.active >= MEDIA_MAX_CONCURRENT_UPLOADS) {
        throw new HttpException(
          'Hệ thống đang xử lý ảnh, vui lòng thử lại',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      this.active++;
      try {
        // Ordinary HTTP upload is finite, not a streaming response.
        // Keep holding the slot if the outer subscriber disconnects while
        // Multer/Sharp/storage are still working.
        return await lastValueFrom(next.handle());
      } finally {
        this.active--;
      }
    });
  }
}
