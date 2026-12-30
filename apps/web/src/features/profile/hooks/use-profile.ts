import { useMemo } from 'react';
import {
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  CreateAddressRequestDto,
  UpdateAddressRequestDto,
  UpdateProfileRequestDto,
} from '@robotics-platform/shared';
import { QUERY_KEYS } from '../../../api';
import { useAuth } from '../../../auth';
import { syncUserPreferredLanguage } from '../../../i18n';
import { createProfileApi } from '../api/profile.api';

export function useProfileApi() {
  const { apiClient } = useAuth();
  return useMemo(() => createProfileApi(apiClient), [apiClient]);
}

export function useUpdateProfileMutation() {
  const profileApi = useProfileApi();
  const { refreshCurrentUser } = useAuth();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (dto: UpdateProfileRequestDto) =>
      profileApi.updateProfile(dto),
    onSuccess: async (updatedUser) => {
      await syncUserPreferredLanguage(updatedUser.preferredLanguage);
      try {
        await refreshCurrentUser();
      } catch {
        // Profile PATCH already persisted; ignore transient follow-up /auth/me failure.
      }
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.account.profile(),
      });
    },
  });
}

export function useSavedAddressesQuery() {
  const profileApi = useProfileApi();
  const { isAuthenticated } = useAuth();

  return useQuery({
    queryKey: QUERY_KEYS.account.addresses(),
    queryFn: ({ signal }) => profileApi.listAddresses({ signal }),
    enabled: isAuthenticated,
  });
}

export function useCreateAddressMutation() {
  const profileApi = useProfileApi();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (dto: CreateAddressRequestDto) =>
      profileApi.createAddress(dto),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.account.addresses(),
      });
    },
  });
}

export function useUpdateAddressMutation() {
  const profileApi = useProfileApi();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      addrId,
      dto,
    }: {
      addrId: string;
      dto: UpdateAddressRequestDto;
    }) => profileApi.updateAddress(addrId, dto),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.account.addresses(),
      });
    },
  });
}

export function useDeleteAddressMutation() {
  const profileApi = useProfileApi();
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (addrId: string) => profileApi.deleteAddress(addrId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: QUERY_KEYS.account.addresses(),
      });
    },
  });
}
