import { test, expect } from 'playwright/test';
import { seedAuth, mockApi } from './helpers';
import { issuers, accounts as baseAccounts } from './fixtures';

const cpfAccount = {
    id: 4, name: 'CPF', type: 'Retirement', issuerId: 1,
    balance: 10000.00, visible: true,
};

const contribution = (id: number, date: string, company: string) => ({
    id, accountId: 4, date, forMonth: date, code: 'CON', company,
    amount: 1000.00, ordinaryAmount: 600.00, specialAmount: 200.00, medisaveAmount: 200.00,
});

// Years at the old employer, then a single month at the new one
const cpfTransactions = [
    contribution(41, '2022-01-10T00:00:00Z', 'Old Employer'),
    contribution(42, '2022-02-10T00:00:00Z', 'Old Employer'),
    contribution(43, '2022-03-10T00:00:00Z', 'Old Employer'),
    contribution(44, '2021-06-10T00:00:00Z', 'First Employer'),
    contribution(45, '2022-04-10T00:00:00Z', 'New Employer'),
];

test.beforeEach(async ({ page }) => {
    await seedAuth(page);
    await mockApi(page, {
        'GET /api/account-issuer': issuers,
        'GET /api/account': [ ...baseAccounts, cpfAccount ],
        'GET /api/transaction/4': cpfTransactions,
    });
});

test('company field suggests the most recently used companies before typing', async ({ page }) => {
    await page.goto('/tx/4');
    await page.getByRole('button', { name: /add/i }).click();

    await page.getByLabel('Code').fill('CON');
    await page.getByRole('option', { name: 'CON: Contributions' }).click();

    await page.getByRole('combobox', { name: 'Company' }).click();
    await expect(page.getByRole('option')).toHaveText([ 'New Employer', 'Old Employer', 'First Employer' ]);

    await page.getByRole('combobox', { name: 'Company' }).fill('employer');
    await expect(page.getByRole('option').first()).toHaveText('New Employer');
});

test('editing a contribution keeps its company', async ({ page }) => {
    await page.goto('/tx/4');
    await page.getByText('First Employer').first().dblclick();
    await expect(page.getByLabel('Company')).toHaveValue('First Employer');
});
