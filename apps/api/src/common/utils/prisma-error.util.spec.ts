import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';

import {
  handlePrismaError,
  isPrismaErrorCode,
  isPrismaTransactionConflict,
} from './prisma-error.util';

function createPrismaError(code: string): Prisma.PrismaClientKnownRequestError {
  return new Prisma.PrismaClientKnownRequestError('Test Prisma error', {
    code,
    clientVersion: '6.0.0',
  });
}

describe('Prisma Error Utility', () => {
  describe('isPrismaErrorCode', () => {
    it('detects the correct error code', () => {
      expect(isPrismaErrorCode(createPrismaError('P2002'), 'P2002')).toBe(true);
    });

    it('rejects a different error code', () => {
      expect(isPrismaErrorCode(createPrismaError('P2002'), 'P2034')).toBe(
        false,
      );
    });

    it('rejects ordinary errors', () => {
      expect(isPrismaErrorCode(new Error('Unknown error'), 'P2002')).toBe(
        false,
      );
    });

    it('rejects null values', () => {
      expect(isPrismaErrorCode(null, 'P2002')).toBe(false);
    });
  });

  describe('isPrismaTransactionConflict', () => {
    it('detects P2034', () => {
      expect(isPrismaTransactionConflict(createPrismaError('P2034'))).toBe(
        true,
      );
    });

    it('does not treat P2002 as P2034', () => {
      expect(isPrismaTransactionConflict(createPrismaError('P2002'))).toBe(
        false,
      );
    });
  });

  describe('handlePrismaError', () => {
    it.each(['P2002', 'P2003', 'P2004', 'P2034'])(
      'maps %s to ConflictException',
      (code) => {
        expect(() => handlePrismaError(createPrismaError(code))).toThrow(
          ConflictException,
        );
      },
    );

    it('maps P2025 to NotFoundException', () => {
      expect(() => handlePrismaError(createPrismaError('P2025'))).toThrow(
        NotFoundException,
      );
    });

    it('supports custom duplicate messages', () => {
      expect(() =>
        handlePrismaError(createPrismaError('P2002'), {
          duplicate: 'Slug của theme đã tồn tại',
        }),
      ).toThrow('Slug của theme đã tồn tại');
    });

    it('supports custom conflict messages', () => {
      expect(() =>
        handlePrismaError(createPrismaError('P2034'), {
          transactionConflict: 'Theme vừa được cập nhật',
        }),
      ).toThrow('Theme vừa được cập nhật');
    });

    it('preserves existing HTTP exceptions', () => {
      const error = new BadRequestException('Dữ liệu không hợp lệ');

      expect(() => handlePrismaError(error)).toThrow(error);
    });

    it('preserves unknown errors', () => {
      const error = new Error('Unknown error');

      expect(() => handlePrismaError(error)).toThrow(error);
    });

    it('preserves unhandled Prisma errors', () => {
      const error = createPrismaError('P2024');

      expect(() => handlePrismaError(error)).toThrow(error);
    });
  });
});
