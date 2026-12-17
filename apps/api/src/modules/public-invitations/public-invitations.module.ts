import { Module, MiddlewareConsumer } from '@nestjs/common';

import type { NestModule } from '@nestjs/common';

import { PublicInvitationsController } from './public-invitations.controller';

import { PublicInvitationsService } from './public-invitations.service';

import { InvitationMetadataService } from './invitation-metadata.service';

import { PublicInvitationHeadersMiddleware } from './middleware/public-invitation-headers.middleware';

@Module({
  controllers: [PublicInvitationsController],

  providers: [PublicInvitationsService, InvitationMetadataService],

  exports: [PublicInvitationsService],
})
export class PublicInvitationsModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer
      .apply(PublicInvitationHeadersMiddleware)
      .forRoutes(PublicInvitationsController);
  }
}
