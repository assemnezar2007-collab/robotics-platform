import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  ALL_PERMISSIONS,
  PERMISSIONS,
  type AuthSessionResponseDto,
  type CategoryDto,
  type InventoryMovementDto,
  type InventoryRecordDto,
  type PublicProductDto,
} from '@robotics-platform/shared';
import { App } from '../App';
import { ROUTES } from '../app/router/routes.constants';
import {
  createAuthSessionController,
  type LockManagerLike,
} from '../auth';
import { setAppLanguage } from '../i18n';
import { isSafeAssetUrl } from '../lib/safe-url';

const mockLockManager: LockManagerLike = {
  async request<T>(
    _name: string,
    _options: { mode: 'exclusive' | 'shared' },
    callback: (lock: unknown) => Promise<T> | T,
  ): Promise<T> {
    return callback({});
  },
};

function okResponse(data: unknown, status = 200, pagination?: unknown): Response {
  return new Response(
    JSON.stringify({
      success: true,
      data,
      meta: {
        requestId: 'req-cat-test',
        ...(pagination ? { pagination } : {}),
      },
    }),
    { status, headers: { 'Content-Type': 'application/json' } },
  );
}

function unauthResponse(): Response {
  return new Response(
    JSON.stringify({
      success: false,
      error: { code: 'UNAUTHORIZED', message: 'Not signed in' },
      meta: { requestId: 'req-unauth' },
    }),
    { status: 401, headers: { 'Content-Type': 'application/json' } },
  );
}

const adminSession: AuthSessionResponseDto = {
  user: {
    id: '507f1f77bcf86cd799439011',
    email: 'admin@robotics.example',
    firstName: 'Hossam',
    lastName: 'Admin',
    roles: ['admin'],
    preferredLanguage: 'en',
    status: 'active',
    isEmailVerified: true,
    lastLoginAt: '2026-12-28T10:00:00.000Z',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-28T10:00:00.000Z',
  },
  permissions: [...ALL_PERMISSIONS],
  token: {
    accessToken: 'jwt-admin-token',
    tokenType: 'Bearer',
    expiresIn: 900,
  },
};

const sampleCategories: CategoryDto[] = [
  {
    id: '507f1f77bcf86cd799439021',
    type: 'product',
    name: 'Microcontrollers',
    nameAr: 'المتحكمات الدقيقة',
    slug: 'microcontrollers',
    description: null,
    descriptionAr: null,
    iconUrl: null,
    parentId: null,
    ancestors: [],
    sortOrder: 0,
    isActive: true,
    createdAt: '2026-12-28T10:00:00.000Z',
    updatedAt: '2026-12-28T10:00:00.000Z',
  },
];

const sampleProduct: PublicProductDto = {
  id: '507f1f77bcf86cd799439031',
  name: 'ESP32-S3 DevKitC',
  nameAr: 'لوحة تطوير ESP32-S3',
  slug: 'esp32-s3-devkitc',
  productType: 'physical',
  brand: 'Espressif',
  mpn: 'ESP32-S3-DEVKITC-1',
  categoryId: '507f1f77bcf86cd799439021',
  shortDescription: 'Dual-core Wi-Fi & BLE development board',
  shortDescriptionAr: 'لوحة تطوير ثنائية النواة تدعم Wi-Fi و BLE',
  description: 'Engineering development kit with 16MB flash and USB-OTG.',
  descriptionAr: 'طقم تطوير هندسي بذاكرة فلاش 16 ميجابايت.',
  images: [],
  datasheetUrl: 'https://example.com/esp32-s3-datasheet.pdf',
  pinoutImageUrl: null,
  specs: [
    { group: 'MCU', key: 'Voltage', value: '3.3', unit: 'V' },
    { group: 'Memory', key: 'Flash', value: '16', unit: 'MB' },
  ],
  bundleCourseIds: [],
  relatedCourseIds: ['507f1f77bcf86cd799439041'],
  optionDefinitions: [],
  minPrice: 45000,
  maxPrice: 55000,
  currency: 'EGP',
  status: 'active',
  availability: 'in_stock',
  inStock: true,
  stats: { averageRating: 4.8, reviewCount: 12, totalSold: 85 },
  tags: ['esp32', 'wifi'],
  variants: [
    {
      id: '507f1f77bcf86cd799439051',
      productId: '507f1f77bcf86cd799439031',
      sku: 'ESP32-S3-8MB',
      barcode: null,
      title: '8MB Flash / Unsoldered',
      attributes: { Flash: '8MB' },
      price: 45000,
      compareAtPrice: null,
      currency: 'EGP',
      weightGrams: 35,
      dimensionsCm: null,
      imageUrl: null,
      isDefault: true,
      isActive: true,
      availability: 'in_stock',
      inStock: true,
      createdAt: '2026-12-28T10:00:00.000Z',
      updatedAt: '2026-12-28T10:00:00.000Z',
    },
    {
      id: '507f1f77bcf86cd799439052',
      productId: '507f1f77bcf86cd799439031',
      sku: 'ESP32-S3-16MB',
      barcode: null,
      title: '16MB Flash / Pre-soldered',
      attributes: { Flash: '16MB' },
      price: 55000,
      compareAtPrice: 62000,
      currency: 'EGP',
      weightGrams: 40,
      dimensionsCm: null,
      imageUrl: null,
      isDefault: false,
      isActive: true,
      availability: 'low_stock',
      inStock: true,
      createdAt: '2026-12-28T10:00:00.000Z',
      updatedAt: '2026-12-28T10:00:00.000Z',
    },
  ],
  createdAt: '2026-12-28T10:00:00.000Z',
  updatedAt: '2026-12-28T10:00:00.000Z',
};

