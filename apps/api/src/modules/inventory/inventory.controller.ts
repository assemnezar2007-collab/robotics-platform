import type { Request, Response } from 'express';
import type {
  AdjustInventoryRequestDto,
  ListInventoryMovementsQueryDto,
  ListInventoryQueryDto,
} from '@robotics-platform/shared';
import { UnauthorizedError } from '../../errors/index.js';
import { sendSuccess } from '../../types/api-response.js';
import type { RequestMetadata } from '../auth/auth.service.js';
import type { InventoryService } from './inventory.service.js';

function extractRequestMeta(req: Request): RequestMetadata {
  const userAgent = req.header('user-agent');
  return {
    ...(req.ip !== undefined ? { ipAddress: req.ip } : {}),
    ...(userAgent !== undefined ? { userAgent } : {}),
    ...(req.requestId !== undefined ? { requestId: req.requestId } : {}),
  };
}

export class InventoryController {
  constructor(private readonly inventoryService: InventoryService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = req.validated?.query as ListInventoryQueryDto;
    const { items, pagination } =
      await this.inventoryService.listInventory(query);
    sendSuccess(res, items, 200, pagination);
  };

  adjust = async (req: Request, res: Response): Promise<void> => {
    if (!req.auth) throw new UnauthorizedError('Authentication is required');
    const variantId = String(req.params.variantId ?? '');
    const dto = req.body as AdjustInventoryRequestDto;
    const updated = await this.inventoryService.adjustStock(
      req.auth,
      variantId,
      dto,
      extractRequestMeta(req)
    );
    sendSuccess(res, updated, 200);
  };

  listMovements = async (req: Request, res: Response): Promise<void> => {
    const variantId = String(req.params.variantId ?? '');
    const query = req.validated?.query as ListInventoryMovementsQueryDto;
    const { items, pagination } = await this.inventoryService.listMovements(
      variantId,
      query
    );
    sendSuccess(res, items, 200, pagination);
  };
}
