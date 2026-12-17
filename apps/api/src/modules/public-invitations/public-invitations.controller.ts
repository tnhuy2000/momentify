import { Controller, Get, Header, Param } from '@nestjs/common';
import { PublicInvitationsService } from './public-invitations.service';
import { InvitationMetadataService } from './invitation-metadata.service';

@Controller('public/invitations')
export class PublicInvitationsController {
  constructor(
    private readonly publicInvitationsService: PublicInvitationsService,
    private readonly invitationMetadataService: InvitationMetadataService,
  ) {}

  // If your app uses a global JWT guard, add the EXISTING @Public() decorator
  // that it recognizes on this method (see README). Never disable global guards.
  @Get(':slug')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  findBySlug(@Param('slug') slug: string) {
    return this.publicInvitationsService.findBySlug(slug);
  }

  @Get(':slug/render')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  getRenderBySlug(@Param('slug') slug: string) {
    return this.publicInvitationsService.getRenderBySlug(slug);
  }

  @Get(':slug/metadata')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  getMetadata(@Param('slug') slug: string) {
    return this.invitationMetadataService.getBySlug(slug);
  }
}
