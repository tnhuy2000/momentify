import { ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export interface PrismaErrorMessages {
  duplicate?: string;
  notFound?: string;
  foreignKey?: string;
  transactionConflict?: string;
  constraintViolation?: string;
}

const DEFAULT_MESSAGES: Required<PrismaErrorMessages> = {
  duplicate: 'Dữ liệu đã tồn tại',
  notFound: 'Không tìm thấy dữ liệu',
  foreignKey: 'Dữ liệu liên kết không hợp lệ',
  transactionConflict: 'Dữ liệu vừa được thay đổi, vui lòng thử lại',
  constraintViolation: 'Dữ liệu vi phạm ràng buộc toàn vẹn',
};

// ============================================================
// CHECK PRISMA ERROR CODE
// ============================================================

export function isPrismaErrorCode(error: unknown, code: string): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === code
  );
}

// ============================================================
// CHECK TRANSACTION CONFLICT
// ============================================================

export function isPrismaTransactionConflict(error: unknown): boolean {
  return isPrismaErrorCode(error, 'P2034');
}

// ============================================================
// HANDLE PRISMA ERROR
// ============================================================

export function handlePrismaError(
  error: unknown,
  messages: PrismaErrorMessages = {},
): never {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) {
    throw error;
  }

  switch (error.code) {
    // Unique constraint violation
    case 'P2002':
      throw new ConflictException(
        messages.duplicate ?? DEFAULT_MESSAGES.duplicate,
      );

    // Foreign key constraint violation
    case 'P2003':
      throw new ConflictException(
        messages.foreignKey ?? DEFAULT_MESSAGES.foreignKey,
      );

    // Database constraint violation
    case 'P2004':
      throw new ConflictException(
        messages.constraintViolation ?? DEFAULT_MESSAGES.constraintViolation,
      );

    // Record not found
    case 'P2025':
      throw new NotFoundException(
        messages.notFound ?? DEFAULT_MESSAGES.notFound,
      );

    // Transaction write conflict or deadlock
    case 'P2034':
      throw new ConflictException(
        messages.transactionConflict ?? DEFAULT_MESSAGES.transactionConflict,
      );

    default:
      throw error;
  }
}
