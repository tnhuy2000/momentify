import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import { AdminMediaCleanupController } from './admin-media-cleanup.controller';
import { AdminMediaController } from './admin-media.controller';
import { MediaManagementController } from './media-management.controller';
import { MediaQuotaController } from './media-quota.controller';
import { MediaController } from './media.controller';
import { ProjectMediaController } from './project-media.controller';
import { MediaUploadDevGuard } from '../guards/media-upload-dev.guard';
import { MediaUploadLimitInterceptor } from '../interceptors/media-upload-limit.interceptor';

// Check controller metadata without starting HTTP, Prisma, or connecting to R2.
// If the application uses an explicit JwtAuthGuard, import that exact class
// and use it here instead of AuthGuard('jwt').
const jwtGuard = AuthGuard('jwt');
const contracts = [
  {
    controller: MediaController,
    base: 'media',
    routes: [['upload', 'upload', RequestMethod.POST]],
  },
  {
    controller: MediaManagementController,
    base: 'media',
    routes: [
      ['list', '/', RequestMethod.GET],
      ['preview', ':id/preview', RequestMethod.GET],
      ['detail', ':id', RequestMethod.GET],
      ['archive', ':id', RequestMethod.DELETE],
      ['restore', ':id/restore', RequestMethod.PATCH],
    ],
  },
  {
    controller: MediaQuotaController,
    base: 'media-quota',
    routes: [['usage', '/', RequestMethod.GET]],
  },
  {
    controller: ProjectMediaController,
    base: 'projects/:projectId/media',
    routes: [
      ['list', '/', RequestMethod.GET],
      ['replace', '/', RequestMethod.PUT],
    ],
  },
  {
    controller: AdminMediaController,
    base: 'admin/media',
    routes: [
      ['list', '/', RequestMethod.GET],
      ['detail', ':id', RequestMethod.GET],
    ],
  },
  {
    controller: AdminMediaCleanupController,
    base: 'admin/media-cleanup',
    routes: [
      ['candidates', 'candidates', RequestMethod.GET],
      ['inspect', ':id', RequestMethod.GET],
    ],
  },
] as const;

describe('Media controller security and route contract', () => {
  for (const { controller, base, routes } of contracts) {
    describe(controller.name, () => {
      const proto = controller.prototype as unknown as Record<string, object>;

      it('keeps the expected prefix and both controller guards', () => {
        expect(Reflect.getMetadata('path', controller)).toBe(base);
        const guards: unknown = Reflect.getMetadata('__guards__', controller);
        expect(guards).toEqual(
          expect.arrayContaining([MediaUploadDevGuard, jwtGuard]),
        );
      });

      it('exposes only the documented handlers (no unexpected write routes)', () => {
        const actual = Object.getOwnPropertyNames(proto).filter(
          (name) =>
            name !== 'constructor' &&
            Reflect.hasMetadata('method', proto[name]),
        );
        expect(actual.sort()).toEqual(routes.map(([name]) => name).sort());
      });

      for (const [name, path, method] of routes) {
        it(
          name + ' has the correct HTTP method, path and no-store header',
          () => {
            const handler = proto[name];
            expect(Reflect.getMetadata('method', handler)).toBe(method);
            expect(Reflect.getMetadata('path', handler)).toBe(path);
            const headers: Array<{ name: string; value: string }> =
              Reflect.getMetadata('__headers__', handler) ?? [];
            const cache = headers.filter(
              (h) => h.name.toLowerCase() === 'cache-control',
            );
            expect(cache).toHaveLength(1);
            expect(cache[0].value).toBe('private, no-store');
          },
        );
      }
    });
  }

  it('limits concurrent uploads before the multipart interceptor', () => {
    const interceptors: unknown[] =
      Reflect.getMetadata(
        '__interceptors__',
        MediaController.prototype.upload,
      ) ?? [];
    expect(interceptors[0]).toBe(MediaUploadLimitInterceptor);
    expect(interceptors.length).toBeGreaterThanOrEqual(2);
  });
});
