import {
  ConflictException,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import type { PrismaService } from '../../../database/prisma.service';
import { assertActorId } from './media-management.util';

// Always acquire this lock FIRST in all owner media write transactions.
// READ COMMITTED ensures the aggregate after waiting sees previous commits.
export async function lockActiveMediaOwner(
  tx: Prisma.TransactionClient,
  userId: string,
) {
  assertActorId(userId);
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "users" WHERE "id" = ${userId} AND "status" = 'ACTIVE' FOR UPDATE
  `;
  if (rows.length !== 1 || rows[0].id !== userId)
    throw new UnauthorizedException();
}

export async function mediaOwnerTransaction<T>(
  prisma: PrismaService,
  userId: string,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  try {
    return await prisma.$transaction(
      async (tx) => {
        await lockActiveMediaOwner(tx, userId);
        return work(tx);
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
        maxWait: 2000,
        timeout: 6000,
      },
    );
  } catch (error) {
    const code = (error as { code?: string } | null)?.code;
    if (code === 'P2034')
      throw new ConflictException(
        'Dữ liệu media đã thay đổi, vui lòng thử lại',
      );
    if (code === 'P2028')
      throw new ServiceUnavailableException(
        'Hệ thống đang xử lý media, vui lòng thử lại',
      );
    throw error;
  }
}
