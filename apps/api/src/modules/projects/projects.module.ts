import { Module } from '@nestjs/common';
import { ProjectsController } from './projects.controller';
import { ProjectsService } from './projects.service';
import { ProjectPublicationService } from './project-publication.service';
import { ProjectSlugService } from './project-slug.service';
import { ProjectLifecycleService } from './project-lifecycle.service';
import { ProjectExpirationJob } from './project-expiration.job';

@Module({
  controllers: [ProjectsController],
  providers: [
    ProjectsService,
    ProjectPublicationService,
    ProjectSlugService,
    ProjectLifecycleService,
    ProjectExpirationJob,
  ],
  exports: [
    ProjectsService,
    ProjectPublicationService,
    ProjectSlugService,
    ProjectLifecycleService,
  ],
})
export class ProjectsModule {}
