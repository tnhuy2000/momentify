
import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';

import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import type { Response } from 'express';

import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';

import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { AuthenticatedUser } from '../../common/interfaces/authenticated-user.interface';

interface AuthenticatedRequest extends Request {
  user: AuthenticatedUser;
  cookies: Record<string, string>;
}

@Controller('auth')
export class AuthController {
  private readonly cookieName = 'momentify_refresh';

  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
  ) {}

  private getCookieOptions() {
    const isProduction =
      this.configService.get('NODE_ENV') === 'production';

    return {
      httpOnly: true,
      secure:
        this.configService.get('COOKIE_SECURE') === 'true',
      sameSite: 'lax' as const,
      path: '/api/v1/auth',
      maxAge: 7 * 24 * 60 * 60 * 1000,
    };
  }

  private setRefreshCookie(
    response: Response,
    refreshToken: string,
  ) {
    response.cookie(
      this.cookieName,
      refreshToken,
      this.getCookieOptions(),
    );
  }

  private clearRefreshCookie(response: Response) {
    response.clearCookie(
      this.cookieName,
      this.getCookieOptions(),
    );
  }

@Throttle({
  default: { limit: 5, ttl: 60000 },
})
  @Post('register')
  async register(
    @Body() dto: RegisterDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.register(dto);

    this.setRefreshCookie(response, result.refreshToken);

    const { refreshToken, ...safeResult } = result;

    return safeResult;
  }

  @Throttle({
  default: { limit: 10, ttl: 60000 },
})
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.authService.login(dto);

    this.setRefreshCookie(response, result.refreshToken);

    const { refreshToken, ...safeResult } = result;

    return safeResult;
  }

  @Throttle({
  default: { limit: 30, ttl: 60000 },
})
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const refreshToken =
      request.cookies?.[this.cookieName];

    const result = await this.authService.refresh(refreshToken);

    this.setRefreshCookie(response, result.refreshToken);

    const { refreshToken: newRefreshToken, ...safeResult } =
      result;

    return safeResult;
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const refreshToken =
      request.cookies?.[this.cookieName];

    await this.authService.logout(refreshToken);

    this.clearRefreshCookie(response);

    return {
      message: 'Logged out successfully',
    };
  }

  @Post('logout-all')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async logoutAll(
    @Req() request: AuthenticatedRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.authService.revokeAllSessions(
      request.user.id,
    );

    this.clearRefreshCookie(response);

    return {
      message: 'All sessions have been revoked',
    };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  getProfile(@Req() request: AuthenticatedRequest) {
    return {
      user: request.user,
    };
  }
}
