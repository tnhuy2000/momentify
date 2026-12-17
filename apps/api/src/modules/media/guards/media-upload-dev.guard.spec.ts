import { NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { MediaUploadDevGuard } from './media-upload-dev.guard';

describe('MediaUploadDevGuard', () => {
  const guard = (env?: string, enabled?: string) =>
    new MediaUploadDevGuard({
      get: (key: string) =>
        (
          ({ NODE_ENV: env, MEDIA_UPLOAD_ENABLED: enabled }) as Record<
            string,
            unknown
          >
        )[key],
    } as unknown as ConfigService);

  it('allows explicitly enabled development and test', () => {
    expect(guard('development', 'true').canActivate()).toBe(true);
    expect(guard('test', 'true').canActivate()).toBe(true);
  });
  it.each([
    ['production', 'true'],
    ['development', 'false'],
    ['development', undefined],
    [undefined, 'true'],
    ['staging', 'true'],
  ])('fails closed (%s, %s)', (env, enabled) => {
    expect(() => guard(env, enabled).canActivate()).toThrow(NotFoundException);
  });
});
