import { Prisma, ProjectStatus } from '@prisma/client';

export const PROJECT_LIFETIME_DAYS = 90;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const PROJECT_LIFETIME_MS = PROJECT_LIFETIME_DAYS * DAY_MS;

type LifecycleState = { status: ProjectStatus; expiresAt: Date | null };

export function calculateProjectExpiration(start: Date): Date {
  return new Date(start.getTime() + PROJECT_LIFETIME_MS);
}

/** Legacy expiresAt=null stays non-expiring until the explicit backfill. */
export function hasReachedExpiration(
  expiresAt: Date | null,
  now: Date,
): boolean {
  return expiresAt !== null && expiresAt.getTime() <= now.getTime();
}

export function effectiveProjectStatus(
  project: LifecycleState,
  now: Date,
): ProjectStatus {
  if (
    (project.status === ProjectStatus.PUBLISHED ||
      project.status === ProjectStatus.UNPUBLISHED) &&
    hasReachedExpiration(project.expiresAt, now)
  ) {
    return ProjectStatus.EXPIRED;
  }
  return project.status;
}

export function withEffectiveProjectStatus<T extends LifecycleState>(
  project: T,
  now: Date,
): T {
  return { ...project, status: effectiveProjectStatus(project, now) };
}

export function dueProjectFilter(now: Date): Prisma.ProjectWhereInput {
  return {
    status: { in: [ProjectStatus.PUBLISHED, ProjectStatus.UNPUBLISHED] },
    expiresAt: { lte: now },
  };
}

export function activeWindowFilter(now: Date): Prisma.ProjectWhereInput {
  return { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] };
}

/** Filter by effective status before pagination and counting. */
export function effectiveStatusFilter(
  status: ProjectStatus,
  now: Date,
): Prisma.ProjectWhereInput {
  if (status === ProjectStatus.EXPIRED) {
    return { OR: [{ status: ProjectStatus.EXPIRED }, dueProjectFilter(now)] };
  }
  if (
    status === ProjectStatus.PUBLISHED ||
    status === ProjectStatus.UNPUBLISHED
  ) {
    return { status, ...activeWindowFilter(now) };
  }
  return { status };
}
