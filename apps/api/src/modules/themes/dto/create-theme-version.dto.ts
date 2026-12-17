import {
  IsString,
  IsOptional,
  IsObject,
  IsUrl,
  IsDefined,
  MaxLength,
} from 'class-validator';

export class CreateThemeVersionDto {
  @IsOptional()
  @IsString()
  @MaxLength(150)
  name?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @IsOptional()
  @IsUrl({
    protocols: ['http', 'https'],
    require_protocol: true,
  })
  @MaxLength(2048)
  thumbnail?: string | null;

  @IsDefined()
  @IsObject()
  schema!: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  styles?: Record<string, unknown> | null;
}
