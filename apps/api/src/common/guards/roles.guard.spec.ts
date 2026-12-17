import { ForbiddenException } from '@nestjs/common';
import type { ExecutionContext } from '@nestjs/common';
import type { Reflector } from '@nestjs/core';
import { UserRole } from '@prisma/client';
import { RolesGuard } from './roles.guard';

describe('RolesGuard', () => {
  let guard: RolesGuard;
  let getAllAndOverride: jest.Mock;

  const handler = () => undefined;
  class Controller {}

  function contextFor(user?: { role: UserRole }) {
    const getRequest = jest.fn().mockReturnValue({ user });
    const context = {
      getHandler: () => handler,
      getClass: () => Controller,
      switchToHttp: () => ({ getRequest }),
    } as unknown as ExecutionContext;
    return { context, getRequest };
  }

  beforeEach(() => {
    getAllAndOverride = jest.fn();
    guard = new RolesGuard({ getAllAndOverride } as unknown as Reflector);
  });

  it('allows routes with no roles metadata', async () => {
    const { context } = contextFor();
    getAllAndOverride.mockReturnValue(undefined);
    expect(await guard.canActivate(context)).toBe(true);
    expect(getAllAndOverride).toHaveBeenCalledWith(expect.anything(), [handler, Controller]);
  });

  it('allows empty required roles', async () => {
    getAllAndOverride.mockReturnValue([]);
    expect(await guard.canActivate(contextFor().context)).toBe(true);
  });

  it.each([UserRole.ADMIN, UserRole.SUPER_ADMIN])(
    'allows explicitly authorized role %s',
    async (role) => {
      getAllAndOverride.mockReturnValue([UserRole.ADMIN, UserRole.SUPER_ADMIN]);
      expect(await guard.canActivate(contextFor({ role }).context)).toBe(true);
    },
  );

  it.each([UserRole.CUSTOMER, UserRole.SUPPORT, UserRole.ORDER_MANAGER])(
    'denies unauthorized role %s',
    async (role) => {
      getAllAndOverride.mockReturnValue([UserRole.ADMIN, UserRole.SUPER_ADMIN]);
      await expect(async () => guard.canActivate(contextFor({ role }).context)).rejects.toBeInstanceOf(ForbiddenException);
    },
  );

  it('denies missing user on a restricted route', async () => {
    getAllAndOverride.mockReturnValue([UserRole.ADMIN]);
    await expect(async () => guard.canActivate(contextFor().context)).rejects.toBeInstanceOf(ForbiddenException);
  });
});
