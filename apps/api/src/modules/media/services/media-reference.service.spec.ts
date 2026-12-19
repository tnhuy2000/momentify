import type { Prisma } from '@prisma/client';
import { MediaReferenceService } from './media-reference.service';

describe('MediaReferenceService (parameterized heuristic only)', () => {
  it('checks all known content tables with parameters', async () => {
    let sql = '';
    let args: unknown[] = [];
    const tx = {
      $queryRaw: async (
        template: TemplateStringsArray,
        ...values: unknown[]
      ) => {
        sql = template.join('?');
        args = values;
        return [{ inUse: true }];
      },
    } as unknown as Prisma.TransactionClient;
    const id = 'fixture-id';
    const name = 'fixture.webp';
    expect(
      await new MediaReferenceService().hasKnownReference(tx, id, name),
    ).toBe(true);
    for (const table of [
      'project_media',
      'theme_version_media',
      'projects',
      'theme_versions',
      'themes',
      'categories',
      'users',
      'site_settings',
    ]) {
      expect(sql).toContain('"' + table + '"');
    }
    expect(sql).not.toContain(id);
    expect(sql).not.toContain(name);
    expect(args).toEqual([
      id,
      id,
      ...Array.from({ length: 6 }, () => [id, name]).flat(),
    ]);
  });
  it('fails closed if scan response is unexpected', async () => {
    const tx = {
      $queryRaw: async () => [],
    } as unknown as Prisma.TransactionClient;
    await expect(
      new MediaReferenceService().hasKnownReference(tx, 'id', 'file.webp'),
    ).rejects.toThrow();
  });
});
