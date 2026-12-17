
import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';

import { JwtService } from '@nestjs/jwt';
import { Prisma, UserRole, UserStatus } from '@prisma/client';

import * as bcrypt from 'bcrypt';
import { createHash, randomBytes } from 'crypto';

import { PrismaService } from '../../database/prisma.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';

@Injectable()
export class AuthService {
  private readonly refreshTokenExpiresIn =
    7 * 24 * 60 * 60 * 1000;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
  ) {}

  private hashToken(token: string): string {
    return createHash('sha256')
      .update(token)
      .digest('hex');
  }

  private generateRefreshToken(): string {
    return randomBytes(48).toString('hex');
  }

  private async generateAccessToken(user: {
    id: string;
    email: string;
    role: UserRole;
  }): Promise<string> {
    return this.jwtService.signAsync({
      sub: user.id,
      email: user.email,
      role: user.role,
    });
  }

  /**
   * Create a new login session.
   */
  private async createSession(user: {
    id: string;
    email: string;
    role: UserRole;
  }) {
    const accessToken = await this.generateAccessToken(user);
    const refreshToken = this.generateRefreshToken();

    await this.prisma.refreshToken.create({
      data: {
        tokenHash: this.hashToken(refreshToken),
        userId: user.id,
        expiresAt: new Date(
          Date.now() + this.refreshTokenExpiresIn,
        ),
      },
    });

    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: 900,
    };
  }

  /**
   * Register
   */
  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();

    const existingUser = await this.prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      throw new ConflictException('Email already exists');
    }

    const passwordHash = await bcrypt.hash(dto.password, 12);

    try {
      const user = await this.prisma.user.create({
        data: {
          email,
          passwordHash,
          fullName: dto.fullName.trim(),
          role: UserRole.CUSTOMER,
          status: UserStatus.ACTIVE,
        },
        select: {
          id: true,
          email: true,
          fullName: true,
          role: true,
        },
      });

      const tokens = await this.createSession(user);

      return {
        user,
        ...tokens,
      };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Email already exists');
      }

      throw error;
    }
  }

  /**
   * Login
   */
  async login(dto: LoginDto) {
    const email = dto.email.trim().toLowerCase();

    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const isPasswordValid = await bcrypt.compare(
      dto.password,
      user.passwordHash,
    );

    if (!isPasswordValid) {
      throw new UnauthorizedException('Invalid credentials');
    }

    const tokens = await this.createSession(user);

    return {
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
      },
      ...tokens,
    };
  }

  /**
   * Refresh Token Rotation
   */
  async refresh(refreshToken: string) {
    if (
      !refreshToken ||
      !/^[a-f0-9]{96}$/i.test(refreshToken)
    ) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const tokenHash = this.hashToken(refreshToken);

    const storedToken = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            role: true,
            status: true,
          },
        },
      },
    });

    if (!storedToken) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const now = new Date();

    // A previously revoked token is being reused.
    // Revoke all active sessions for this user.
    if (storedToken.revokedAt) {
      await this.prisma.refreshToken.updateMany({
        where: {
          userId: storedToken.userId,
          revokedAt: null,
        },
        data: {
          revokedAt: now,
        },
      });

      throw new UnauthorizedException(
        'Refresh token reuse detected. Please sign in again.',
      );
    }

    if (storedToken.expiresAt <= now) {
      await this.prisma.refreshToken.updateMany({
        where: {
          id: storedToken.id,
          revokedAt: null,
        },
        data: {
          revokedAt: now,
        },
      });

      throw new UnauthorizedException('Refresh token expired');
    }

    if (storedToken.user.status !== UserStatus.ACTIVE) {
      await this.revokeAllSessions(storedToken.userId);

      throw new UnauthorizedException('Account is unavailable');
    }

    const newRefreshToken = this.generateRefreshToken();
    const newTokenHash = this.hashToken(newRefreshToken);

    // Atomic rotation: only one request can consume the old token.
    const rotationResult = await this.prisma.$transaction(
      async (tx) => {
        const revoked = await tx.refreshToken.updateMany({
          where: {
            id: storedToken.id,
            revokedAt: null,
            expiresAt: {
              gt: now,
            },
          },
          data: {
            revokedAt: now,
          },
        });

        if (revoked.count !== 1) {
          return false;
        }

        await tx.refreshToken.create({
          data: {
            tokenHash: newTokenHash,
            userId: storedToken.userId,
            expiresAt: new Date(
              Date.now() + this.refreshTokenExpiresIn,
            ),
          },
        });

        return true;
      },
    );

    if (!rotationResult) {
      throw new UnauthorizedException(
        'Refresh token has already been used',
      );
    }

    const accessToken = await this.generateAccessToken({
      id: storedToken.user.id,
      email: storedToken.user.email,
      role: storedToken.user.role,
    });

    return {
      user: {
        id: storedToken.user.id,
        email: storedToken.user.email,
        fullName: storedToken.user.fullName,
        role: storedToken.user.role,
      },
      accessToken,
      refreshToken: newRefreshToken,
      tokenType: 'Bearer',
      expiresIn: 900,
    };
  }

  /**
   * Logout current session.
   */
  async logout(refreshToken?: string) {
    if (refreshToken && /^[a-f0-9]{96}$/i.test(refreshToken)) {
      await this.prisma.refreshToken.updateMany({
        where: {
          tokenHash: this.hashToken(refreshToken),
          revokedAt: null,
        },
        data: {
          revokedAt: new Date(),
        },
      });
    }

    return {
      message: 'Logged out successfully',
    };
  }

  /**
   * Revoke all sessions for a user.
   */
  async revokeAllSessions(userId: string) {
    await this.prisma.refreshToken.updateMany({
      where: {
        userId,
        revokedAt: null,
      },
      data: {
        revokedAt: new Date(),
      },
    });
  }
}
