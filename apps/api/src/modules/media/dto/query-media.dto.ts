import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { MediaStatus } from '@prisma/client';
import {
  MEDIA_LIST_MAX_LIMIT,
  MEDIA_LIST_MAX_PAGE,
  MEDIA_LIST_PAGE_SIZE,
} from '../constants/media-management.constants';

export enum MediaLibraryState {
  ACTIVE = 'active',
  ARCHIVED = 'archived',
  ALL = 'all',
}

export class QueryMediaDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MEDIA_LIST_MAX_PAGE)
  page = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MEDIA_LIST_MAX_LIMIT)
  limit = MEDIA_LIST_PAGE_SIZE;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @IsOptional()
  @IsEnum(MediaLibraryState)
  library?: MediaLibraryState;
}

export class QueryAdminMediaDto extends QueryMediaDto {
  @IsOptional()
  @IsString()
  @Matches(/^[a-zA-Z0-9_-]{1,128}$/)
  userId?: string;

  @IsOptional()
  @IsEnum(MediaStatus)
  status?: MediaStatus;
}
