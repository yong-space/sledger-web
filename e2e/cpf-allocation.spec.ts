import { test, expect } from 'playwright/test';
import type { Page } from 'playwright/test';
import { seedAuth, mockApi } from './helpers';
import { issuers, accounts as baseAccounts } from './fixtures';

const cpfAccount = {
    id: 4, name: 'CPF', type: 'Retirement', issuerId: 1, balance: 10000.00, visible: true,
    ordinaryRatio: 0.5677, specialRatio: 0.1891, medisaveRatio: 0.2432,
    basicHealthcareSum: 79000, fullRetirementSum: 220400,
};

const storedContribution = {
    id: 41, accountId: 4, date: '2022-01-10T00:00:00Z', forMonth: '2021-12-01T00:00:00Z',
    code: 'CON', company: 'Old Employer',
    amount: 1000.00, ordinaryAmount: 600.00, specialAmount: 200.00, medisaveAmount: 200.00,
};

const cappedAllocation = { ordinaryAmount: 2220.25, specialAmount: 517.75, medisaveAmount: 0 };

const allocationRequests = (page: Page) => {
    const urls: URL[] = [];
    page.on('request', (r) => {
        if (r.url().includes('/cpf-allocation')) {
            urls.push(new URL(r.url()));
        }
    });
    return urls;
};

const openAddDialog = async (page: Page) => {
    await page.goto('/tx/4');
    await page.getByRole('button', { name: /add/i }).click();
};

const pickCode = async (page: Page, code: string, label: string) => {
    await page.getByLabel('Code').fill(code);
    await page.getByRole('option', { name: label }).click();
};

// Compares amounts, not display: fields show thousands separators once they lose focus
const amountOf = (page: Page, label: string) => async () =>
    Number((await (label === 'Amount' ? page.locator('#amount') : page.getByLabel(label)).inputValue()).replace(/,/g, ''));

const expectSplit = async (page: Page, ordinary: string, special: string, medisave: string) => {
    await expect.poll(amountOf(page, 'Ordinary Amount')).toBe(Number(ordinary));
    await expect.poll(amountOf(page, 'Special Amount')).toBe(Number(special));
    await expect.poll(amountOf(page, 'Medisave Amount')).toBe(Number(medisave));
};

test.beforeEach(async ({ page }) => {
    await seedAuth(page);
    await mockApi(page, {
        'GET /api/account-issuer': issuers,
        'GET /api/account': [ ...baseAccounts, cpfAccount ],
        'GET /api/transaction/4': [ storedContribution ],
        'GET /api/account/4/cpf-allocation': cappedAllocation,
    });
});

test('contribution amounts come from the allocation endpoint', async ({ page }) => {
    const requests = allocationRequests(page);
    await openAddDialog(page);
    await pickCode(page, 'CON', 'CON: Contributions');
    await page.locator('#amount').fill('2738');

    await expectSplit(page, '2220.25', '517.75', '0');
    const last = requests[requests.length - 1];
    expect(last.searchParams.get('amount')).toBe('2738');
    expect(last.searchParams.get('date')).toBeTruthy();
});

test('entering the amount before the code still allocates', async ({ page }) => {
    await openAddDialog(page);
    await page.locator('#amount').fill('2738');
    await pickCode(page, 'CON', 'CON: Contributions');

    await expectSplit(page, '2220.25', '517.75', '0');
});

test('non-contribution codes put the full amount in ordinary', async ({ page }) => {
    const requests = allocationRequests(page);
    await openAddDialog(page);
    await pickCode(page, 'HSE', /^HSE:/);
    await page.locator('#amount').fill('2050');

    await expectSplit(page, '2050', '0', '0');
    await page.waitForTimeout(600);
    expect(requests).toHaveLength(0);
});

test('editing a contribution keeps its stored split', async ({ page }) => {
    const requests = allocationRequests(page);
    await page.goto('/tx/4');
    await page.getByText('Old Employer').first().dblclick();

    await expectSplit(page, '600', '200', '200');
    await page.waitForTimeout(1000);
    expect(requests).toHaveLength(0);
    await expectSplit(page, '600', '200', '200');
});

