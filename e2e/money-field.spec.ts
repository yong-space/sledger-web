import { test, expect } from 'playwright/test';
import { seedAuth, mockApi } from './helpers';
import { issuers, accounts as baseAccounts, transactions } from './fixtures';

const multiCurrencyAccount = {
    id: 3, name: 'Multi Currency Cash', type: 'Cash', issuerId: 1,
    balance: 500.00, visible: true, multiCurrency: true,
};

test.beforeEach(async ({ page }) => {
    await seedAuth(page);
    await mockApi(page, {
        'GET /api/account-issuer': issuers,
        'GET /api/account': [ ...baseAccounts, multiCurrencyAccount ],
        'GET /api/transaction/3': [],
    });
});

test('amount shows thousands separators once you leave the field', async ({ page }) => {
    await page.goto('/tx/1');
    await page.getByRole('button', { name: /add/i }).click();
    const amount = page.locator('#amount');

    await amount.fill('1234.5');
    await expect(amount).toHaveValue('1234.5');
    await amount.press('Tab');
    await expect(amount).toHaveValue('1,234.50');
});

test('returning to the amount shows the plain number, all selected', async ({ page }) => {
    await page.goto('/tx/1');
    await page.getByRole('button', { name: /add/i }).click();
    const amount = page.locator('#amount');
    await amount.fill('1234.5');
    await amount.press('Tab');

    await amount.click();
    await expect(amount).toHaveValue('1234.5');
    await page.keyboard.type('2000');
    await expect(amount).toHaveValue('2000');
    await amount.press('Tab');
    await expect(amount).toHaveValue('2,000.00');
});

test('the submitted amount has no separators', async ({ page }) => {
    await mockApi(page, {
        'GET /api/account-issuer': issuers,
        'GET /api/account': [ ...baseAccounts, multiCurrencyAccount ],
        'POST /api/transaction': [ { ...transactions[0], id: 10, amount: 1234.5 } ],
    });
    await page.goto('/tx/1');
    await page.getByRole('button', { name: /add/i }).click();

    const request = page.waitForRequest((r) => r.url().endsWith('/api/transaction') && r.method() === 'POST');
    await page.getByRole('button', { name: 'Credit' }).click();
    await page.locator('#amount').fill('1234.5');
    await page.getByLabel('Remarks').fill('Bonus');
    await page.getByLabel('Category').fill('Income');
    await page.getByRole('button', { name: 'Add Transaction' }).click();

    expect(Number((await request).postDataJSON()[0].amount)).toBe(1234.5);
});

test('original foreign amount shows thousands separators once you leave the field', async ({ page }) => {
    await page.goto('/tx/3');
    await page.getByRole('button', { name: /add/i }).click();
    const original = page.getByLabel('Original Amount');

    await original.fill('5000');
    await original.press('Tab');
    await expect(original).toHaveValue('5,000.00');
});

test('split amounts show thousands separators', async ({ page }) => {
    await mockApi(page, {
        'GET /api/account-issuer': issuers,
        'GET /api/account': baseAccounts,
        'GET /api/transaction/1': [ { ...transactions[0], amount: 2500.00 } ],
    });
    await page.goto('/tx/1');
    await page.getByText('Salary').first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Split Transaction' }).click();
    const [ first, second ] = [ 0, 1 ].map((i) => page.getByRole('dialog').getByRole('textbox').nth(i));

    await first.fill('1234.5');
    await first.press('Tab');
    await expect(first).toHaveValue('1,234.50');
    await expect(second).toHaveValue('1,265.50');
});
