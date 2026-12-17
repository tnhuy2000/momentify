import { ProjectStatus } from '@prisma/client';
import {
  calculateProjectExpiration,
  effectiveProjectStatus,
  effectiveStatusFilter,
  hasReachedExpiration,
  PROJECT_LIFETIME_MS,
} from './project-expiration.util';

const now = new Date('2026-01-01T00:00:00Z');

describe('Project expiration policy', () => {
  it('adds exactly 90 UTC days without mutating the given date', () => {
    expect(calculateProjectExpiration(now).toISOString()).toBe(
      '2026-04-01T00:00:00.000Z',
    );
    expect(calculateProjectExpiration(now).getTime() - now.getTime()).toBe(
      PROJECT_LIFETIME_MS,
    );
    expect(now.toISOString()).toBe('2026-01-01T00:00:00.000Z');
  });

  it('expires at exact equality and treats null as legacy unlimited', () => {
    expect(hasReachedExpiration(now, now)).toBe(true);
    expect(hasReachedExpiration(new Date(now.getTime() + 1), now)).toBe(false);
    expect(hasReachedExpiration(null, now)).toBe(false);
  });

  it.each([ProjectStatus.PUBLISHED, ProjectStatus.UNPUBLISHED])(
    'computes effective expiry for %s',
    (status) => {
      expect(effectiveProjectStatus({ status, expiresAt: now }, now)).toBe(
        ProjectStatus.EXPIRED,
      );
      expect(effectiveProjectStatus({ status, expiresAt: null }, now)).toBe(
        status,
      );
    },
  );

  it('does not expire drafts and does not revive stored EXPIRED', () => {
    expect(
      effectiveProjectStatus(
        { status: ProjectStatus.DRAFT, expiresAt: null },
        now,
      ),
    ).toBe(ProjectStatus.DRAFT);
    expect(
      effectiveProjectStatus(
        {
          status: ProjectStatus.EXPIRED,
          expiresAt: calculateProjectExpiration(now),
        },
        now,
      ),
    ).toBe(ProjectStatus.EXPIRED);
  });

  it('filters published/expired consistently with pagination', () => {
    expect(effectiveStatusFilter(ProjectStatus.PUBLISHED, now)).toEqual({
      status: ProjectStatus.PUBLISHED,
      OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
    });
    expect(effectiveStatusFilter(ProjectStatus.EXPIRED, now)).toEqual({
      OR: [
        { status: ProjectStatus.EXPIRED },
        {
          status: { in: [ProjectStatus.PUBLISHED, ProjectStatus.UNPUBLISHED] },
          expiresAt: { lte: now },
        },
      ],
    });
  });
});
