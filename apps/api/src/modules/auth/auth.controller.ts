import type { Request, Response } from 'express';
import type {
  ForgotPasswordRequestDto,
  LoginRequestDto,
  RegisterRequestDto,
  ResendVerificationRequestDto,
  ResetPasswordRequestDto,
  VerifyEmailRequestDto,
} from '@robotics-platform/shared';
import type { AppEnv } from '../../config/env.js';
import { UnauthorizedError } from '../../errors/index.js';
import { sendSuccess } from '../../types/api-response.js';
import {
  assertTrustedCookieOrigin,
  clearRefreshCookie,
  readRefreshCookie,
  setRefreshCookie,
} from './auth.cookies.js';
import type { AuthService, RequestMetadata } from './auth.service.js';

function extractRequestMeta(req: Request): RequestMetadata {
  const userAgent = req.header('user-agent');
  return {
    ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
    ...(userAgent !== undefined ? { userAgent } : {}),
    ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
  };
}

export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly env: Pick<
      AppEnv,
      'isProduction' | 'cookieSameSite' | 'corsOrigins'
    >
  ) {}

  register = async (req: Request, res: Response): Promise<void> => {
    const dto = req.body as RegisterRequestDto;
    const result = await this.authService.register(dto, extractRequestMeta(req));
    sendSuccess(res, result, 201);
  };

  verifyEmail = async (req: Request, res: Response): Promise<void> => {
    const dto = req.body as VerifyEmailRequestDto;
    const result = await this.authService.verifyEmail(
      dto,
      extractRequestMeta(req)
    );
    sendSuccess(res, result, 200);
  };

  resendVerification = async (req: Request, res: Response): Promise<void> => {
    const dto = req.body as ResendVerificationRequestDto;
    const result = await this.authService.resendVerification(
      dto,
      extractRequestMeta(req)
    );
    sendSuccess(res, result, 200);
  };

  login = async (req: Request, res: Response): Promise<void> => {
    const dto = req.body as LoginRequestDto;
    const result = await this.authService.login(dto, extractRequestMeta(req));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    setRefreshCookie(
      res,
      result.rawRefreshToken,
      this.env,
      result.refreshMaxAgeMs
    );
    sendSuccess(res, result.response, 200);
  };

  refresh = async (req: Request, res: Response): Promise<void> => {
    assertTrustedCookieOrigin(req, this.env);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    const rawRefreshToken = readRefreshCookie(req);
    try {
      const result = await this.authService.refresh(
        rawRefreshToken,
        extractRequestMeta(req)
      );
      setRefreshCookie(
        res,
        result.rawRefreshToken,
        this.env,
        result.refreshMaxAgeMs
      );
      sendSuccess(res, result.response, 200);
    } catch (error) {
      if (error instanceof UnauthorizedError) {
        clearRefreshCookie(res, this.env);
      }
      throw error;
    }
  };

  logout = async (req: Request, res: Response): Promise<void> => {
    assertTrustedCookieOrigin(req, this.env);
    if (!req.auth) {
      throw new UnauthorizedError('Authentication is required');
    }
    const rawRefreshToken = readRefreshCookie(req);
    const result = await this.authService.logout(
      rawRefreshToken,
      req.auth,
      extractRequestMeta(req)
    );
    clearRefreshCookie(res, this.env);
    sendSuccess(res, result, 200);
  };

  logoutAll = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) {
      throw new UnauthorizedError('Authentication is required');
    }
    const result = await this.authService.logoutAll(
      req.auth,
      extractRequestMeta(req)
    );
    clearRefreshCookie(res, this.env);
    sendSuccess(res, result, 200);
  };

  forgotPassword = async (req: Request, res: Response): Promise<void> => {
    const dto = req.body as ForgotPasswordRequestDto;
    const result = await this.authService.forgotPassword(
      dto,
      extractRequestMeta(req)
    );
    sendSuccess(res, result, 200);
  };

  resetPassword = async (req: Request, res: Response): Promise<void> => {
    const dto = req.body as ResetPasswordRequestDto;
    const result = await this.authService.resetPassword(
      dto,
      extractRequestMeta(req)
    );
    clearRefreshCookie(res, this.env);
    sendSuccess(res, result, 200);
  };

  me = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) {
      throw new UnauthorizedError('Authentication is required');
    }
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Pragma', 'no-cache');
    const profile = await this.authService.getMe(req.auth);
    sendSuccess(res, profile, 200);
  };
}
