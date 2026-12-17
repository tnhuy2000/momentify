-- Optional one-time transition for legacy published/unpublished invitations.
-- Backup first, run against the intended database, and pause writes during rollout.
-- Existing customers receive a full 90-day grace period from this operation.
-- Already finite expiry values, drafts and EXPIRED records are untouched.
UPDATE "projects"
SET "expiresAt" = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC') + INTERVAL '2160 hours',
    "updatedAt" = (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')
WHERE "status" IN ('PUBLISHED', 'UNPUBLISHED')
  AND "publishedAt" IS NOT NULL
  AND "slug" IS NOT NULL
  AND "expiresAt" IS NULL;
