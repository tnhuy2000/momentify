import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ProjectSlugDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  slug!: string;
}
