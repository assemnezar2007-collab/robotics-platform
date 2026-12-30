import type { Request, Response } from 'express';
import type {
  CreateVariantRequestDto,
  UpdateVariantRequestDto,
} from '@robotics-platform/shared';
import { UnauthorizedError } from '../../errors/index.js';
import { sendSuccess } from '../../types/api-response.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import type { VariantsService } from './variant.service.js';

function extractRequestMeta(req: Request): RequestMetadata {
  const userAgent = req.header('user-agent');
  return {
    ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
    ...(userAgent !== undefined ? { userAgent } : {}),
    ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
  };
}

export class VariantsController {
  constructor(private readonly variantsService: VariantsService) {}

  create = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) throw new UnauthorizedError('Authentication is required');
    const productId = String(req.params.productId ?? '');
    const dto = req.body as CreateVariantRequestDto;
    const created = await this.variantsService.createVariant(
      req.auth,
      productId,
      dto,
      extractRequestMeta(req)
    );
    sendSuccess(res, created, 201);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) throw new UnauthorizedError('Authentication is required');
    const variantId = String(req.params.variantId ?? '');
    const dto = req.body as UpdateVariantRequestDto;
    const updated = await this.variantsService.updateVariant(
      req.auth,
      variantId,
      dto,
      extractRequestMeta(req)
    );
    sendSuccess(res, updated, 200);
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) throw new UnauthorizedError('Authentication is required');
    const variantId = String(req.params.variantId ?? '');
    const result = await this.variantsService.deleteVariant(
      req.auth,
      variantId,
      extractRequestMeta(req)
    );
    sendSuccess(res, result, 200);
  };
}
