import { useMemo } from 'react';
import {
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  AdjustInventoryRequestDto,
  CategoryType,
  CreateCategoryRequestDto,
  CreateProductRequestDto,
  CreateVariantRequestDto,
  UpdateCategoryRequestDto,
  UpdateProductRequestDto,
} from '@robotics-platform/shared';
import { QUERY_KEYS } from '../../../api';
import { useAuth } from '../../../auth';
import {
  createCatalogApi,
  type ProductListFilterParams,
} from '../api/catalog.api';

export function useCatalogApi() {
  const { apiClient } = useAuth();
  return useMemo(() => createCatalogApi(apiClient), [apiClient]);
}

export function useCategoriesQuery(
  params: { type?: CategoryType; includeInactive?: boolean } = {},
  options?: { auth?: boolean },
) {
  const api = useCatalogApi();
  const isAdmin = options?.auth === true;
  return useQuery({
    queryKey: isAdmin
      ? QUERY_KEYS.admin.categories(params)
      : QUERY_KEYS.catalog.categories(params),
    queryFn: ({ signal }) =>
      api.listCategories(params, { signal, auth: isAdmin }),
  });
}

export function useProductsQuery(
  params: ProductListFilterParams = {},
  options?: { auth?: boolean },
) {
  const api = useCatalogApi();
  const isAdmin = options?.auth === true;
  return useQuery({
    queryKey: isAdmin
      ? QUERY_KEYS.admin.products(params as Record<string, unknown>)
      : QUERY_KEYS.catalog.products(params as Record<string, unknown>),
    queryFn: ({ signal }) =>
      api.listProducts(params, { signal, auth: isAdmin }),
  });
}

export function useProductDetailQuery(slug: string | undefined) {
  const api = useCatalogApi();
  return useQuery({
    queryKey: QUERY_KEYS.catalog.productBySlug(slug ?? ''),
    queryFn: ({ signal }) => api.getProductBySlug(slug!, { signal }),
    enabled: Boolean(slug),
  });
}

export function useCreateCategoryMutation() {
  const api = useCatalogApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dto: CreateCategoryRequestDto) => api.createCategory(dto),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.catalog.all });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.admin.all });
    },
  });
}

export function useUpdateCategoryMutation() {
  const api = useCatalogApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: UpdateCategoryRequestDto }) =>
      api.updateCategory(id, dto),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.catalog.all });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.admin.all });
    },
  });
}

export function useDeleteCategoryMutation() {
  const api = useCatalogApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteCategory(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.catalog.all });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.admin.all });
    },
  });
}

export function useCreateProductMutation() {
  const api = useCatalogApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dto: CreateProductRequestDto) => api.createProduct(dto),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.catalog.all });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.admin.all });
    },
  });
}

export function useUpdateProductMutation() {
  const api = useCatalogApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, dto }: { id: string; dto: UpdateProductRequestDto }) =>
      api.updateProduct(id, dto),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.catalog.all });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.admin.all });
    },
  });
}

export function useDeleteProductMutation() {
  const api = useCatalogApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.deleteProduct(id),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.catalog.all });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.admin.all });
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.inventory.all,
      });
    },
  });
}

export function useCreateVariantMutation() {
  const api = useCatalogApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      productId,
      dto,
    }: {
      productId: string;
      dto: CreateVariantRequestDto;
    }) => api.createVariant(productId, dto),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.catalog.all });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.admin.all });
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.inventory.all,
      });
    },
  });
}

export function useInventoryQuery(params: {
  q?: string;
  lowStockOnly?: boolean;
  page?: number;
  limit?: number;
}) {
  const api = useCatalogApi();
  return useQuery({
    queryKey: QUERY_KEYS.inventory.list(params),
    queryFn: ({ signal }) => api.listInventory(params, { signal }),
  });
}

export function useAdjustInventoryMutation() {
  const api = useCatalogApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      variantId,
      dto,
    }: {
      variantId: string;
      dto: AdjustInventoryRequestDto;
    }) => api.adjustInventory(variantId, dto),
    onSuccess: async (_data, vars) => {
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.inventory.all,
      });
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.inventory.movements(vars.variantId),
      });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.catalog.all });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.admin.all });
    },
  });
}

export function useInventoryMovementsQuery(variantId: string | null) {
  const api = useCatalogApi();
  return useQuery({
    queryKey: QUERY_KEYS.inventory.movements(variantId ?? ''),
    queryFn: ({ signal }) =>
      api.listInventoryMovements(variantId!, { limit: 50 }, { signal }),
    enabled: Boolean(variantId),
  });
}
