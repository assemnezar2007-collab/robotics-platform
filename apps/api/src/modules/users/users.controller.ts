import type { Request, Response } from 'express';
import type {
  AdminListUsersQueryDto,
  AdminUpdateUserRequestDto,
  AdminUpdateUserRolesRequestDto,
  AdminUpdateUserStatusRequestDto,
  ChangePasswordRequestDto,
  CreateAddressRequestDto,
  UpdateAddressRequestDto,
  UpdateProfileRequestDto,
} from '@robotics-platform/shared';
import type { AppEnv } from '../../config/env.js';
import { UnauthorizedError } from '../../errors/index.js';
import { sendSuccess } from '../../types/api-response.js';
import { clearRefreshCookie } from '../auth/auth.cookies.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import type { UsersService } from './users.service.js';

function extractRequestMeta(req: Request): RequestMetadata {
  const userAgent = req.header('user-agent');
  return {
    ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
    ...(userAgent !== undefined ? { userAgent } : {}),
    ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
  };
}

export class UsersController {
  constructor(
    private readonly usersService: UsersService,
    private readonly env: Pick<AppEnv, 'isProduction' | 'cookieSameSite'>
  ) {}

  updateMe = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) throw new UnauthorizedError('Authentication is required');
    const dto = req.body as UpdateProfileRequestDto;
    const updated = await this.usersService.updateOwnProfile(
      req.auth,
      dto,
      extractRequestMeta(req)
    );
    sendSuccess(res, updated, 200);
  };

  changeMyPassword = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) throw new UnauthorizedError('Authentication is required');
    const dto = req.body as ChangePasswordRequestDto;
    const result = await this.usersService.changeOwnPassword(
      req.auth,
      dto,
      extractRequestMeta(req)
    );
    clearRefreshCookie(res, this.env);
    sendSuccess(res, result, 200);
  };

  listMyAddresses = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) throw new UnauthorizedError('Authentication is required');
    const addresses = await this.usersService.listOwnAddresses(req.auth);
    sendSuccess(res, addresses, 200);
  };

  getMyAddress = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) throw new UnauthorizedError('Authentication is required');
    const addrId = String(req.params.addrId ?? '');
    const address = await this.usersService.getOwnAddress(req.auth, addrId);
    sendSuccess(res, address, 200);
  };

  createMyAddress = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) throw new UnauthorizedError('Authentication is required');
    const dto = req.body as CreateAddressRequestDto;
    const created = await this.usersService.createOwnAddress(req.auth, dto);
    sendSuccess(res, created, 201);
  };

  updateMyAddress = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) throw new UnauthorizedError('Authentication is required');
    const addrId = String(req.params.addrId ?? '');
    const dto = req.body as UpdateAddressRequestDto;
    const updated = await this.usersService.updateOwnAddress(
      req.auth,
      addrId,
      dto
    );
    sendSuccess(res, updated, 200);
  };

  deleteMyAddress = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) throw new UnauthorizedError('Authentication is required');
    const addrId = String(req.params.addrId ?? '');
    const result = await this.usersService.deleteOwnAddress(req.auth, addrId);
    sendSuccess(res, result, 200);
  };

  adminListUsers = async (req: Request, res: Response): Promise<void> => {
    const query = req.validated?.query as AdminListUsersQueryDto;
    const { items, pagination } = await this.usersService.adminListUsers(query);
    sendSuccess(res, items, 200, pagination);
  };

  adminGetUser = async (req: Request, res: Response): Promise<void> => {
    const userId = String(req.params.id ?? '');
    const user = await this.usersService.adminGetUserById(userId);
    sendSuccess(res, user, 200);
  };

  adminUpdateUser = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) throw new UnauthorizedError('Authentication is required');
    const userId = String(req.params.id ?? '');
    const dto = req.body as AdminUpdateUserRequestDto;
    const updated = await this.usersService.adminUpdateUser(
      req.auth,
      userId,
      dto,
      extractRequestMeta(req)
    );
    sendSuccess(res, updated, 200);
  };

  adminUpdateUserStatus = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) throw new UnauthorizedError('Authentication is required');
    const userId = String(req.params.id ?? '');
    const dto = req.body as AdminUpdateUserStatusRequestDto;
    const updated = await this.usersService.adminUpdateUserStatus(
      req.auth,
      userId,
      dto,
      extractRequestMeta(req)
    );
    sendSuccess(res, updated, 200);
  };

  adminUpdateUserRoles = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) throw new UnauthorizedError('Authentication is required');
    const userId = String(req.params.id ?? '');
    const dto = req.body as AdminUpdateUserRolesRequestDto;
    const updated = await this.usersService.adminUpdateUserRoles(
      req.auth,
      userId,
      dto,
      extractRequestMeta(req)
    );
    sendSuccess(res, updated, 200);
  };
}