test('re-allocating an edited contribution leaves it out of its own balance', async ({ page }) => {
    const requests = allocationRequests(page);
    await page.goto('/tx/4');
    await page.getByText('Old Employer').first().dblclick();
    await page.locator('#amount').fill('2738');

    await expectSplit(page, '2220.25', '517.75', '0');
    expect(requests[requests.length - 1].searchParams.get('excludeId')).toBe('41');
});

test('a new contribution sends no excluded transaction', async ({ page }) => {
    const requests = allocationRequests(page);
    await openAddDialog(page);
    await pickCode(page, 'CON', 'CON: Contributions');
    await page.locator('#amount').fill('2738');

    await expectSplit(page, '2220.25', '517.75', '0');
    expect(requests[requests.length - 1].searchParams.has('excludeId')).toBe(false);
});

test('a slow earlier allocation does not overwrite a newer one', async ({ page }) => {
    await page.route('**/api/account/4/cpf-allocation*', async (route) => {
        const amount = new URL(route.request().url()).searchParams.get('amount');
        if (amount === '27') {
            await new Promise((resolve) => setTimeout(resolve, 1500));
            await route.fulfill({ json: { ordinaryAmount: 1.11, specialAmount: 2.22, medisaveAmount: 23.67 } });
        } else {
            await route.fulfill({ json: cappedAllocation });
        }
    });
    await openAddDialog(page);
    await pickCode(page, 'CON', 'CON: Contributions');
    await page.locator('#amount').fill('27');
    await page.waitForTimeout(500);
    await page.locator('#amount').fill('2738');

    await expectSplit(page, '2220.25', '517.75', '0');
    await page.waitForTimeout(2000);
    await expectSplit(page, '2220.25', '517.75', '0');
});

test('the split is still editable', async ({ page }) => {
    await openAddDialog(page);
    await pickCode(page, 'CON', 'CON: Contributions');
    await page.locator('#amount').fill('2738');
    await expectSplit(page, '2220.25', '517.75', '0');

    await page.getByLabel('Medisave Amount').fill('100');

    await expect.poll(amountOf(page, 'Amount')).toBe(2838);
    await page.waitForTimeout(600);
    await expectSplit(page, '2220.25', '517.75', '100');
});

test('submitting before the allocation arrives cannot save a stale split', async ({ page }) => {
    await page.route('**/api/account/4/cpf-allocation*', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 800));
        await route.fulfill({ json: cappedAllocation });
    });
    const posted: any[] = [];
    page.on('request', (r) => {
        if (r.url().endsWith('/api/transaction') && r.method() === 'POST') {
            posted.push(r.postDataJSON()[0]);
        }
    });
    await openAddDialog(page);
    await pickCode(page, 'CON', 'CON: Contributions');
    await page.locator('#amount').fill('2738');
    await page.locator('#amount').press('Enter');

    await expectSplit(page, '2220.25', '517.75', '0');
    await page.getByRole('button', { name: 'Add Transaction' }).click();
    await expect.poll(() => posted.length).toBeGreaterThan(0);
    for (const tx of posted) {
        expect([ tx.ordinaryAmount, tx.specialAmount, tx.medisaveAmount ].map(Number)).toEqual([ 2220.25, 517.75, 0 ]);
    }
});

test('clearing the amount discards an allocation still in flight', async ({ page }) => {
    await page.route('**/api/account/4/cpf-allocation*', async (route) => {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        await route.fulfill({ json: cappedAllocation });
    });
    await openAddDialog(page);
    await pickCode(page, 'CON', 'CON: Contributions');
    await page.locator('#amount').fill('2738');
    await page.waitForTimeout(500);
    await page.locator('#amount').fill('');

    await page.waitForTimeout(2000);
    await expectSplit(page, '0', '0', '0');
});
