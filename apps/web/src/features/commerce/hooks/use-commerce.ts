import { useMemo } from 'react';
import {
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  AddCartItemRequestDto,
  AdminCodCollectRequestDto,
  AdminRefundOrderRequestDto,
  AdminUpdateFulfillmentRequestDto,
  AdminVerifyManualPaymentRequestDto,
  CheckoutPreviewRequestDto,
  CheckoutSessionRequestDto,
  CreateCouponRequestDto,
  ManualPaymentSubmissionRequestDto,
  UpdateCartItemRequestDto,
  UpdateCouponRequestDto,
} from '@robotics-platform/shared';
import { QUERY_KEYS } from '../../../api';
import { useAuth } from '../../../auth';
import {
  createCommerceApi,
  type AdminManualReviewsFilterParams,
  type AdminOrdersFilterParams,
} from '../api/commerce.api';

export function useCommerceApi() {
  const { apiClient } = useAuth();
  return useMemo(() => createCommerceApi(apiClient), [apiClient]);
}

export function useCartQuery() {
  const api = useCommerceApi();
  const { isAuthenticated, isLoading } = useAuth();
  return useQuery({
    queryKey: QUERY_KEYS.cart.current(),
    queryFn: ({ signal }) => api.getCart({ isAuthenticated, signal }),
    enabled: !isLoading,
    retry: false,
  });
}

export function useAddCartItemMutation() {
  const api = useCommerceApi();
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dto: AddCartItemRequestDto) =>
      api.addCartItem(dto, isAuthenticated),
    onSuccess: (updatedCart) => {
      queryClient.setQueryData(QUERY_KEYS.cart.current(), updatedCart);
    },
  });
}

export function useUpdateCartItemMutation() {
  const api = useCommerceApi();
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      itemId,
      dto,
    }: {
      itemId: string;
      dto: UpdateCartItemRequestDto;
    }) => api.updateCartItem(itemId, dto, isAuthenticated),
    onSuccess: (updatedCart) => {
      queryClient.setQueryData(QUERY_KEYS.cart.current(), updatedCart);
    },
  });
}

export function useRemoveCartItemMutation() {
  const api = useCommerceApi();
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (itemId: string) => api.removeCartItem(itemId, isAuthenticated),
    onSuccess: (updatedCart) => {
      queryClient.setQueryData(QUERY_KEYS.cart.current(), updatedCart);
    },
  });
}

export function useApplyCouponMutation() {
  const api = useCommerceApi();
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => api.applyCoupon(code, isAuthenticated),
    onSuccess: (updatedCart) => {
      queryClient.setQueryData(QUERY_KEYS.cart.current(), updatedCart);
    },
  });
}

export function useRemoveCouponMutation() {
  const api = useCommerceApi();
  const { isAuthenticated } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api.removeCoupon(isAuthenticated),
    onSuccess: (updatedCart) => {
      queryClient.setQueryData(QUERY_KEYS.cart.current(), updatedCart);
    },
  });
}

export function useCheckoutPreviewQuery(
  dto: CheckoutPreviewRequestDto = {},
  enabled = true,
) {
  const api = useCommerceApi();
  const { isAuthenticated } = useAuth();
  return useQuery({
    queryKey: ['orders', 'checkout-preview', dto],
    queryFn: () => api.previewCheckout(dto),
    enabled: isAuthenticated && enabled,
    staleTime: 0,
  });
}

export function useCreateCheckoutSessionMutation() {
  const api = useCommerceApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      dto,
      idempotencyKey,
    }: {
      dto: CheckoutSessionRequestDto;
      idempotencyKey: string;
    }) => api.createCheckoutSession(dto, idempotencyKey),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.cart.all });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.orders.all });
    },
  });
}

export function useMyOrdersQuery() {
  const api = useCommerceApi();
  const { isAuthenticated } = useAuth();
  return useQuery({
    queryKey: QUERY_KEYS.orders.mine(),
    queryFn: ({ signal }) => api.listMyOrders({ signal }),
    enabled: isAuthenticated,
  });
}

export function useOrderDetailQuery(orderId: string | undefined) {
  const api = useCommerceApi();
  const { isAuthenticated } = useAuth();
  return useQuery({
    queryKey: QUERY_KEYS.orders.detail(orderId ?? ''),
    queryFn: ({ signal }) => api.getOrderDetail(orderId!, { signal }),
    enabled: isAuthenticated && Boolean(orderId),
    staleTime: 0,
  });
}

export function useCancelOrderMutation() {
  const api = useCommerceApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (orderId: string) => api.cancelOrder(orderId),
    onSuccess: async (_data, orderId) => {
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.orders.detail(orderId),
      });
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.orders.mine(),
      });
    },
  });
}

