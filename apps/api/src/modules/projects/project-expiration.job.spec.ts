import type { ConfigService } from '@nestjs/config';
import type { ProjectLifecycleService } from './project-lifecycle.service';
import { ProjectExpirationJob } from './project-expiration.job';

describe('ProjectExpirationJob', () => {
  it('is disabled unless explicitly configured', async () => {
    const lifecycle = { expireDueProjects: jest.fn().mockResolvedValue(0) };
    const job = new ProjectExpirationJob(
      lifecycle as unknown as ProjectLifecycleService,
      { get: () => undefined } as unknown as ConfigService,
    );
    job.onApplicationBootstrap();
    await job.onModuleDestroy();
    expect(lifecycle.expireDueProjects).not.toHaveBeenCalled();
  });

  it('runs an initial sweep, avoids duplicate timers and stops on shutdown', async () => {
    const lifecycle = { expireDueProjects: jest.fn().mockResolvedValue(0) };
    const job = new ProjectExpirationJob(
      lifecycle as unknown as ProjectLifecycleService,
      { get: () => 'true' } as unknown as ConfigService,
    );
    try {
      job.onApplicationBootstrap();
      job.onApplicationBootstrap();
      expect(lifecycle.expireDueProjects).toHaveBeenCalledTimes(1);
    } finally {
      await job.onModuleDestroy();
    }
  });
});
