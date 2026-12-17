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
  Matches,
} from 'class-validator';

import { Transform } from 'class-transformer';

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
  @IsString()
  @MinLength(2)
  @MaxLength(150)
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'Slug không hợp lệ',
  })
  slug?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxLength(2048)
  thumbnail?: string;

  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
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
