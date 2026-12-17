import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma, ProjectStatus } from '@prisma/client';
import { PrismaService } from '../../database/prisma.service';
import { isStoredProjectSlug } from '../projects/utils/project-slug.util';
import {
  activeWindowFilter,
  hasReachedExpiration,
} from '../projects/utils/project-expiration.util';
import { publicInvitationSelect } from './constants/public-invitation-select.constant';

import { publicInvitationRenderSelect } from './constants/public-invitation-render-select.constant';
import { buildInvitationRenderData } from './utils/invitation-render.util';
import type { InvitationRenderData } from './utils/invitation-render.util';

type AvailabilityRow = Prisma.ProjectGetPayload<{
  select: typeof publicInvitationSelect;
}>;

export type PublicInvitationAvailability = {
  slug: string;
  available: true;
  themeVersion: { version: number };
};

@Injectable()
export class PublicInvitationsService {
  constructor(private readonly prisma: PrismaService) {}

  private unavailable(): never {
    // Do not distinguish drafts, unpublished, expired and unknown links.
    throw new NotFoundException('Thiệp không tồn tại hoặc không khả dụng');
  }

  private availableWhere(slug: string, now: Date): Prisma.ProjectWhereInput {
    if (!isStoredProjectSlug(slug)) return this.unavailable();
    return {
      slug,
      status: ProjectStatus.PUBLISHED,
      publishedAt: { not: null },
      ...activeWindowFilter(now),
      themeVersion: { is: { isPublished: true } },
    };
  }

  private isAvailable(project: AvailabilityRow | null, slug: string): boolean {
    return (
      !!project &&
      project.slug === slug &&
      project.status === ProjectStatus.PUBLISHED &&
      project.publishedAt !== null &&
      !hasReachedExpiration(project.expiresAt, new Date()) &&
      !!project.themeVersion &&
      project.themeVersion.id === project.themeVersionId &&
      project.themeVersion.themeId === project.themeId &&
      project.themeVersion.isPublished
    );
  }

  async findBySlug(rawSlug: string): Promise<PublicInvitationAvailability> {
    const project = await this.prisma.project.findFirst({
      where: this.availableWhere(rawSlug, new Date()),
      select: publicInvitationSelect,
    });
    if (!project || !this.isAvailable(project, rawSlug))
      return this.unavailable();

    return {
      slug: rawSlug,
      available: true,
      themeVersion: { version: project.themeVersion.version },
    };
  }

  async getRenderBySlug(
    rawSlug: string,
  ): Promise<PublicInvitationAvailability & InvitationRenderData> {
    const project = await this.prisma.project.findFirst({
      where: this.availableWhere(rawSlug, new Date()),
      select: publicInvitationRenderSelect,
    });
    if (!project || !this.isAvailable(project, rawSlug))
      return this.unavailable();

    let render: InvitationRenderData;
    try {
      render = buildInvitationRenderData(
        project.themeVersion.schema,
        project.themeVersion.styles,
        project.data,
      );
    } catch (error) {
      // Malformed persisted data is not a public input error.
      if (error instanceof BadRequestException) return this.unavailable();
      throw error;
    }
    // Expiry may have elapsed while validating the bounded JSON.
    if (!this.isAvailable(project, rawSlug)) return this.unavailable();

    return {
      slug: rawSlug,
      available: true,
      themeVersion: { version: project.themeVersion.version },
      ...render,
    };
  }
}