export function useUploadManualReceiptMutation() {
  const api = useCommerceApi();
  return useMutation({
    mutationFn: (params: { txId: string; file: File }) =>
      api.uploadManualReceiptFile(params),
  });
}

export function useSubmitManualPaymentMutation(orderId: string | undefined) {
  const api = useCommerceApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      txId,
      dto,
      idempotencyKey,
    }: {
      txId: string;
      dto: ManualPaymentSubmissionRequestDto;
      idempotencyKey: string;
    }) => api.submitManualPayment(txId, dto, idempotencyKey),
    onSuccess: async () => {
      if (orderId) {
        await queryClient.invalidateQueries({
          queryKey: QUERY_KEYS.orders.detail(orderId),
        });
      }
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.orders.mine(),
      });
    },
  });
}

export function useAdminOrdersQuery(
  params: AdminOrdersFilterParams = {},
  enabled = true,
) {
  const api = useCommerceApi();
  return useQuery({
    queryKey: QUERY_KEYS.admin.orders(params as Record<string, unknown>),
    queryFn: ({ signal }) => api.listAdminOrders(params, { signal }),
    enabled,
  });
}

export function useAdminUpdateFulfillmentMutation() {
  const api = useCommerceApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      orderId,
      dto,
    }: {
      orderId: string;
      dto: AdminUpdateFulfillmentRequestDto;
    }) => api.adminUpdateFulfillment(orderId, dto),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.admin.all });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.orders.all });
    },
  });
}

export function useAdminSettleCodMutation() {
  const api = useCommerceApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      orderId,
      dto,
      idempotencyKey,
    }: {
      orderId: string;
      dto: AdminCodCollectRequestDto;
      idempotencyKey: string;
    }) => api.adminSettleCod(orderId, dto, idempotencyKey),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.admin.all });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.orders.all });
    },
  });
}

export function useAdminRefundOrderMutation() {
  const api = useCommerceApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      orderId,
      dto,
      idempotencyKey,
    }: {
      orderId: string;
      dto: AdminRefundOrderRequestDto;
      idempotencyKey: string;
    }) => api.adminRefundOrder(orderId, dto, idempotencyKey),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.admin.all });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.orders.all });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.inventory.all });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.learning.all });
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.certificates.all,
      });
    },
  });
}

export function useAdminCouponsQuery() {
  const api = useCommerceApi();
  return useQuery({
    queryKey: QUERY_KEYS.admin.coupons(),
    queryFn: ({ signal }) => api.listAdminCoupons({ signal }),
  });
}

export function useAdminCouponAnalyticsQuery() {
  const api = useCommerceApi();
  return useQuery({
    queryKey: QUERY_KEYS.admin.couponAnalytics(),
    queryFn: ({ signal }) => api.getAdminCouponAnalytics({ signal }),
  });
}

export function useCreateAdminCouponMutation() {
  const api = useCommerceApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (dto: CreateCouponRequestDto) => api.createAdminCoupon(dto),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.admin.coupons(),
      });
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.admin.couponAnalytics(),
      });
    },
  });
}

export function useUpdateAdminCouponMutation() {
  const api = useCommerceApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      couponId,
      dto,
    }: {
      couponId: string;
      dto: UpdateCouponRequestDto;
    }) => api.updateAdminCoupon(couponId, dto),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.admin.coupons(),
      });
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.admin.couponAnalytics(),
      });
    },
  });
}

export function useDeleteAdminCouponMutation() {
  const api = useCommerceApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (couponId: string) => api.deleteAdminCoupon(couponId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.admin.coupons(),
      });
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.admin.couponAnalytics(),
      });
    },
  });
}

export function useAdminManualReviewsQuery(
  params: AdminManualReviewsFilterParams = {},
) {
  const api = useCommerceApi();
  return useQuery({
    queryKey: QUERY_KEYS.admin.manualReviews(params as Record<string, unknown>),
    queryFn: ({ signal }) => api.listAdminManualReviews(params, { signal }),
  });
}

export function useAdminVerifyManualPaymentMutation() {
  const api = useCommerceApi();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      txId,
      dto,
      idempotencyKey,
    }: {
      txId: string;
      dto: AdminVerifyManualPaymentRequestDto;
      idempotencyKey: string;
    }) => api.adminVerifyManualPayment(txId, dto, idempotencyKey),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.admin.all });
      await queryClient.invalidateQueries({ queryKey: QUERY_KEYS.orders.all });
    },
  });
}
