import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ProjectLifecycleService } from './project-lifecycle.service';

/** Optional in-process reconciliation. Correct access checks never depend on it. */
@Injectable()
export class ProjectExpirationJob
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ProjectExpirationJob.name);
  private timer?: ReturnType<typeof setInterval>;
  private running?: Promise<void>;

  constructor(
    private readonly lifecycle: ProjectLifecycleService,
    private readonly config: ConfigService,
  ) {}

  onApplicationBootstrap(): void {
    const enabled = this.config.get<string | boolean>(
      'PROJECT_EXPIRATION_SWEEP_ENABLED',
    );
    if ((enabled !== true && enabled !== 'true') || this.timer) return;
    this.timer = setInterval(() => this.tick(), 5 * 60 * 1000);
    this.timer.unref();
    this.tick();
  }

  private tick(): void {
    if (this.running) return;
    this.running = this.run().finally(() => {
      this.running = undefined;
    });
  }

  private async run(): Promise<void> {
    try {
      const count = await this.lifecycle.expireDueProjects();
      if (count > 0) this.logger.log(`Đồng bộ ${count} thiệp hết hạn`);
    } catch {
      // Do not leak connection strings or request data. Retry on next tick.
      this.logger.error(
        'Không thể đồng bộ thiệp hết hạn; sẽ thử lại ở chu kỳ sau',
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    await this.running;
  }
}
