import type { ExecutionContext } from '@nestjs/common';
import { lastValueFrom, of, Subject, throwError } from 'rxjs';
import { MediaUploadLimitInterceptor } from './media-upload-limit.interceptor';

const context = {} as ExecutionContext;

describe('MediaUploadLimitInterceptor', () => {
  it('rejects a concurrent request before invoking its downstream handler', async () => {
    const limiter = new MediaUploadLimitInterceptor();
    const work = new Subject<string>();
    const first = lastValueFrom(
      limiter.intercept(context, { handle: () => work }),
    );
    let invoked = false;
    await expect(
      lastValueFrom(
        limiter.intercept(context, {
          handle: () => {
            invoked = true;
            return of('second');
          },
        }),
      ),
    ).rejects.toMatchObject({ status: 429 });
    expect(invoked).toBe(false);
    work.next('done');
    work.complete();
    await expect(first).resolves.toBe('done');
    await expect(
      lastValueFrom(limiter.intercept(context, { handle: () => of('second') })),
    ).resolves.toBe('second');
  });

  it('releases the slot after downstream errors', async () => {
    const limiter = new MediaUploadLimitInterceptor();
    await expect(
      lastValueFrom(
        limiter.intercept(context, {
          handle: () => throwError(() => new Error('failed')),
        }),
      ),
    ).rejects.toThrow('failed');
    await expect(
      lastValueFrom(limiter.intercept(context, { handle: () => of('ok') })),
    ).resolves.toBe('ok');
  });

  it('keeps the slot until underlying work ends despite outer unsubscribe', async () => {
    const limiter = new MediaUploadLimitInterceptor();
    const work = new Subject<string>();
    const sub = limiter.intercept(context, { handle: () => work }).subscribe();
    sub.unsubscribe();
    await expect(
      lastValueFrom(limiter.intercept(context, { handle: () => of('next') })),
    ).rejects.toMatchObject({ status: 429 });
    work.next('done');
    work.complete();
    // Allow the awaiting promise in the interceptor to reach finally.
    await Promise.resolve();
    await expect(
      lastValueFrom(limiter.intercept(context, { handle: () => of('next') })),
    ).resolves.toBe('next');
  });
});
