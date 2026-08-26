import {
  Body,
  Controller,
  createParamDecorator,
  Get,
  HttpCode,
  Ip,
  Post,
  Res,
  UnauthorizedException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import type { ExecutionContext } from '@nestjs/common';

import { Public } from './decorators/public.decorator';
import { CurrentUser } from './decorators/current-user.decorator';
import type { TenantContext } from '../tenancy/tenant-context';
import {
  ForgotPasswordDto,
  LoginDto,
  RegisterDto,
  ResetPasswordDto,
  SwitchOrganizationDto,
  VerifyEmailDto,
} from './dto/auth.dto';
import { AuthService, REFRESH_COOKIE } from './auth.service';

/** Injects the request's cookies into a handler parameter. */
const Cookies = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): Record<string, string | undefined> =>
    (ctx.switchToHttp().getRequest().cookies ?? {}) as Record<
      string,
      string | undefined
    >,
);

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  private setRefreshCookie(res: Response, token: string): void {
    res.cookie(REFRESH_COOKIE, token, this.auth.cookieOptions());
  }

  private clearRefreshCookie(res: Response): void {
    res.clearCookie(REFRESH_COOKIE, this.auth.cookieOptions());
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(201)
  @Post('register')
  async register(
    @Body() dto: RegisterDto,
    @Res({ passthrough: true }) res: Response,
    @Ip() ip: string,
  ) {
    const result = await this.auth.register(dto, ip);
    const session = await this.auth.login(
      { email: dto.email, password: dto.password },
      ip,
    );
    this.setRefreshCookie(res, session.refreshToken);
    return {
      accessToken: session.accessToken,
      role: session.role,
      organizationId: result.organizationId,
    };
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(200)
  @Post('login')
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
    @Ip() ip: string,
  ) {
    const session = await this.auth.login(dto, ip);
    this.setRefreshCookie(res, session.refreshToken);
    return {
      accessToken: session.accessToken,
      role: session.role,
      organizationId: session.organizationId,
    };
  }

  /** Cookie-authenticated silent renewal of the access token. */
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @HttpCode(200)
  @Post('refresh')
  async refresh(
    @Cookies() cookies: Record<string, string | undefined>,
    @Res({ passthrough: true }) res: Response,
  ) {
    const raw = cookies[REFRESH_COOKIE];
    if (!raw) throw new UnauthorizedException('No active session');
    const tokens = await this.auth.refresh(raw);
    this.setRefreshCookie(res, tokens.refreshToken);
    return { accessToken: tokens.accessToken };
  }

  @Public()
  @HttpCode(200)
  @Post('logout')
  async logout(
    @Cookies() cookies: Record<string, string | undefined>,
    @Res({ passthrough: true }) res: Response,
    @Ip() ip: string,
  ) {
    await this.auth.logout(cookies[REFRESH_COOKIE], ip);
    this.clearRefreshCookie(res);
    return { success: true };
  }

  @HttpCode(200)
  @Post('switch-organization')
  async switchOrganization(
    @Body() dto: SwitchOrganizationDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const tokens = await this.auth.switchOrganization(dto.organizationId);
    this.setRefreshCookie(res, tokens.refreshToken);
    return { accessToken: tokens.accessToken };
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(202)
  @Post('forgot-password')
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    // Always silent — never reveal whether an account exists.
    void this.auth.forgotPassword(dto.email);
    return { accepted: true };
  }

  @Public()
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  @Post('reset-password')
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto.token, dto.password);
  }

  @Public()
  @HttpCode(200)
  @Post('verify-email')
  verifyEmail(@Body() dto: VerifyEmailDto) {
    return this.auth.verifyEmail(dto.token);
  }

  @HttpCode(202)
  @Post('resend-verification')
  resendVerification() {
    return this.auth.resendVerificationEmail();
  }

  @Get('me')
  me(@CurrentUser() _ctx: TenantContext) {
    return this.auth.profile();
  }
}