describe('Asset URL sanitizer & Phase 2 Storefront Catalog / Product Detail', () => {
  it('blocks unsafe javascript:, data:, and protocol-relative asset URLs', () => {
    expect(isSafeAssetUrl('https://cdn.example.com/datasheet.pdf')).toBe(true);
    expect(isSafeAssetUrl('/api/v1/storage/local/public/img.png')).toBe(true);
    expect(isSafeAssetUrl('javascript:alert(1)')).toBe(false);
    expect(isSafeAssetUrl('data:text/html,<script>alert(1)</script>')).toBe(
      false,
    );
    expect(isSafeAssetUrl('//evil.example/x.pdf')).toBe(false);
  });

  it('renders HardwareStorePage, filters by category, navigates to ProductDetailPage, and hides unsafe datasheet URLs', async () => {
    await setAppLanguage('en', { persist: false });
    const user = userEvent.setup();
    const productQueryUrls: string[] = [];

    const controller = createAuthSessionController({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/refresh')) {
          return unauthResponse();
        }
        if (url.includes('/api/v1/categories')) {
          return okResponse(sampleCategories);
        }
        if (url.includes('/api/v1/products/esp32-s3-devkitc')) {
          return okResponse(sampleProduct);
        }
        if (url.includes('/api/v1/products/unsafe-board')) {
          return okResponse({
            ...sampleProduct,
            slug: 'unsafe-board',
            datasheetUrl: 'javascript:alert(1)',
          });
        }
        if (url.includes('/api/v1/products')) {
          productQueryUrls.push(url);
          return okResponse([sampleProduct]);
        }
        return okResponse([]);
      },
      lockManager: mockLockManager,
    });

    const { unmount } = render(
      <App
        router="memory"
        initialEntries={[ROUTES.STORE]}
        authController={controller}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('ESP32-S3 DevKitC')).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: 'Microcontrollers' }));
    await waitFor(() => {
      expect(
        productQueryUrls.some((u) => u.includes('categorySlug=microcontrollers')),
      ).toBe(true);
    });

    await user.click(screen.getByRole('link', { name: 'View specs & options' }));
    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'ESP32-S3 DevKitC' }),
      ).toBeInTheDocument();
    });

    expect(screen.getByText(/ESP32-S3-8MB/)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Download Technical Datasheet/ }),
    ).toHaveAttribute('href', 'https://example.com/esp32-s3-datasheet.pdf');

    await user.click(
      screen.getByRole('button', { name: /16MB Flash \/ Pre-soldered/ }),
    );
    expect(screen.getByText(/ESP32-S3-16MB/)).toBeInTheDocument();
    expect(screen.getByText('Low Stock')).toBeInTheDocument();
    unmount();

    // Unsafe javascript: datasheet URL must NOT render an anchor link
    const controller2 = createAuthSessionController({
      fetchImpl: async (input) => {
        const url = String(input);
        if (url.endsWith('/api/v1/auth/refresh')) return unauthResponse();
        if (url.includes('/api/v1/products/unsafe-board')) {
          return okResponse({
            ...sampleProduct,
            slug: 'unsafe-board',
            datasheetUrl: 'javascript:alert(1)',
          });
        }
        return okResponse([]);
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={['/store/unsafe-board']}
        authController={controller2}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'ESP32-S3 DevKitC' }),
      ).toBeInTheDocument();
    });
    expect(
      screen.queryByRole('link', { name: /Download Technical Datasheet/ }),
    ).not.toBeInTheDocument();
  });
});

