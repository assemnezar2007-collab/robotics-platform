import type { Request, Response } from 'express';
import {
  PERMISSIONS,
  type CategoryType,
  type CreateCategoryRequestDto,
  type ListCategoriesQueryDto,
  type UpdateCategoryRequestDto,
} from '@robotics-platform/shared';
import { UnauthorizedError } from '../../errors/index.js';
import { sendSuccess } from '../../types/api-response.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import type { CategoriesService } from './category.service.js';

function extractRequestMeta(req: Request): RequestMetadata {
  const userAgent = req.header('user-agent');
  return {
    ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
    ...(userAgent !== undefined ? { userAgent } : {}),
    ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
  };
}

export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = req.validated?.query as ListCategoriesQueryDto;
    const isAdmin =
      req.auth?.permissions.includes(PERMISSIONS.PRODUCTS_MANAGE_ANY) === true;
    const data = await this.categoriesService.listCategories(query, {
      allowInactive: isAdmin,
    });
    sendSuccess(res, data, 200);
  };

  getBySlug = async (req: Request, res: Response): Promise<void> => {
    const slug = String(req.params.slug ?? '');
    const validatedQuery = req.validated?.query as
      | { type?: CategoryType }
      | undefined;
    const data = await this.categoriesService.getCategoryBySlug(
      slug,
      validatedQuery?.type
    );
    sendSuccess(res, data, 200);
  };

  create = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) throw new UnauthorizedError('Authentication is required');
    const dto = req.body as CreateCategoryRequestDto;
    const created = await this.categoriesService.createCategory(
      req.auth,
      dto,
      extractRequestMeta(req)
    );
    sendSuccess(res, created, 201);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) throw new UnauthorizedError('Authentication is required');
    const id = String(req.params.id ?? '');
    const dto = req.body as UpdateCategoryRequestDto;
    const updated = await this.categoriesService.updateCategory(
      req.auth,
      id,
      dto,
      extractRequestMeta(req)
    );
    sendSuccess(res, updated, 200);
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) throw new UnauthorizedError('Authentication is required');
    const id = String(req.params.id ?? '');
    const result = await this.categoriesService.deleteCategory(
      req.auth,
      id,
      extractRequestMeta(req)
    );
    sendSuccess(res, result, 200);
  };
}
