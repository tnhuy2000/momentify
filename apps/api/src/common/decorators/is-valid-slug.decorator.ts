
import {
  registerDecorator,
  ValidationOptions,
} from 'class-validator';

import { isValidSlug } from '../utils/slug.util';

export function IsValidSlug(
  validationOptions?: ValidationOptions,
): PropertyDecorator {
  return (
    object: object,
    propertyKey: string | symbol,
  ) => {
    registerDecorator({
      name: 'isValidSlug',
      target: object.constructor,
      propertyName: String(propertyKey),
      options: validationOptions,
      validator: {
        validate(value: unknown): boolean {
          return isValidSlug(value);
        },

        defaultMessage(): string {
          return 'Slug không hợp lệ hoặc thuộc danh sách dành riêng';
        },
      },
    });
  };
}
