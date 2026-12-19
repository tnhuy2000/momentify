import {
  BadRequestException,
  ConflictException,
  UnauthorizedException,
} from '@nestjs/common';
import { MediaLibraryState } from '../dto/query-media.dto';
import type { QueryMediaDto } from '../dto/query-media.dto';
import {
  assertActorId,
  assertMediaId,
  assertOptimizedKey,
  parseMediaQuery,
  serializeMedia,
} from './media-management.util';

describe('media management utils', () => {
  it('escapes SQL LIKE wildcard characters', () => {
    const result = parseMediaQuery({ search: 'a%_b\\c' } as QueryMediaDto);
    expect(result.where.OR?.[0]?.originalName).toEqual({
      contains: 'a\\%\\_b\\\\c',
      mode: 'insensitive',
    });
  });
  it('limits query filters', () => {
    expect(() => parseMediaQuery({ page: 0 } as QueryMediaDto)).toThrow(
      BadRequestException,
    );
    expect(() => parseMediaQuery({ limit: 51 } as QueryMediaDto)).toThrow(
      BadRequestException,
    );
    expect(() =>
      parseMediaQuery({ library: 'invalid' } as unknown as QueryMediaDto),
    ).toThrow(BadRequestException);
    expect(
      parseMediaQuery({ library: MediaLibraryState.ARCHIVED } as QueryMediaDto)
        .where.archivedAt,
    ).toEqual({ not: null });
  });
  it('rejects invalid ownership and asset ids', () => {
    expect(() => assertActorId(undefined)).toThrow(UnauthorizedException);
    expect(() => assertActorId('user\n')).toThrow(UnauthorizedException);
    expect(() => assertMediaId('../file')).toThrow(BadRequestException);
  });
  it('rejects inconsistent storage keys', () => {
    expect(() =>
      assertOptimizedKey({
        userId: 'a',
        storageKey: 'users/b/images/a.webp',
        fileName: 'a.webp',
      }),
    ).toThrow(ConflictException);
  });
  it('serializes nullable originals', () => {
    expect(serializeMedia({ sizeBytes: 5n, originalSizeBytes: null })).toEqual({
      sizeBytes: '5',
      originalSizeBytes: null,
    });
  });
});
