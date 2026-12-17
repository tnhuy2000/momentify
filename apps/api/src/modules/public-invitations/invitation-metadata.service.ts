import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { buildProjectPublicUrl } from '../projects/utils/project-slug.util';
import { PublicInvitationsService } from './public-invitations.service';
import {
  buildInvitationMetadata,
  parseSocialPreviewOptions,
} from './utils/invitation-metadata.util';
import type { InvitationMetadata } from './utils/invitation-metadata.util';

@Injectable()
export class InvitationMetadataService {
  constructor(
    private readonly publicInvitations: PublicInvitationsService,
    private readonly config: ConfigService,
  ) {}

  async getBySlug(slug: string): Promise<InvitationMetadata> {
    // Reuse the public gate and pinned version. Do not fall back to raw project data.
    const render = await this.publicInvitations.getRenderBySlug(slug);
    const canonicalUrl = buildProjectPublicUrl(
      this.config.get<string>('PUBLIC_INVITATION_ORIGIN'),
      render.slug,
      this.config.get<string>('NODE_ENV'),
    );
    const options = parseSocialPreviewOptions(
      this.config.get<string>('PUBLIC_INVITATION_SOCIAL_PREVIEW_MODE'),
      this.config.get<string>('PUBLIC_INVITATION_OG_IMAGE_ORIGINS'),
      this.config.get<string>('PUBLIC_INVITATION_DEFAULT_OG_IMAGE_URL'),
    );
    return buildInvitationMetadata(render.slug, canonicalUrl, render, options);
  }
}
