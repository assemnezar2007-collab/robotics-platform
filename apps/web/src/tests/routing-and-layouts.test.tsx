import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  PERMISSIONS,
  ROLE_PERMISSIONS,
  type AuthSessionResponseDto,
  type AssignableRole,
  type Permission,
} from '@robotics-platform/shared';
import { App } from '../App';
import {
  ROUTES,
  sanitizeRedirectPath,
} from '../app/router/routes.constants';
import {
  createAuthSessionController,
  type LockManagerLike,
} from '../auth';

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
      meta: { requestId: 'req-route-test' },
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

function unauthenticatedResponse(): Response {
  return new Response(
    JSON.stringify({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Not signed in' },
      meta: { requestId: 'req-route-unauth' },
    }),
    { status: 401, headers: { 'Content-Type': 'application/json' } },
  );
}

function createSessionForRoles(
  roles: AssignableRole[],
  permissions?: Permission[],
): AuthSessionResponseDto {
  const effectivePermissions =
    permissions ??
    Array.from(
      new Set(roles.flatMap((role) => [...ROLE_PERMISSIONS[role]])),
    );
  return {
    user: {
      id: '507f1f77bcf86cd799439011',
      email: 'engineer@robotics.example',
      firstName: 'Laila',
      lastName: 'Hassan',
      roles,
      preferredLanguage: 'en',
      status: 'active',
      isEmailVerified: true,
      lastLoginAt: '2026-12-28T10:00:00.000Z',
      createdAt: '2026-12-01T10:00:00.000Z',
      updatedAt: '2026-12-28T10:00:00.000Z',
    },
    permissions: effectivePermissions,
    token: {
      accessToken: 'jwt-test-token',
      tokenType: 'Bearer',
      expiresIn: 900,
    },
  };
}

describe('Route constants, layout shells, and RBAC route guards', () => {
  it('sanitizes redirect paths strictly against open-redirect payloads and auth loops', () => {
    expect(sanitizeRedirectPath('/account/addresses')).toBe('/account/addresses');
    expect(sanitizeRedirectPath('/courses?track=ros2#kit')).toBe(
      '/courses?track=ros2#kit',
    );
    expect(sanitizeRedirectPath('//evil.example/steal')).toBe(
      ROUTES.ACCOUNT_PROFILE,
    );
    expect(sanitizeRedirectPath('https://evil.example')).toBe(
      ROUTES.ACCOUNT_PROFILE,
    );
    expect(sanitizeRedirectPath('javascript:alert(1)')).toBe(
      ROUTES.ACCOUNT_PROFILE,
    );
    expect(sanitizeRedirectPath('/\\evil.example')).toBe(
      ROUTES.ACCOUNT_PROFILE,
    );
    expect(sanitizeRedirectPath(ROUTES.LOGIN)).toBe(ROUTES.ACCOUNT_PROFILE);
    expect(sanitizeRedirectPath(`${ROUTES.LOGIN}/`)).toBe(ROUTES.ACCOUNT_PROFILE);
    expect(sanitizeRedirectPath(ROUTES.REGISTER)).toBe(ROUTES.ACCOUNT_PROFILE);
    expect(sanitizeRedirectPath(undefined)).toBe(ROUTES.ACCOUNT_PROFILE);
  });

  it('redirects unauthenticated visitors from protected account routes to /login', async () => {
    const controller = createAuthSessionController({
      fetchImpl: async () => unauthenticatedResponse(),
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
        screen.getByRole('heading', { level: 1, name: 'تسجيل الدخول' }),
      ).toBeInTheDocument();
    });
  });

  it('blocks student/customer users from /instructor and /admin via /forbidden while granting /account', async () => {
    const session = createSessionForRoles(['student', 'customer']);
    const controller = createAuthSessionController({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/refresh')) {
          return okResponse(session);
        }
        return okResponse([]);
      },
      lockManager: mockLockManager,
    });

    const { unmount } = render(
      <App
        router="memory"
        initialEntries={[ROUTES.ADMIN]}
        authController={controller}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Access denied' }),
      ).toBeInTheDocument();
    });
    unmount();

    const controller2 = createAuthSessionController({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/refresh')) {
          return okResponse(session);
        }
        return okResponse([]);
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[ROUTES.INSTRUCTOR]}
        authController={controller2}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Access denied' }),
      ).toBeInTheDocument();
    });

    const controller3 = createAuthSessionController({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/refresh')) {
          return okResponse(session);
        }
        return okResponse([]);
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[ROUTES.ACCOUNT]}
        authController={controller3}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Account Overview' }),
      ).toBeInTheDocument();
    });
  });

  it('allows instructor to access /instructor and admin to access /admin and shows surface links in StorefrontLayout', async () => {
    const user = userEvent.setup();
    const instructorSession = createSessionForRoles(['instructor', 'student', 'customer']);
    const instructorController = createAuthSessionController({
      fetchImpl: async (input) => {
        if (String(input).endsWith('/api/v1/auth/refresh')) {
          return okResponse(instructorSession);
        }
        return okResponse({});
      },
      lockManager: mockLockManager,
    });

    const { unmount } = render(
      <App
        router="memory"
        initialEntries={[ROUTES.HOME]}
        authController={instructorController}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('link', { name: 'Instructor Studio' }),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole('link', { name: 'Admin Console' }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Instructor Studio' }));
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Instructor Studio' }),
      ).toBeInTheDocument();
    });
    unmount();

    const adminSession = createSessionForRoles(['admin'], [
      PERMISSIONS.USERS_READ_ANY,
      PERMISSIONS.ROLES_READ_ANY,
      PERMISSIONS.AUDIT_READ_ANY,
    ]);
    const adminController = createAuthSessionController({
      fetchImpl: async (input) => {
        if (String(input).endsWith('/api/v1/auth/refresh')) {
          return okResponse(adminSession);
        }
        return okResponse({});
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[ROUTES.ADMIN]}
        authController={adminController}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', {
          level: 1,
          name: 'Admin Operations Dashboard',
        }),
      ).toBeInTheDocument();
    });
  });

  it('redirects authenticated users away from guest-only /login to /account/profile', async () => {
    const session = createSessionForRoles(['student', 'customer']);
    const controller = createAuthSessionController({
      fetchImpl: async (input) => {
        if (String(input).endsWith('/api/v1/auth/refresh')) {
          return okResponse(session);
        }
        return okResponse({});
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[ROUTES.LOGIN]}
        authController={controller}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Profile' }),
      ).toBeInTheDocument();
    });
  });

  it('renders localized 404 NotFoundPage for unknown routes', async () => {
    const controller = createAuthSessionController({
      fetchImpl: async () => unauthenticatedResponse(),
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={['/does-not-exist']}
        authController={controller}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'الصفحة غير موجودة' }),
      ).toBeInTheDocument();
    });
  });
});
