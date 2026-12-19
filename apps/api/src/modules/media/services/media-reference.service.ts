import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';

@Injectable()
export class MediaReferenceService {
  // Conservative evidence check only; references today are JSON/URLs.
  // Never interpret false as proof that physical deletion is safe.
  async hasKnownReference(
    tx: Prisma.TransactionClient,
    id: string,
    fileName: string,
  ): Promise<boolean> {
    // Exact substring matching is parameterized and handles JSON and URLs,
    // including encoded paths that retain UUID filenames. All owners/versions.
    // Call in a bounded transaction; no identifiers or SQL supplied by clients.
    const rows = await tx.$queryRaw<Array<{ inUse: boolean }>>`
      SELECT EXISTS (
        SELECT 1 FROM "project_media" WHERE "mediaId" = ${id}
        UNION ALL
        SELECT 1 FROM "theme_version_media" WHERE "mediaId" = ${id}
        UNION ALL
        SELECT 1 FROM "projects"
          WHERE strpos("data"::text, ${id}) > 0 OR strpos("data"::text, ${fileName}) > 0
        UNION ALL
        SELECT 1 FROM "theme_versions"
          WHERE strpos(concat_ws(' ', "schema"::text, "styles"::text, "thumbnail"), ${id}) > 0
             OR strpos(concat_ws(' ', "schema"::text, "styles"::text, "thumbnail"), ${fileName}) > 0
        UNION ALL
        SELECT 1 FROM "themes"
          WHERE strpos(concat_ws(' ', "thumbnail", "previewUrl"), ${id}) > 0
             OR strpos(concat_ws(' ', "thumbnail", "previewUrl"), ${fileName}) > 0
        UNION ALL
        SELECT 1 FROM "categories"
          WHERE strpos(coalesce("thumbnail", ''), ${id}) > 0 OR strpos(coalesce("thumbnail", ''), ${fileName}) > 0
        UNION ALL
        SELECT 1 FROM "users"
          WHERE strpos(coalesce("avatarUrl", ''), ${id}) > 0 OR strpos(coalesce("avatarUrl", ''), ${fileName}) > 0
        UNION ALL
        SELECT 1 FROM "site_settings"
          WHERE strpos("value"::text, ${id}) > 0 OR strpos("value"::text, ${fileName}) > 0
      ) AS "inUse"
    `;
    if (typeof rows[0]?.inUse !== 'boolean')
      throw new Error('Reference scan returned an invalid result');
    return rows[0].inUse;
  }
}
