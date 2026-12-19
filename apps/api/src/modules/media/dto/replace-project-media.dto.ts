import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsString,
  Matches,
} from 'class-validator';
import { MEDIA_PROJECT_MAX_IMAGES } from '../constants/media-quota.constants';

export class ReplaceProjectMediaDto {
  @IsArray()
  @ArrayMaxSize(MEDIA_PROJECT_MAX_IMAGES)
  @ArrayUnique()
  @IsString({ each: true })
  @Matches(/^[a-zA-Z0-9_-]{1,128}$/, { each: true })
  mediaIds!: string[];
}
