import {
  authMessageResponseSchema,
  publicUserSchema,
  savedAddressSchema,
  type AuthMessageResponseDto,
  type CreateAddressRequestDto,
  type PublicUserDto,
  type SavedAddressDto,
  type UpdateAddressRequestDto,
  type UpdateProfileRequestDto,
} from '@robotics-platform/shared';
import { z } from 'zod';
import { MalformedResponseError, type ApiClient } from '../../../api';

export const ACCOUNT_ENDPOINTS = {
  profile: '/api/v1/users/me',
  addresses: '/api/v1/users/me/addresses',
  addressById: (addrId: string) =>
    `/api/v1/users/me/addresses/${encodeURIComponent(addrId)}`,
} as const;

const savedAddressListSchema = z.array(savedAddressSchema);

function parseContract<T>(
  schema: z.ZodType<T>,
  payload: unknown,
  contextLabel: string,
): T {
  const result = schema.safeParse(payload);
  if (!result.success) {
    throw new MalformedResponseError(
      200,
      `Unexpected response shape for ${contextLabel}.`,
      undefined,
      result.error,
    );
  }
  return result.data;
}

export function createProfileApi(apiClient: ApiClient) {
  return {
    async updateProfile(dto: UpdateProfileRequestDto): Promise<PublicUserDto> {
      const data = await apiClient.patch<unknown, UpdateProfileRequestDto>(
        ACCOUNT_ENDPOINTS.profile,
        dto,
        { auth: true },
      );
      return parseContract(
        publicUserSchema,
        data,
        'PATCH /api/v1/users/me',
      );
    },

    async listAddresses(options?: {
      signal?: AbortSignal;
    }): Promise<SavedAddressDto[]> {
      const data = await apiClient.get<unknown>(ACCOUNT_ENDPOINTS.addresses, {
        auth: true,
        signal: options?.signal,
      });
      return parseContract(
        savedAddressListSchema,
        data,
        'GET /api/v1/users/me/addresses',
      );
    },

    async createAddress(
      dto: CreateAddressRequestDto,
    ): Promise<SavedAddressDto> {
      const data = await apiClient.post<unknown, CreateAddressRequestDto>(
        ACCOUNT_ENDPOINTS.addresses,
        dto,
        { auth: true },
      );
      return parseContract(
        savedAddressSchema,
        data,
        'POST /api/v1/users/me/addresses',
      );
    },

    async updateAddress(
      addrId: string,
      dto: UpdateAddressRequestDto,
    ): Promise<SavedAddressDto> {
      const data = await apiClient.patch<unknown, UpdateAddressRequestDto>(
        ACCOUNT_ENDPOINTS.addressById(addrId),
        dto,
        { auth: true },
      );
      return parseContract(
        savedAddressSchema,
        data,
        'PATCH /api/v1/users/me/addresses/:addrId',
      );
    },

    async deleteAddress(addrId: string): Promise<AuthMessageResponseDto> {
      const data = await apiClient.delete<unknown>(
        ACCOUNT_ENDPOINTS.addressById(addrId),
        { auth: true },
      );
      return parseContract(
        authMessageResponseSchema,
        data,
        'DELETE /api/v1/users/me/addresses/:addrId',
      );
    },
  };
}
