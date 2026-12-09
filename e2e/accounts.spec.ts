import { test, expect } from 'playwright/test';
import { seedAuth, mockApi } from './helpers';

test.beforeEach(async ({ page }) => {
    await seedAuth(page);
    await mockApi(page);
});

test('accounts page shows title and account rows', async ({ page }) => {
    await page.goto('/settings/accounts');

    await expect(page.getByRole('heading', { name: 'Accounts' })).toBeVisible();
    await expect(page.getByText('Checking')).toBeVisible();
    await expect(page.getByText('Visa')).toBeVisible();
});

test('accounts page shows Add button when no row is selected', async ({ page }) => {
    await page.goto('/settings/accounts');

    await expect(page.getByRole('button', { name: /add/i })).toBeVisible();
});

test('Add button opens the add account dialog', async ({ page }) => {
    await page.goto('/settings/accounts');

    await page.getByRole('button', { name: /add/i }).click();

    await expect(page.getByRole('dialog')).toBeVisible();
});

test('selecting a row shows Edit and Delete buttons', async ({ page }) => {
    await page.goto('/settings/accounts');

    await page.getByText('Checking').click();

    await expect(page.getByRole('button', { name: /edit/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /delete/i })).toBeVisible();
});

test('Edit button opens the edit account dialog', async ({ page }) => {
    await page.goto('/settings/accounts');

    await page.getByText('Checking').click();
    await page.getByRole('button', { name: /edit/i }).click();

    await expect(page.getByRole('dialog')).toBeVisible();
});

test('confirming account delete shows success message', async ({ page }) => {
    await page.goto('/settings/accounts');

    await page.getByText('Checking').click();
    await page.getByRole('button', { name: /delete/i }).click();
    await page.getByRole('button', { name: 'Confirm' }).click();

    await expect(page.getByText(/account deleted/i)).toBeVisible();
});

test.describe('CPF account limits', () => {
    const cpfAccount = {
        id: 3, name: 'CPF', type: 'Retirement', issuerId: 1, balance: 10000.00, visible: true, sortOrder: 0,
        ordinaryRatio: 0.5677, specialRatio: 0.1891, medisaveRatio: 0.2432,
        basicHealthcareSum: 75500, fullRetirementSum: 213000,
    };

    test('new CPF account defaults to the 2026 limits', async ({ page }) => {
        await page.goto('/settings/accounts');
        await page.getByRole('button', { name: /add/i }).click();
        await page.getByRole('button', { name: 'Retirement' }).click();

        await expect(page.getByLabel('Basic Healthcare Sum')).toHaveValue('79,000');
        await expect(page.getByLabel('Full Retirement Sum')).toHaveValue('220,400');

        const request = page.waitForRequest((r) => r.url().endsWith('/api/account') && r.method() === 'POST');
        await page.getByRole('button', { name: 'Add Account' }).click();
        const body = (await request).postDataJSON();
        expect(body.basicHealthcareSum).toBe(79000);
        expect(body.fullRetirementSum).toBe(220400);
    });

    test('typed limits show thousands separators and submit as numbers', async ({ page }) => {
        await mockApi(page, { 'GET /api/account': [ cpfAccount ] });
        await page.goto('/settings/accounts');
        await page.getByText('CPF').first().click();
        await page.getByRole('button', { name: /edit/i }).click();

        await page.getByLabel('Basic Healthcare Sum').fill('79000');
        await page.getByLabel('Full Retirement Sum').fill('1234567');
        await expect(page.getByLabel('Basic Healthcare Sum')).toHaveValue('79,000');
        await expect(page.getByLabel('Full Retirement Sum')).toHaveValue('1,234,567');

        const request = page.waitForRequest((r) => r.url().endsWith('/api/account/3') && r.method() === 'PUT');
        await page.getByRole('button', { name: 'Edit Account' }).click();
        const body = (await request).postDataJSON();
        expect(body.basicHealthcareSum).toBe(79000);
        expect(body.fullRetirementSum).toBe(1234567);
    });

    test('blank limits are sent as null', async ({ page }) => {
        await mockApi(page, { 'GET /api/account': [ cpfAccount ] });
        await page.goto('/settings/accounts');
        await page.getByText('CPF').first().click();
        await page.getByRole('button', { name: /edit/i }).click();

        await expect(page.getByLabel('Basic Healthcare Sum')).toHaveValue('75,500');
        await page.getByLabel('Basic Healthcare Sum').fill('');
        await page.getByLabel('Full Retirement Sum').fill('');

        const request = page.waitForRequest((r) => r.url().endsWith('/api/account/3') && r.method() === 'PUT');
        await page.getByRole('button', { name: 'Edit Account' }).click();
        const body = (await request).postDataJSON();
        expect(body.basicHealthcareSum).toBeNull();
        expect(body.fullRetirementSum).toBeNull();
    });
});
