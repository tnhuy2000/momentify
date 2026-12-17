import {
  IsString,
  IsOptional,
  IsObject,
  IsUrl,
  IsNotEmpty,
  MaxLength,
} from 'class-validator';

export class CreateThemeVersionDto {
  @IsOptional()
  @IsString()
  @MaxLength(150)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @IsOptional()
  @IsUrl({ protocols: ['http', 'https'], require_protocol: true })
  @MaxLength(2048)
  thumbnail?: string;

  @IsNotEmpty()
  @IsObject()
  schema!: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  styles?: Record<string, unknown>;
}
