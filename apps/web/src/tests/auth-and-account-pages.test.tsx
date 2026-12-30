import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  API_ERROR_CODES,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  type AuthSessionResponseDto,
  type AuthUserMeDto,
  type PublicUserDto,
  type SavedAddressDto,
} from '@robotics-platform/shared';
import { ValidationApiError } from '../api';
import { App } from '../App';
import { ROUTES } from '../app/router/routes.constants';
import {
  createAuthSessionController,
  type LockManagerLike,
} from '../auth';
import { i18n, setAppLanguage } from '../i18n';
import { extractApiFieldErrors } from '../lib/error-messages';

const mockLockManager: LockManagerLike = {
  async request<T>(
    _name: string,
    _options: { mode: 'exclusive' | 'shared' },
    callback: (lock: unknown) => Promise<T> | T,
  ): Promise<T> {
    return callback({});
  },
};

function okResponse(data: unknown, status = 200): Response {
  return new Response(
    JSON.stringify({
      success: true,
      data,
      meta: { requestId: 'req-page-test' },
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

function errResponse(code: string, message: string, status: number): Response {
  return new Response(
    JSON.stringify({
      success: false,
      error: { code, message },
      meta: { requestId: 'req-page-err' },
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

const baseUser: PublicUserDto = {
  id: '507f1f77bcf86cd799439011',
  email: 'tarek@robotics.example',
  firstName: 'Tarek',
  lastName: 'Nabil',
  phone: '+201012345678',
  roles: ['student', 'customer'],
  preferredLanguage: 'en',
  status: 'active',
  isEmailVerified: true,
  lastLoginAt: '2026-12-28T10:00:00.000Z',
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-28T10:00:00.000Z',
};

const baseSession: AuthSessionResponseDto = {
  user: baseUser,
  permissions: [
    ...new Set([
      ...ROLE_PERMISSIONS.student,
      ...ROLE_PERMISSIONS.customer,
      PERMISSIONS.USERS_READ_OWN,
      PERMISSIONS.USERS_UPDATE_OWN,
    ]),
  ],
  token: {
    accessToken: 'jwt-member-v1',
    tokenType: 'Bearer',
    expiresIn: 900,
  },
};

describe('Error mapping & localization helpers', () => {
  it('strips body./params./query. prefixes in extractApiFieldErrors and localizes issues in Arabic', async () => {
    await setAppLanguage('ar', { persist: false });
    const validationErr = new ValidationApiError({
      status: 400,
      code: API_ERROR_CODES.VALIDATION_ERROR,
      message: 'Validation failed',
      details: [
        { field: 'body.email', issue: 'Invalid email address' },
        { field: 'body.newPassword', issue: 'New password must differ from current password' },
        { field: 'params.addrId', issue: 'Field is required' },
      ],
    });

    const mapped = extractApiFieldErrors(validationErr, i18n.t);
    expect(mapped).toEqual({
      email: 'يرجى إدخال بريد إلكتروني صحيح.',
      newPassword: 'يجب أن تختلف كلمة المرور الجديدة عن كلمة المرور الحالية.',
      addrId: 'هذا الحقل مطلوب.',
    });
  });
});

describe('Auth pages (Login, Register, Verify Email, Forgot/Reset Password)', () => {
  it('validates LoginPage inputs, submits credentials, shows session_expired banner, and redirects to intended state.from route', async () => {
    await setAppLanguage('en', { persist: false });
    const user = userEvent.setup();
    const loginPayloadSpy = vi.fn();

    const controller = createAuthSessionController({
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/refresh')) {
          return errResponse('UNAUTHORIZED', 'No session', 401);
        }
        if (url.endsWith('/api/v1/auth/login')) {
          loginPayloadSpy(JSON.parse(String(init?.body)));
          return okResponse(baseSession);
        }
        if (url.endsWith('/api/v1/users/me/addresses')) {
          return okResponse([]);
        }
        return okResponse({});
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[ROUTES.ACCOUNT_ADDRESSES]}
        authController={controller}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Sign in' }),
      ).toBeInTheDocument();
    });

    // Simulate expired session alert rendering cleanly.
    controller.invalidateSession('SESSION_INVALIDATED', { markExpired: true });
    expect(await screen.findByText('Session expired')).toBeInTheDocument();

    // Submitting empty form triggers localized validation without hitting network.
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(loginPayloadSpy).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText(/Email address/), 'Tarek@Robotics.Example');
    await user.type(screen.getByLabelText(/Password/), 'StrongPass123');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    // Redirects back to originally requested `/account/addresses` instead of defaulting away.
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Saved Addresses' }),
      ).toBeInTheDocument();
    });
    expect(loginPayloadSpy).toHaveBeenCalledWith({
      email: 'tarek@robotics.example',
      password: 'StrongPass123',
    });
  });

  it('registers a new account with strict schema payload and displays email verification confirmation', async () => {
    await setAppLanguage('en', { persist: false });
    const user = userEvent.setup();
    const registerSpy = vi.fn();

    const controller = createAuthSessionController({
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/refresh')) {
          return errResponse('UNAUTHORIZED', 'No session', 401);
        }
        if (url.endsWith('/api/v1/auth/register')) {
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          registerSpy(body);
          return okResponse(
            {
              user: {
                ...baseUser,
                email: body.email,
                isEmailVerified: false,
                status: 'pending_verification',
              },
              emailDispatched: true,
              message: 'Verification email sent',
            },
            201,
          );
        }
        return okResponse({});
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[ROUTES.REGISTER]}
        authController={controller}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Create your account' }),
      ).toBeInTheDocument();
    });

    await user.type(screen.getByLabelText(/First name/), 'Mona');
    await user.type(screen.getByLabelText(/Last name/), 'Kamel');
    await user.type(screen.getByLabelText(/Email address/), 'mona@robotics.example');
    await user.type(screen.getByLabelText(/^Password/), 'Robotics2026');
    await user.type(screen.getByLabelText(/Confirm password/), 'Mismatch1');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    expect(screen.getByText('Passwords do not match.')).toBeInTheDocument();
    expect(registerSpy).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText(/Confirm password/));
    await user.type(screen.getByLabelText(/Confirm password/), 'Robotics2026');
    await user.click(screen.getByRole('button', { name: 'Create account' }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Account created' }),
      ).toBeInTheDocument();
    });
    expect(registerSpy).toHaveBeenCalledWith({
      firstName: 'Mona',
      lastName: 'Kamel',
      email: 'mona@robotics.example',
      password: 'Robotics2026',
      preferredLanguage: 'en',
    });
    expect(controller.getState().isAuthenticated).toBe(false);
  });

  it('auto-verifies email token once on /verify-email without re-submitting on language toggle', async () => {
    await setAppLanguage('en', { persist: false });
    const user = userEvent.setup();
    const verifySpy = vi.fn();

    const controller = createAuthSessionController({
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/refresh')) {
          return errResponse('UNAUTHORIZED', 'No session', 401);
        }
        if (url.endsWith('/api/v1/auth/verify-email')) {
          verifySpy(JSON.parse(String(init?.body)));
          return okResponse({ message: 'Verified' });
        }
        return okResponse({});
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[`${ROUTES.VERIFY_EMAIL}?token=valid_verification_token_123456`]}
        authController={controller}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Email verified')).toBeInTheDocument();
    });
    expect(verifySpy).toHaveBeenCalledTimes(1);

    // Toggling language to Arabic MUST re-translate UI without re-calling single-use verify endpoint.
    await user.click(screen.getByRole('button', { name: 'التبديل إلى العربية' }));
    await waitFor(() => {
      expect(screen.getByText('تم تفعيل البريد الإلكتروني')).toBeInTheDocument();
    });
    expect(verifySpy).toHaveBeenCalledTimes(1);
  });

  it('handles forgot password, malformed ?token=short feedback on /reset-password, and valid password reset', async () => {
    await setAppLanguage('en', { persist: false });
    const user = userEvent.setup();

    const controllerForgot = createAuthSessionController({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/refresh')) {
          return errResponse('UNAUTHORIZED', 'No session', 401);
        }
        if (url.endsWith('/api/v1/auth/forgot-password')) {
          return okResponse({ message: 'Sent' });
        }
        return okResponse({});
      },
      lockManager: mockLockManager,
    });

    const { unmount: unmountForgot } = render(
      <App
        router="memory"
        initialEntries={[ROUTES.FORGOT_PASSWORD]}
        authController={controllerForgot}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Reset your password' }),
      ).toBeInTheDocument();
    });
    await user.type(screen.getByLabelText(/Email address/), 'tarek@robotics.example');
    await user.click(screen.getByRole('button', { name: 'Send reset link' }));
    await waitFor(() => {
      expect(
        screen.getByText(
          /If an account exists for that email address, you will receive password reset instructions/,
        ),
      ).toBeInTheDocument();
    });
    unmountForgot();

    // Malformed ?token=short must surface visible invalid-token error AND expose the token field.
    const resetSpy = vi.fn();
    const controllerReset = createAuthSessionController({
      fetchImpl: async (input, init) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/refresh')) {
          return errResponse('UNAUTHORIZED', 'No session', 401);
        }
        if (url.endsWith('/api/v1/auth/reset-password')) {
          resetSpy(JSON.parse(String(init?.body)));
          return okResponse({ message: 'Updated' });
        }
        return okResponse({});
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[`${ROUTES.RESET_PASSWORD}?token=short`]}
        authController={controllerReset}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Choose a new password' }),
      ).toBeInTheDocument();
    });
    expect(screen.getByText('Verification token is invalid.')).toBeInTheDocument();

    const tokenInput = screen.getByLabelText(/Reset token/);
    await user.clear(tokenInput);
    await user.type(tokenInput, 'valid_reset_token_123456');
    await user.type(screen.getByLabelText(/^New password/), 'NewStrongPass99');
    await user.type(screen.getByLabelText(/Confirm new password/), 'NewStrongPass99');
    await user.click(screen.getByRole('button', { name: 'Update password' }));

    await waitFor(() => {
      expect(screen.getByText('Password updated')).toBeInTheDocument();
    });
    expect(resetSpy).toHaveBeenCalledWith({
      token: 'valid_reset_token_123456',
      newPassword: 'NewStrongPass99',
    });
  });
});

