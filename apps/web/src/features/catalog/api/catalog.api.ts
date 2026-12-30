import {
  adminProductSchema,
  adminProductVariantSchema,
  authMessageResponseSchema,
  categoryDtoSchema,
  inventoryMovementDtoSchema,
  inventoryRecordDtoSchema,
  publicProductSchema,
  type AdjustInventoryRequestDto,
  type AdminProductDto,
  type AdminProductVariantDto,
  type AuthMessageResponseDto,
  type CategoryDto,
  type CategoryType,
  type CreateCategoryRequestDto,
  type CreateProductRequestDto,
  type CreateVariantRequestDto,
  type InventoryMovementDto,
  type InventoryRecordDto,
  type PaginationMeta,
  type ProductStatus,
  type ProductType,
  type PublicProductDto,
  type UpdateCategoryRequestDto,
  type UpdateProductRequestDto,
  type UpdateVariantRequestDto,
} from '@robotics-platform/shared';
import { z } from 'zod';
import { MalformedResponseError, type ApiClient } from '../../../api';

export const CATALOG_ENDPOINTS = {
  categories: '/api/v1/categories',
  categoryById: (id: string) =>
    `/api/v1/categories/${encodeURIComponent(id)}`,
  products: '/api/v1/products',
  productBySlug: (slug: string) =>
    `/api/v1/products/${encodeURIComponent(slug)}`,
  productById: (id: string) => `/api/v1/products/${encodeURIComponent(id)}`,
  adminProductById: (id: string) =>
    `/api/v1/products/admin/${encodeURIComponent(id)}`,
  productVariants: (productId: string) =>
    `/api/v1/products/${encodeURIComponent(productId)}/variants`,
  variantById: (variantId: string) =>
    `/api/v1/variants/${encodeURIComponent(variantId)}`,
  inventory: '/api/v1/inventory',
  inventoryAdjust: (variantId: string) =>
    `/api/v1/inventory/${encodeURIComponent(variantId)}/adjust`,
  inventoryMovements: (variantId: string) =>
    `/api/v1/inventory/${encodeURIComponent(variantId)}/movements`,
} as const;

export interface PaginatedResult<T> {
  items: T[];
  pagination: PaginationMeta | undefined;
}

export interface ProductListFilterParams {
  page?: number;
  limit?: number;
  q?: string;
  categoryId?: string;
  categorySlug?: string;
  brand?: string;
  productType?: ProductType;
  status?: ProductStatus;
  minPrice?: number;
  maxPrice?: number;
  inStock?: boolean;
  specKey?: string;
  specValue?: string;
  sort?: string;
}

function buildQueryString(params: Record<string, unknown>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, String(value));
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

function parseContract<T>(
  schema: z.ZodType<T>,
  payload: unknown,
  label: string,
): T {
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new MalformedResponseError(
      200,
      `Unexpected response shape for ${label}.`,
      undefined,
      parsed.error,
    );
  }
  return parsed.data;
}

const categoryListSchema = z.array(categoryDtoSchema);
const publicProductListSchema = z.array(publicProductSchema);
const inventoryListSchema = z.array(inventoryRecordDtoSchema);
const movementListSchema = z.array(inventoryMovementDtoSchema);

