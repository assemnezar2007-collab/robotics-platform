import { expect, test } from '@playwright/test';

const API_BASE_URL = process.env.E2E_API_URL ?? 'http://127.0.0.1:4000/api/v1';

test.describe('Phase 8 End-to-End Platform Journey (RTL/LTR + Store + LMS + Admin)', () => {
  test('verifies Arabic RTL default storefront, language switch to English LTR, and public certificate verification route', async ({
    page,
  }) => {
    await page.goto('/');

    // Default UI language is Arabic (RTL) per locked V1 decision
    await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');

    // Switch to English (LTR)
    await page.getByRole('button', { name: 'Switch to English' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.locator('html')).toHaveAttribute('dir', 'ltr');

    // Navigate to Hardware Store & Courses Catalog
    await page.getByRole('link', { name: 'Hardware Store' }).click();
    await expect(page).toHaveURL(/\/store$/);

    await page.getByRole('link', { name: 'Courses' }).click();
    await expect(page).toHaveURL(/\/courses$/);

    // Verify public certificate lookup handles unknown code cleanly without leaking internal errors
    await page.goto('/certificates/verify/RP-2026-NONEXISTENT');
    await expect(page.getByRole('main')).toBeVisible();
  });

  test('verifies API security headers and public settings contract from live backend', async ({
    request,
  }) => {
    const healthRes = await request.get(`${API_BASE_URL}/health/live`);
    expect(healthRes.status()).toBe(200);
    expect(healthRes.headers()['x-powered-by']).toBeUndefined();
    expect(healthRes.headers()['x-content-type-options']).toBe('nosniff');
    expect(healthRes.headers()['content-security-policy']).toContain(
      "default-src 'none'",
    );

    const settingsRes = await request.get(`${API_BASE_URL}/settings/public`);
    expect(settingsRes.status()).toBe(200);
    const body = (await settingsRes.json()) as {
      success: boolean;
      data: { currency: string; enabledPaymentMethods: Array<{ method: string }> };
    };
    expect(body.success).toBe(true);
    expect(body.data.currency).toBe('EGP');
    expect(body.data.enabledPaymentMethods.length).toBeGreaterThanOrEqual(1);
  });

  test('redirects unauthenticated visitors from protected /checkout, /account, /instructor, and /admin routes to /login', async ({
    page,
  }) => {
    for (const protectedRoute of [
      '/checkout',
      '/account/profile',
      '/instructor',
      '/admin',
    ]) {
      await page.goto(protectedRoute);
      await expect(page).toHaveURL(/\/login/);
    }
  });
});