describe('Account portal pages (Profile, Security, Saved Addresses)', () => {
  it('updates profile fields via PATCH /api/v1/users/me and refreshes user session', async () => {
    const user = userEvent.setup();
    let currentUser: PublicUserDto = { ...baseUser };
    const patchSpy = vi.fn();

    const controller = createAuthSessionController({
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url.endsWith('/api/v1/auth/refresh')) {
          return okResponse({ ...baseSession, user: currentUser });
        }
        if (url.endsWith('/api/v1/users/me') && method === 'PATCH') {
          const patch = JSON.parse(String(init?.body)) as Partial<PublicUserDto>;
          patchSpy(patch);
          currentUser = { ...currentUser, ...patch };
          return okResponse(currentUser);
        }
        if (url.endsWith('/api/v1/auth/me')) {
          const me: AuthUserMeDto = {
            ...currentUser,
            permissions: [...baseSession.permissions],
            addresses: [],
          };
          return okResponse(me);
        }
        return okResponse({});
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[ROUTES.ACCOUNT_PROFILE]}
        authController={controller}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Profile' }),
      ).toBeInTheDocument();
    });

    const firstNameInput = screen.getByLabelText(/First name/);
    await user.clear(firstNameInput);
    await user.type(firstNameInput, 'Youssef');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await waitFor(() => {
      expect(patchSpy).toHaveBeenCalledWith({ firstName: 'Youssef' });
    });
    expect(
      await screen.findByText('Profile updated successfully.'),
    ).toBeInTheDocument();
  });

  it('manages saved addresses CRUD lifecycle (create, edit & clear optional fields, set default, delete with confirmation)', async () => {
    const user = userEvent.setup();
    const patchPayloads: Array<{ url: string; body: Record<string, unknown> }> = [];
    let addresses: SavedAddressDto[] = [
      {
        id: '507f1f77bcf86cd799439088',
        label: 'Home',
        recipientName: 'Tarek Nabil',
        phone: '+201012345678',
        line1: '10 Nile Corniche',
        line2: 'Floor 4, Apt 12',
        city: 'Maadi',
        state: 'Cairo',
        postalCode: '11728',
        country: 'Egypt',
        isDefault: true,
      },
    ];

    const controller = createAuthSessionController({
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url.endsWith('/api/v1/auth/refresh')) {
          return okResponse(baseSession);
        }
        if (url.endsWith('/api/v1/users/me/addresses') && method === 'GET') {
          return okResponse(addresses);
        }
        if (url.endsWith('/api/v1/users/me/addresses') && method === 'POST') {
          const body = JSON.parse(String(init?.body)) as Omit<SavedAddressDto, 'id'>;
          const created: SavedAddressDto = {
            ...body,
            id: '507f1f77bcf86cd799439099',
            isDefault: Boolean(body.isDefault),
          };
          addresses = [...addresses, created];
          return okResponse(created, 201);
        }
        if (url.includes('/api/v1/users/me/addresses/') && method === 'PATCH') {
          const addrId = url.split('/').pop()!;
          const body = JSON.parse(String(init?.body)) as Partial<SavedAddressDto>;
          patchPayloads.push({ url, body: body as Record<string, unknown> });
          addresses = addresses.map((addr) => {
            if (addr.id !== addrId) {
              return body.isDefault ? { ...addr, isDefault: false } : addr;
            }
            const next: SavedAddressDto = {
              ...addr,
              ...body,
            };
            if (body.line2 === '') delete next.line2;
            if (body.postalCode === '') delete next.postalCode;
            return next;
          });
          const updated = addresses.find((a) => a.id === addrId)!;
          return okResponse(updated, 200);
        }
        if (url.includes('/api/v1/users/me/addresses/') && method === 'DELETE') {
          const addrId = url.split('/').pop()!;
          addresses = addresses.filter((a) => a.id !== addrId);
          return okResponse({ message: 'Deleted' });
        }
        return okResponse({});
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[ROUTES.ACCOUNT_ADDRESSES]}
        authController={controller}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Home')).toBeInTheDocument();
    });
    expect(screen.getByText('Floor 4, Apt 12')).toBeInTheDocument();

    // 1. Edit existing address and clear optional `line2` and `postalCode`.
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    expect(
      screen.getByRole('dialog', { name: 'Edit address' }),
    ).toBeInTheDocument();
    await user.clear(screen.getByLabelText(/Apartment \/ Building/));
    await user.clear(screen.getByLabelText(/Postal code/));
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(screen.queryByText('Floor 4, Apt 12')).not.toBeInTheDocument();
    });
    expect(patchPayloads[0]?.body).toMatchObject({
      line2: '',
      postalCode: '',
    });

    // 2. Create a second non-default address via POST.
    await user.click(screen.getByRole('button', { name: 'Add new address' }));
    await user.type(screen.getByLabelText(/Address label/), 'Lab Office');
    await user.type(screen.getByLabelText(/Recipient name/), 'Tarek Nabil');
    await user.type(screen.getByLabelText(/Recipient phone/), '+201012345678');
    await user.type(screen.getByLabelText(/Street address/), '15 Smart Village Rd');
    await user.type(screen.getByLabelText(/Governorate/), 'Giza');
    await user.type(screen.getByLabelText(/City/), '6th of October');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(screen.getByText('Lab Office')).toBeInTheDocument();
    });

    // 3. Promote second address to default via PATCH { isDefault: true }.
    await user.click(screen.getByRole('button', { name: 'Set as default' }));
    await waitFor(() => {
      expect(patchPayloads[1]?.body).toEqual({ isDefault: true });
    });

    // 4. Delete an address via ConfirmDialog.
    await user.click(screen.getAllByRole('button', { name: 'Delete' })[0]!);
    expect(
      screen.getByRole('dialog', { name: 'Delete saved address' }),
    ).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Delete' }).pop()!);

    await waitFor(() => {
      expect(screen.queryByText('Home')).not.toBeInTheDocument();
    });
  });

  it('changes password and supports signing out from all devices on SecurityPage', async () => {
    const user = userEvent.setup();
    const changePasswordSpy = vi.fn();
    const logoutAllSpy = vi.fn();

    const controller = createAuthSessionController({
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url.endsWith('/api/v1/auth/refresh')) {
          return okResponse(baseSession);
        }
        if (url.endsWith('/api/v1/users/me/password') && method === 'PATCH') {
          changePasswordSpy(JSON.parse(String(init?.body)));
          return okResponse({ message: 'Password changed' });
        }
        return okResponse({});
      },
      lockManager: mockLockManager,
    });

    const { unmount } = render(
      <App
        router="memory"
        initialEntries={[ROUTES.ACCOUNT_SECURITY]}
        authController={controller}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Security & Password' }),
      ).toBeInTheDocument();
    });

    await user.type(screen.getByLabelText(/Current password/), 'OldPass123');
    await user.type(screen.getByLabelText(/^New password/), 'NewPass456');
    await user.type(screen.getByLabelText(/Confirm new password/), 'NewPass456');
    await user.click(screen.getByRole('button', { name: 'Change password' }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Sign in' }),
      ).toBeInTheDocument();
    });
    expect(changePasswordSpy).toHaveBeenCalledWith({
      currentPassword: 'OldPass123',
      newPassword: 'NewPass456',
    });
    expect(controller.getState().isAuthenticated).toBe(false);
    unmount();

    // Sign out from all devices flow
    const controller2 = createAuthSessionController({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/refresh')) {
          return okResponse(baseSession);
        }
        if (url.endsWith('/api/v1/auth/logout-all')) {
          logoutAllSpy();
          return okResponse({ message: 'All sessions revoked' });
        }
        return okResponse({});
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[ROUTES.ACCOUNT_SECURITY]}
        authController={controller2}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Sign out from all devices' }),
      ).toBeInTheDocument();
    });

    await user.click(
      screen.getByRole('button', { name: 'Sign out from all devices' }),
    );
    expect(
      screen.getByRole('dialog', { name: 'Sign out from all devices?' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Confirm' }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Sign in' }),
      ).toBeInTheDocument();
    });
    expect(logoutAllSpy).toHaveBeenCalledTimes(1);
    expect(controller2.getState().isAuthenticated).toBe(false);
  });
});
