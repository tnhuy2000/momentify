import { Module } from '@nestjs/common';
import { PublicInvitationsController } from './public-invitations.controller';
import { PublicInvitationsService } from './public-invitations.service';
import { InvitationMetadataService } from './invitation-metadata.service';

@Module({
  controllers: [PublicInvitationsController],
  providers: [PublicInvitationsService, InvitationMetadataService],
  exports: [PublicInvitationsService],
})
export class PublicInvitationsModule {}
