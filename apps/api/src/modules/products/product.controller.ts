import type { Request, Response } from 'express';
import {
  PERMISSIONS,
  type CreateProductRequestDto,
  type ListProductsQueryDto,
  type UpdateProductRequestDto,
} from '@robotics-platform/shared';
import { UnauthorizedError } from '../../errors/index.js';
import { sendSuccess } from '../../types/api-response.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import type { ProductsService } from './product.service.js';

function extractRequestMeta(req: Request): RequestMetadata {
  const userAgent = req.header('user-agent');
  return {
    ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
    ...(userAgent !== undefined ? { userAgent } : {}),
    ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
  };
}

export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = req.validated?.query as ListProductsQueryDto;
    const isAdmin =
      req.auth?.permissions.includes(PERMISSIONS.PRODUCTS_MANAGE_ANY) === true;
    const { items, pagination } = await this.productsService.listProducts(
      query,
      { isAdmin }
    );
    sendSuccess(res, items, 200, pagination);
  };

  getBySlug = async (req: Request, res: Response): Promise<void> => {
    const slug = String(req.params.slug ?? '');
    const product = await this.productsService.getPublicProductBySlug(slug);
    sendSuccess(res, product, 200);
  };

  adminGetById = async (req: Request, res: Response): Promise<void> => {
    const id = String(req.params.id ?? '');
    const product = await this.productsService.adminGetProductById(id);
    sendSuccess(res, product, 200);
  };

  create = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) throw new UnauthorizedError('Authentication is required');
    const dto = req.body as CreateProductRequestDto;
    const created = await this.productsService.createProduct(
      req.auth,
      dto,
      extractRequestMeta(req)
    );
    sendSuccess(res, created, 201);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) throw new UnauthorizedError('Authentication is required');
    const id = String(req.params.id ?? '');
    const dto = req.body as UpdateProductRequestDto;
    const updated = await this.productsService.updateProduct(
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
    const result = await this.productsService.deleteProduct(
      req.auth,
      id,
      extractRequestMeta(req)
    );
    sendSuccess(res, result, 200);
  };
}
