import { PartialType } from '@nestjs/mapped-types';

import { CreateThemeVersionDto } from './create-theme-version.dto';

export class UpdateThemeVersionDto extends PartialType(CreateThemeVersionDto, {
  skipNullProperties: false,
}) {}
