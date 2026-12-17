import { IsOptional, IsEnum } from 'class-validator';

import { ThemeStatus } from '@prisma/client';

import { QueryThemesDto } from './query-theme.dto';

export class QueryAdminThemesDto extends QueryThemesDto {
  @IsOptional()
  @IsEnum(ThemeStatus)
  status?: ThemeStatus;
}
