import { Controller, Get, Param } from '@nestjs/common';

import { PublicInvitationsService } from './public-invitations.service';
import { InvitationMetadataService } from './invitation-metadata.service';

@Controller('public/invitations')
export class PublicInvitationsController {
  constructor(
    private readonly publicInvitationsService: PublicInvitationsService,

    private readonly invitationMetadataService: InvitationMetadataService,
  ) {}

  @Get(':slug')
  findBySlug(@Param('slug') slug: string) {
    return this.publicInvitationsService.findBySlug(slug);
  }

  @Get(':slug/render')
  getRender(@Param('slug') slug: string) {
    return this.publicInvitationsService.getRenderBySlug(slug);
  }

  @Get(':slug/metadata')
  getMetadata(@Param('slug') slug: string) {
    return this.invitationMetadataService.getBySlug(slug);
  }
}
