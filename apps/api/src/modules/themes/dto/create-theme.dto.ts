import { Transform } from 'class-transformer';

import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsInt,
  IsUrl,
  Min,
  Max,
  MinLength,
  MaxLength,
} from 'class-validator';

import { IsValidSlug } from '../../../common/decorators/is-valid-slug.decorator';

export class CreateThemeDto {
  @IsString()
  @IsNotEmpty()
  categoryId!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  name!: string;

  @IsOptional()
  @IsValidSlug()
  slug?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @IsOptional()
  @IsUrl({
    protocols: ['http', 'https'],
    require_protocol: true,
  })
  @MaxLength(2048)
  thumbnail?: string;

  @IsOptional()
  @IsUrl({
    protocols: ['http', 'https'],
    require_protocol: true,
  })
  @MaxLength(2048)
  previewUrl?: string;

  @IsInt()
  @Min(0)
  @Max(2147483647)
  price!: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2147483647)
  compareAtPrice?: number;
}