describe('Phase 2 Admin Catalog Manager, Inventory Dashboard & RBAC Guards', () => {
  it('enforces per-route RBAC on /admin/products and /admin/inventory', async () => {
    const auditOnlySession: AuthSessionResponseDto = {
      ...adminSession,
      permissions: [PERMISSIONS.AUDIT_READ_ANY],
    };

    const controller = createAuthSessionController({
      fetchImpl: async (input) => {
        if (String(input).endsWith('/api/v1/auth/refresh')) {
          return okResponse(auditOnlySession);
        }
        return okResponse([]);
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[ROUTES.ADMIN_PRODUCTS]}
        authController={controller}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Access denied' }),
      ).toBeInTheDocument();
    });
  });

  it('supports AdminProductsPage create, edit, and add variant with exact EGP-to-piasters conversion', async () => {
    const user = userEvent.setup();
    const createProdSpy = vi.fn();
    const updateProdSpy = vi.fn();
    const createVarSpy = vi.fn();
    let productsList: PublicProductDto[] = [sampleProduct];

    const controller = createAuthSessionController({
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url.endsWith('/api/v1/auth/refresh')) {
          return okResponse(adminSession);
        }
        if (url.includes('/api/v1/categories')) {
          return okResponse(sampleCategories);
        }
        if (url.includes('/variants') && method === 'POST') {
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          createVarSpy(body);
          return okResponse(
            {
              ...sampleProduct.variants![0]!,
              sku: body.sku,
              title: body.title,
              price: body.price,
              costPrice: body.costPrice,
              onHand: body.initialStock,
              reserved: 0,
              available: body.initialStock,
              lowStockThreshold: body.lowStockThreshold,
              warehouseLocation: body.warehouseLocation,
              allowBackorder: false,
            },
            201,
          );
        }
        if (url.includes('/api/v1/products/') && method === 'PATCH') {
          const body = JSON.parse(String(init?.body)) as Partial<PublicProductDto>;
          updateProdSpy(body);
          productsList = productsList.map((p) => ({
            ...p,
            ...body,
          }));
          const updated = productsList[0]!;
          return okResponse(
            {
              ...updated,
              variants: (updated.variants ?? []).map((v) => ({
                ...v,
                costPrice: 30000,
                onHand: 10,
                reserved: 0,
                available: 10,
                lowStockThreshold: 5,
                warehouseLocation: 'MAIN',
                allowBackorder: false,
              })),
            },
            200,
          );
        }
        if (url.includes('/api/v1/products') && method === 'POST') {
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
          createProdSpy(body);
          const created = { ...sampleProduct, id: '507f1f77bcf86cd799439039', name: String(body.name), slug: String(body.slug) };
          productsList = [...productsList, created];
          return okResponse(created, 201);
        }
        if (url.includes('/api/v1/products')) {
          return okResponse(productsList);
        }
        return okResponse([]);
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[ROUTES.ADMIN_PRODUCTS]}
        authController={controller}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('ESP32-S3 DevKitC')).toBeInTheDocument();
    });

    // 1. Edit existing product
    await user.click(screen.getByRole('button', { name: 'Edit' }));
    expect(
      screen.getByRole('dialog', { name: 'Edit Product' }),
    ).toBeInTheDocument();
    const nameInput = screen.getByLabelText(/English Name/);
    await user.clear(nameInput);
    await user.type(nameInput, 'ESP32-S3 DevKitC Rev 2');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(updateProdSpy).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'ESP32-S3 DevKitC Rev 2' }),
      );
    });

    // 2. Add variant with exact EGP -> piasters conversion (249.50 -> 24950)
    await user.click(screen.getByRole('button', { name: 'Add SKU Variant' }));
    await user.type(screen.getByLabelText(/SKU Code/), 'STM32-F411-PRO');
    await user.type(screen.getByLabelText(/Variant Title/), 'BlackPill Pro');
    await user.type(screen.getByLabelText(/Selling Price \(EGP\)/), '249.50');
    await user.clear(screen.getByLabelText(/Cost Price/));
    await user.type(screen.getByLabelText(/Cost Price/), '150.25');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(createVarSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          sku: 'STM32-F411-PRO',
          price: 24950,
          costPrice: 15025,
        }),
      );
    });
  });

  it('syncs negative sign for damage_writeoff on AdminInventoryPage and displays localized ledger types', async () => {
    const user = userEvent.setup();
    const adjustSpy = vi.fn();

    let inventoryRecords: InventoryRecordDto[] = [
      {
        id: '507f1f77bcf86cd799439061',
        variantId: '507f1f77bcf86cd799439051',
        productId: '507f1f77bcf86cd799439031',
        sku: 'ESP32-S3-8MB',
        onHand: 15,
        reserved: 1,
        available: 14,
        lowStockThreshold: 5,
        isLowStock: false,
        warehouseLocation: 'BIN-A1',
        allowBackorder: false,
        version: 1,
        updatedAt: '2026-12-28T10:00:00.000Z',
      },
    ];

    const movements: InventoryMovementDto[] = [
      {
        id: '507f1f77bcf86cd799439071',
        variantId: '507f1f77bcf86cd799439051',
        sku: 'ESP32-S3-8MB',
        type: 'damage_writeoff',
        quantityDelta: -10,
        onHandAfter: 5,
        reservedAfter: 1,
        referenceType: 'manual',
        referenceId: null,
        reason: 'ESD damaged batch',
        actorId: adminSession.user.id,
        createdAt: '2026-12-28T12:00:00.000Z',
      },
    ];

    const controller = createAuthSessionController({
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url.endsWith('/api/v1/auth/refresh')) {
          return okResponse(adminSession);
        }
        if (url.includes('/movements')) {
          return okResponse(movements);
        }
        if (url.includes('/adjust') && method === 'POST') {
          const body = JSON.parse(String(init?.body)) as {
            type: string;
            quantityDelta: number;
            reason: string;
          };
          adjustSpy(body);
          inventoryRecords = [
            {
              ...inventoryRecords[0]!,
              onHand: inventoryRecords[0]!.onHand + body.quantityDelta,
              available: inventoryRecords[0]!.available + body.quantityDelta,
              isLowStock: true,
            },
          ];
          return okResponse(inventoryRecords[0]);
        }
        if (url.includes('/api/v1/inventory')) {
          return okResponse(inventoryRecords);
        }
        return okResponse([]);
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[ROUTES.ADMIN_INVENTORY]}
        authController={controller}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('ESP32-S3-8MB')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Restock / Adjust' }));
    await user.selectOptions(
      screen.getByLabelText(/Movement Type/),
      'damage_writeoff',
    );
    // Switching to damage_writeoff auto-syncs default '10' to '-10'
    expect(screen.getByLabelText(/Quantity Delta/)).toHaveValue(-10);

    await user.type(screen.getByLabelText(/Audit Reason/), 'ESD damaged batch');
    await user.click(
      screen.getByRole('button', { name: 'Apply Atomic Adjustment' }),
    );

    await waitFor(() => {
      expect(adjustSpy).toHaveBeenCalledWith({
        type: 'damage_writeoff',
        quantityDelta: -10,
        reason: 'ESD damaged batch',
      });
    });

    // Open Movement Ledger modal and verify localized label (not raw 'damage_writeoff')
    await user.click(screen.getByRole('button', { name: 'Movement Ledger' }));
    await waitFor(() => {
      expect(screen.getByText('Damage Write-Off')).toBeInTheDocument();
    });
    expect(screen.queryByText('damage_writeoff')).not.toBeInTheDocument();
  });

  it('creates and edits categories with Zod validation on AdminCategoriesPage', async () => {
    const user = userEvent.setup();
    const patchSpy = vi.fn();
    let cats: CategoryDto[] = [...sampleCategories];

    const controller = createAuthSessionController({
      fetchImpl: async (input, init) => {
        const url = String(input);
        const method = init?.method ?? 'GET';
        if (url.endsWith('/api/v1/auth/refresh')) {
          return okResponse(adminSession);
        }
        if (url.includes('/api/v1/categories/') && method === 'PATCH') {
          const body = JSON.parse(String(init?.body)) as Partial<CategoryDto>;
          patchSpy(body);
          cats = cats.map((c) => ({ ...c, ...body }));
          return okResponse(cats[0], 200);
        }
        if (url.includes('/api/v1/categories')) {
          return okResponse(cats);
        }
        return okResponse([]);
      },
      lockManager: mockLockManager,
    });

    render(
      <App
        router="memory"
        initialEntries={[ROUTES.ADMIN_CATEGORIES]}
        authController={controller}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText('Microcontrollers')).toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: 'Edit' }));
    const nameInput = screen.getByLabelText(/English Name/);
    await user.clear(nameInput);
    await user.type(nameInput, 'A'); // Too short (< 2 chars)
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(patchSpy).not.toHaveBeenCalled();

    await user.clear(nameInput);
    await user.type(nameInput, 'Embedded MCUs');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => {
      expect(patchSpy).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Embedded MCUs' }),
      );
    });
  });
});