export function createCatalogApi(apiClient: ApiClient) {
  return {
    async listCategories(
      params: { type?: CategoryType; includeInactive?: boolean } = {},
      options?: { signal?: AbortSignal; auth?: boolean },
    ): Promise<CategoryDto[]> {
      const qs = buildQueryString(params);
      const data = await apiClient.get<unknown>(
        `${CATALOG_ENDPOINTS.categories}${qs}`,
        { auth: options?.auth ?? false, signal: options?.signal },
      );
      return parseContract(
        categoryListSchema,
        data,
        'GET /api/v1/categories',
      );
    },

    async createCategory(dto: CreateCategoryRequestDto): Promise<CategoryDto> {
      const data = await apiClient.post<unknown, CreateCategoryRequestDto>(
        CATALOG_ENDPOINTS.categories,
        dto,
        { auth: true },
      );
      return parseContract(
        categoryDtoSchema,
        data,
        'POST /api/v1/categories',
      );
    },

    async updateCategory(
      id: string,
      dto: UpdateCategoryRequestDto,
    ): Promise<CategoryDto> {
      const data = await apiClient.patch<unknown, UpdateCategoryRequestDto>(
        CATALOG_ENDPOINTS.categoryById(id),
        dto,
        { auth: true },
      );
      return parseContract(
        categoryDtoSchema,
        data,
        'PATCH /api/v1/categories/:id',
      );
    },

    async deleteCategory(id: string): Promise<AuthMessageResponseDto> {
      const data = await apiClient.delete<unknown>(
        CATALOG_ENDPOINTS.categoryById(id),
        { auth: true },
      );
      return parseContract(
        authMessageResponseSchema,
        data,
        'DELETE /api/v1/categories/:id',
      );
    },

    async listProducts(
      params: ProductListFilterParams = {},
      options?: { signal?: AbortSignal; auth?: boolean },
    ): Promise<PaginatedResult<PublicProductDto>> {
      const qs = buildQueryString(params as Record<string, unknown>);
      const result = await apiClient.request<unknown>(
        `${CATALOG_ENDPOINTS.products}${qs}`,
        {
          method: 'GET',
          auth: options?.auth ?? false,
          signal: options?.signal,
        },
      );
      const items = parseContract(
        publicProductListSchema,
        result.data,
        'GET /api/v1/products',
      );
      return { items, pagination: result.meta.pagination };
    },

    async getProductBySlug(
      slug: string,
      options?: { signal?: AbortSignal },
    ): Promise<PublicProductDto> {
      const data = await apiClient.get<unknown>(
        CATALOG_ENDPOINTS.productBySlug(slug),
        { auth: false, signal: options?.signal },
      );
      return parseContract(
        publicProductSchema,
        data,
        'GET /api/v1/products/:slug',
      );
    },

    async adminGetProductById(
      id: string,
      options?: { signal?: AbortSignal },
    ): Promise<AdminProductDto> {
      const data = await apiClient.get<unknown>(
        CATALOG_ENDPOINTS.adminProductById(id),
        { auth: true, signal: options?.signal },
      );
      return parseContract(
        adminProductSchema,
        data,
        'GET /api/v1/products/admin/:id',
      );
    },

    async createProduct(dto: CreateProductRequestDto): Promise<AdminProductDto> {
      const data = await apiClient.post<unknown, CreateProductRequestDto>(
        CATALOG_ENDPOINTS.products,
        dto,
        { auth: true },
      );
      return parseContract(
        adminProductSchema,
        data,
        'POST /api/v1/products',
      );
    },

    async updateProduct(
      id: string,
      dto: UpdateProductRequestDto,
    ): Promise<AdminProductDto> {
      const data = await apiClient.patch<unknown, UpdateProductRequestDto>(
        CATALOG_ENDPOINTS.productById(id),
        dto,
        { auth: true },
      );
      return parseContract(
        adminProductSchema,
        data,
        'PATCH /api/v1/products/:id',
      );
    },

    async deleteProduct(id: string): Promise<AuthMessageResponseDto> {
      const data = await apiClient.delete<unknown>(
        CATALOG_ENDPOINTS.productById(id),
        { auth: true },
      );
      return parseContract(
        authMessageResponseSchema,
        data,
        'DELETE /api/v1/products/:id',
      );
    },

    async createVariant(
      productId: string,
      dto: CreateVariantRequestDto,
    ): Promise<AdminProductVariantDto> {
      const data = await apiClient.post<unknown, CreateVariantRequestDto>(
        CATALOG_ENDPOINTS.productVariants(productId),
        dto,
        { auth: true },
      );
      return parseContract(
        adminProductVariantSchema,
        data,
        'POST /api/v1/products/:productId/variants',
      );
    },

    async updateVariant(
      variantId: string,
      dto: UpdateVariantRequestDto,
    ): Promise<AdminProductVariantDto> {
      const data = await apiClient.patch<unknown, UpdateVariantRequestDto>(
        CATALOG_ENDPOINTS.variantById(variantId),
        dto,
        { auth: true },
      );
      return parseContract(
        adminProductVariantSchema,
        data,
        'PATCH /api/v1/variants/:variantId',
      );
    },

    async listInventory(
      params: { q?: string; lowStockOnly?: boolean; page?: number; limit?: number } = {},
      options?: { signal?: AbortSignal },
    ): Promise<PaginatedResult<InventoryRecordDto>> {
      const qs = buildQueryString(params);
      const result = await apiClient.request<unknown>(
        `${CATALOG_ENDPOINTS.inventory}${qs}`,
        { method: 'GET', auth: true, signal: options?.signal },
      );
      const items = parseContract(
        inventoryListSchema,
        result.data,
        'GET /api/v1/inventory',
      );
      return { items, pagination: result.meta.pagination };
    },

    async adjustInventory(
      variantId: string,
      dto: AdjustInventoryRequestDto,
    ): Promise<InventoryRecordDto> {
      const data = await apiClient.post<unknown, AdjustInventoryRequestDto>(
        CATALOG_ENDPOINTS.inventoryAdjust(variantId),
        dto,
        { auth: true },
      );
      return parseContract(
        inventoryRecordDtoSchema,
        data,
        'POST /api/v1/inventory/:variantId/adjust',
      );
    },

    async listInventoryMovements(
      variantId: string,
      params: { page?: number; limit?: number } = {},
      options?: { signal?: AbortSignal },
    ): Promise<PaginatedResult<InventoryMovementDto>> {
      const qs = buildQueryString(params);
      const result = await apiClient.request<unknown>(
        `${CATALOG_ENDPOINTS.inventoryMovements(variantId)}${qs}`,
        { method: 'GET', auth: true, signal: options?.signal },
      );
      const items = parseContract(
        movementListSchema,
        result.data,
        'GET /api/v1/inventory/:variantId/movements',
      );
      return { items, pagination: result.meta.pagination };
    },
  };
}
