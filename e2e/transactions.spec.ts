import { test, expect } from 'playwright/test';
import { seedAuth, mockApi } from './helpers';
import { importedTransactions, issuers, transactions } from './fixtures';

test.beforeEach(async ({ page }) => {
    await seedAuth(page);
    await mockApi(page);
});

test('transactions page shows title and account selector', async ({ page }) => {
    await page.goto('/tx/1');

    await expect(page.getByRole('heading', { name: 'Transactions' })).toBeVisible();
    await expect(page.getByRole('combobox')).toBeVisible();
});

test('transactions grid shows rows from fixture data', async ({ page }) => {
    await page.goto('/tx/1');

    await expect(page.getByText('Salary')).toBeVisible();
    await expect(page.getByText('Groceries')).toBeVisible();
    await expect(page.getByText('Electricity')).toBeVisible();
});

test('Add button opens the add transaction dialog', async ({ page }) => {
    await page.goto('/tx/1');

    await page.getByRole('button', { name: /add/i }).click();

    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByText('Add Transaction').first()).toBeVisible();
});

test('add transaction dialog has Credit/Debit toggle and amount field', async ({ page }) => {
    await page.goto('/tx/1');
    await page.getByRole('button', { name: /add/i }).click();

    await expect(page.getByRole('button', { name: 'Credit' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Debit' })).toBeVisible();
    await expect(page.getByLabel('Amount')).toBeVisible();
    await expect(page.getByLabel('Remarks')).toBeVisible();
});

test('submitting add transaction dialog calls POST and shows success', async ({ page }) => {
    const newTx = { ...transactions[0], id: 10, remarks: 'Test payment', balance: 900.00 };

    await mockApi(page, {
        'POST /api/transaction': [newTx],
        'GET /api/transaction/1': [...transactions, newTx],
    });

    await page.goto('/tx/1');
    await page.getByRole('button', { name: /add/i }).click();

    const postRequest = page.waitForRequest((req) =>
        req.url().includes('/api/transaction') && req.method() === 'POST'
    );

    await page.getByRole('button', { name: 'Credit' }).click();
    await page.getByLabel('Amount').fill('100');
    await page.getByLabel('Remarks').fill('Test payment');
    await page.getByLabel('Category').fill('Food');
    await page.getByRole('button', { name: 'Add Transaction' }).click();

    await postRequest;
    await expect(page.getByText(/transaction added/i)).toBeVisible();
});

test('processing a transaction split completes without crashing', async ({ page }) => {
    // The reconciliation step after a split re-fetches the transaction list and
    // diffs it against whatever is currently in the grid. If a row present in the
    // grid (e.g. "Groceries") is no longer in that refreshed list — because another
    // tab/device deleted it concurrently — the diff must not crash trying to read
    // `.balance` off the missing row.
    const editedMainTx = { ...transactions[0], amount: 1.00, balance: 951.00 };
    const splitTx = { ...transactions[0], id: 10, amount: 999.99, balance: 1950.00, remarks: 'Salary' };

    await mockApi(page, {
        'PUT /api/transaction': [editedMainTx],
        'POST /api/transaction': [splitTx],
    });

    let getCount = 0;
    await page.route('**/api/transaction/1', async (route) => {
        getCount += 1;
        const body = getCount === 1
            ? transactions
            : [editedMainTx, transactions[2], splitTx]; // "Groceries" (transactions[1]) is missing
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });

    await page.goto('/tx/1');

    await page.getByText('Salary').first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Split Transaction' }).click();
    await expect(page.getByRole('heading', { name: /Split/ })).toBeVisible();

    await page.getByRole('button', { name: 'Split Transaction' }).click();

    await expect(page.getByText(/split successfully/i)).toBeVisible();
});

test('selecting a row shows Delete button', async ({ page }) => {
    await page.goto('/tx/1');

    // Click the checkbox of the first row to select it
    const firstCheckbox = page.getByRole('checkbox').nth(1);
    await firstCheckbox.click();

    await expect(page.getByRole('button', { name: /delete/i })).toBeVisible();
});

test('delete button shows confirmation dialog', async ({ page }) => {
    await page.goto('/tx/1');

    const firstCheckbox = page.getByRole('checkbox').nth(1);
    await firstCheckbox.click();

    await page.getByRole('button', { name: /delete/i }).click();

    await expect(page.getByText('Confirm Deletion')).toBeVisible();
});

test('confirming transaction delete shows success message', async ({ page }) => {
    await page.goto('/tx/1');

    const firstCheckbox = page.getByRole('checkbox').nth(1);
    await firstCheckbox.click();
    await page.getByRole('button', { name: /delete/i }).click();
    await page.getByRole('button', { name: 'Confirm' }).click();

    await expect(page.getByText(/1 transaction deleted/i)).toBeVisible();
});

test('importing a file shows parsed rows and submits selected transactions', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await mockApi(page, {
        'GET /api/account-issuer': issuers.map((i) => ({ ...i, canImport: true })),
        'POST /api/import': importedTransactions,
        'POST /api/transaction': importedTransactions,
    });

    await page.goto('/tx/1');
    await page.getByRole('button', { name: 'Import' }).click();

    const uploadRequest = page.waitForRequest((req) =>
        req.url().includes('/api/import') && req.method() === 'POST'
    );
    await page.locator('input[type=file]').setInputFiles({
        name: 'export.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from('date,amount,remarks\n2024-03-01,-12.50,Coffee\n'),
    });
    await uploadRequest;

    await expect(page.getByRole('gridcell', { name: 'Coffee' })).toBeVisible();
    await expect(page.getByRole('gridcell', { name: 'Food: Cafe' })).toBeVisible();

    const submitRequest = page.waitForRequest((req) =>
        req.url().includes('/api/transaction') && req.method() === 'POST'
    );
    await page.getByRole('button', { name: 'Import Transactions' }).click();
    await submitRequest;
    await expect(page.getByText('1 Transactions imported')).toBeVisible();
});

test('merging neighbouring import rows keeps the rest of the import selection', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    const parsed = [
        { id: 1, accountId: 1, date: '2024-03-01T00:00:00Z', amount: -12.5, remarks: 'Coffee', category: 'Food', subCategory: 'Cafe' },
        { id: 2, accountId: 1, date: '2024-03-02T00:00:00Z', amount: -3.2, remarks: 'Tip', category: 'Food', subCategory: 'Cafe' },
        { id: 3, accountId: 1, date: '2024-03-03T00:00:00Z', amount: -40, remarks: 'Refunded', category: 'Shopping', subCategory: 'Shopping' },
    ];
    await mockApi(page, {
        'GET /api/account-issuer': issuers.map((i) => ({ ...i, canImport: true })),
        'POST /api/import': parsed,
        'POST /api/transaction': [ parsed[0] ],
    });

    await page.goto('/tx/1');
    await page.getByRole('button', { name: 'Import' }).click();
    await page.locator('input[type=file]').setInputFiles({
        name: 'export.csv', mimeType: 'text/csv', buffer: Buffer.from('x'),
    });
    await expect(page.getByRole('gridcell', { name: 'Refunded' })).toBeVisible();

    await expect(page.getByRole('row', { name: /Coffee/ }).getByRole('button', { name: 'Merge with row above' })).toBeDisabled();
    await expect(page.getByRole('row', { name: /Refunded/ }).getByRole('button', { name: 'Merge with row below' })).toBeDisabled();

    // skip the third row, then merge the first two
    await page.getByRole('row', { name: /Refunded/ }).getByRole('checkbox').uncheck();
    await page.getByRole('row', { name: /Coffee/ }).getByRole('button', { name: 'Merge with row below' }).click();

    const dialog = page.getByRole('dialog');
    const preview = dialog.getByRole('table', { name: 'Merge preview' });
    const previewRows = preview.getByRole('row');
    await expect(previewRows.nth(1)).toContainText('Coffee');
    await expect(previewRows.nth(2)).toContainText('Tip');
    const merged = previewRows.nth(3);
    await expect(merged).toContainText('2024-03-01');
    await expect(merged).toContainText('-15.70');
    await expect(merged).toContainText('Coffee Tip');
    await dialog.getByRole('button', { name: 'Confirm' }).click();

    await expect(page.getByRole('gridcell', { name: 'Coffee Tip' })).toBeVisible();
    await expect(page.getByRole('gridcell', { name: 'Tip', exact: true })).toHaveCount(0);
    await expect(page.getByRole('row', { name: /Coffee Tip/ }).getByRole('checkbox')).toBeChecked();
    await expect(page.getByRole('row', { name: /Refunded/ }).getByRole('checkbox')).not.toBeChecked();

    const submitRequest = page.waitForRequest((req) =>
        req.url().includes('/api/transaction') && req.method() === 'POST'
    );
    await page.getByRole('button', { name: 'Import Transactions' }).click();
    const body = (await submitRequest).postDataJSON();
    expect(body).toHaveLength(1);
    expect(body[0]).toMatchObject({ id: 1, amount: -15.7, remarks: 'Coffee Tip' });
});

test('import rows split from their row button and have no right-click menu', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await mockApi(page, {
        'GET /api/account-issuer': issuers.map((i) => ({ ...i, canImport: true })),
        'POST /api/import': [ { ...importedTransactions[0], id: 1, amount: -10 } ],
    });

    await page.goto('/tx/1');
    await page.getByRole('button', { name: 'Import' }).click();
    await page.locator('input[type=file]').setInputFiles({
        name: 'export.csv', mimeType: 'text/csv', buffer: Buffer.from('x'),
    });

    await page.getByRole('gridcell', { name: 'Coffee' }).click({ button: 'right' });
    await expect(page.getByRole('menuitem')).toHaveCount(0);

    await page.getByRole('button', { name: 'Split transaction' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox').first().fill('4');
    await dialog.getByRole('button', { name: 'Split Transaction' }).click();

    await expect(page.getByRole('gridcell', { name: 'Coffee' })).toHaveCount(2);
    await expect(page.getByRole('gridcell', { name: '-4.00' })).toBeVisible();
    await expect(page.getByRole('gridcell', { name: '-6.00' })).toBeVisible();
    await expect(page.getByRole('row', { name: /-6\.00/ }).getByRole('checkbox')).toBeChecked();
});

test('the billing month picker sets every import row for credit accounts', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    const row = { accountId: 2, category: 'Food', subCategory: 'Food' };
    const parsed = [
        { ...row, id: 1, date: '2024-03-14T00:00:00Z', billingMonth: '2024-03-01T00:00:00Z', amount: -5, remarks: 'Bread' },
        { ...row, id: 2, date: '2024-03-16T00:00:00Z', billingMonth: '2024-04-01T00:00:00Z', amount: -6, remarks: 'Milk' },
    ];
    await mockApi(page, {
        'GET /api/account-issuer': issuers.map((i) => ({ ...i, canImport: true })),
        'POST /api/import': parsed,
        'POST /api/transaction': parsed,
    });

    await page.goto('/tx/2');
    await page.getByRole('button', { name: 'Import' }).click();
    await page.locator('input[type=file]').setInputFiles({
        name: 'export.csv', mimeType: 'text/csv', buffer: Buffer.from('x'),
    });
    await expect(page.getByRole('gridcell', { name: '2024 Apr' })).toBeVisible();

    // rows disagree, so the picker starts empty
    const picker = page.getByRole('group', { name: 'Billing Month (all rows)' });
    await expect(picker).toBeVisible();

    // the import screen is sized to the window: the bottom bar must not push it into scrolling
    const overflow = await page.evaluate(() => {
        const { scrollWidth, clientWidth, scrollHeight, clientHeight } = document.documentElement;
        return { x: scrollWidth - clientWidth, y: scrollHeight - clientHeight };
    });
    expect(overflow).toEqual({ x: 0, y: 0 });
    await expect(picker.getByRole('spinbutton', { name: 'Year' })).toHaveText('YYYY');

    await picker.getByRole('button', { name: /choose date/i }).click();
    await page.getByRole('radio', { name: 'April' }).click();

    await expect(page.getByRole('gridcell', { name: '2024 Apr' })).toHaveCount(2);
    await expect(page.getByRole('gridcell', { name: '2024 Mar' })).toHaveCount(0);
    await expect(picker.getByRole('spinbutton', { name: 'Month' })).toHaveText('Apr');

    const submitRequest = page.waitForRequest((req) =>
        req.url().includes('/api/transaction') && req.method() === 'POST'
    );
    await page.getByRole('button', { name: 'Import Transactions' }).click();
    const body = (await submitRequest).postDataJSON();
    expect(body.map((t) => t.billingMonth)).toEqual([ '2024-04-01T00:00:00.000Z', '2024-04-01T00:00:00.000Z' ]);
});

test('the billing month arrows in the edit dialog step one month at a time', async ({ page }) => {
    const visaTx = {
        id: 20, accountId: 2, date: '2024-03-14T00:00:00Z', billingMonth: '2024-03-01T00:00:00Z',
        amount: -25, balance: -25, remarks: 'Dinner', category: 'Food', subCategory: 'Food',
    };
    await mockApi(page, {
        'GET /api/transaction/2': [ visaTx ],
        'PUT /api/transaction': [ { ...visaTx, billingMonth: '2024-04-01T00:00:00Z' } ],
    });
    await page.goto('/tx/2');
    await page.getByText('Dinner').dblclick();
    const dialog = page.getByRole('dialog');
    const month = dialog.getByRole('group', { name: 'Billing Month' });
    await expect(month.getByRole('spinbutton', { name: 'Month' })).toHaveText('Mar');

    await dialog.getByRole('button', { name: 'Next month' }).click();
    await dialog.getByRole('button', { name: 'Next month' }).click();
    await dialog.getByRole('button', { name: 'Previous month' }).click();
    await expect(month.getByRole('spinbutton', { name: 'Month' })).toHaveText('Apr');

    const saveRequest = page.waitForRequest((req) => req.url().includes('/api/transaction') && req.method() === 'PUT');
    await dialog.getByRole('button', { name: 'Save Changes' }).click();
    expect((await saveRequest).postDataJSON()[0].billingMonth).toBe('2024-04-01T00:00:00.000Z');
});

test('Edit with one selected row opens a pre-filled edit dialog', async ({ page }) => {
    await page.goto('/tx/1');
    await page.getByRole('gridcell', { name: 'Groceries' }).click();
    await page.getByRole('button', { name: 'Edit' }).click();

    await expect(page.getByRole('dialog').getByRole('heading', { name: 'Edit Transaction' })).toBeVisible();
    await expect(page.getByLabel('Remarks')).toHaveValue('Groceries');
});

test('Edit right after adding a transaction pre-fills the dialog', async ({ page }) => {
    const newTx = { ...transactions[0], id: 10, remarks: 'Bonus', balance: 1950.00, date: '2024-01-18T00:00:00Z' };
    await mockApi(page, { 'POST /api/transaction': [newTx] });

    await page.goto('/tx/1');
    await page.getByRole('button', { name: /add/i }).click();
    await page.getByRole('button', { name: 'Credit' }).click();
    await page.getByLabel('Amount').fill('1000');
    await page.getByLabel('Remarks').fill('Bonus');
    await page.getByLabel('Category').fill('Income');
    await page.getByRole('button', { name: 'Add Transaction' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    await page.getByRole('button', { name: 'Edit' }).click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'Edit Transaction' })).toBeVisible();
    await expect(page.getByLabel('Remarks')).toHaveValue('Bonus');
});

test('selecting all rows with the header checkbox shows Delete', async ({ page }) => {
    await page.goto('/tx/1');
    await page.getByRole('checkbox', { name: /select all/i }).check();

    await expect(page.getByRole('button', { name: 'Delete' })).toBeVisible();
    await page.getByRole('button', { name: 'Delete' }).click();
    await expect(page.getByText('This will permanently delete 3 transactions')).toBeVisible();
});

test('returning from the dashboard keeps the grid on the same page', async ({ page }) => {
    const many = Array.from({ length: 60 }, (_, i) => ({
        ...transactions[0], id: 100 + i, remarks: `Entry ${i}`,
        date: new Date(Date.UTC(2024, 0, 1 + i)).toISOString(),
    }));
    await mockApi(page, { 'GET /api/transaction/1': many });

    await page.goto('/tx/1');
    await expect(page.getByRole('gridcell', { name: 'Entry 59', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Go to first page' }).click();
    await expect(page.getByRole('gridcell', { name: 'Entry 0', exact: true })).toBeVisible();

    await page.getByRole('link', { name: 'Dashboard' }).click();
    await expect(page.getByRole('heading', { name: 'Summary' })).toBeVisible();
    await page.getByRole('link', { name: 'Transactions' }).click();

    await expect(page.getByRole('gridcell', { name: 'Entry 0', exact: true })).toBeVisible();
});

// Rows with sub-categories, so tests can check the "Category: Sub" label survives grid updates
const labelled = [
    { ...transactions[0], subCategory: 'Salary' },
    { ...transactions[1], subCategory: 'Supermarket' },
    { ...transactions[2], subCategory: 'Electricity' },
];

const routeListSequence = async (page, responses) => {
    let calls = 0;
    await page.route('**/api/transaction/1', async (route) => {
        if (route.request().method() !== 'GET') {
            return route.fallback();
        }
        const body = responses[Math.min(calls++, responses.length - 1)];
        await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    });
};

const selectRow = (page, remarks) =>
    page.getByRole('row').filter({ hasText: remarks }).getByRole('checkbox').check();

test('deleting a transaction removes it and refreshes balances', async ({ page }) => {
    await routeListSequence(page, [
        labelled,
        [ labelled[0], { ...labelled[2], balance: 900.00 } ],
    ]);

    await page.goto('/tx/1');
    await selectRow(page, 'Groceries');
    await page.getByRole('button', { name: /delete/i }).click();
    await page.getByRole('button', { name: 'Confirm' }).click();

    await expect(page.getByText(/1 transaction deleted/i)).toBeVisible();
    await expect(page.getByRole('gridcell', { name: 'Groceries' })).toBeHidden();
    await expect(page.getByRole('button', { name: /delete/i })).toBeHidden();
    await expect(page.getByRole('gridcell', { name: '900.00' })).toBeVisible();
    await expect(page.getByRole('gridcell', { name: 'Utilities: Electricity' })).toBeVisible();
});

test('bulk editing remarks updates every selected row', async ({ page }) => {
    await mockApi(page, { 'PUT /api/transaction/bulk': {} });
    await routeListSequence(page, [ labelled ]);

    await page.goto('/tx/1');
    await selectRow(page, 'Groceries');
    await selectRow(page, 'Electricity');
    await page.getByRole('button', { name: 'Edit' }).click();
    await page.getByLabel('Remarks').fill('Household');
    await page.getByRole('button', { name: 'Bulk Edit Transactions' }).click();

    await expect(page.getByText('Transactions edited')).toBeVisible();
    await expect(page.getByRole('gridcell', { name: 'Household' })).toHaveCount(2);
    await expect(page.getByRole('gridcell', { name: 'Salary', exact: true })).toBeVisible();
});

test('merging transactions combines them and keeps category labels', async ({ page }) => {
    const merged = { ...labelled[1], amount: -150.00, balance: 850.00, remarks: 'Groceries Electricity' };
    await mockApi(page, { 'PUT /api/transaction': [ merged ] });
    await routeListSequence(page, [ labelled, [ labelled[0], merged ] ]);

    await page.goto('/tx/1');
    await selectRow(page, 'Groceries');
    await selectRow(page, 'Electricity');
    await page.getByRole('gridcell', { name: 'Groceries' }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Merge Transactions' }).click();

    await expect(page.getByText('Transactions merged')).toBeVisible();
    await expect(page.getByRole('gridcell', { name: 'Groceries Electricity' })).toBeVisible();
    await expect(page.getByRole('gridcell', { name: 'Electricity', exact: true })).toBeHidden();
    await expect(page.getByRole('gridcell', { name: 'Food: Supermarket' })).toBeVisible();
});

test('splitting a transaction adds the new row and keeps category labels', async ({ page }) => {
    const editedSalary = { ...labelled[0], amount: 400.00, balance: 400.00 };
    const splitPart = { ...labelled[0], id: 10, amount: 600.00, balance: 1000.00 };
    await mockApi(page, {
        'PUT /api/transaction': [ editedSalary ],
        'POST /api/transaction': [ splitPart ],
    });
    await routeListSequence(page, [
        labelled,
        [ editedSalary, splitPart, { ...labelled[1], balance: 950.00 }, { ...labelled[2], balance: 850.00 } ],
    ]);

    await page.goto('/tx/1');
    await page.getByRole('gridcell', { name: 'Salary', exact: true }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Split Transaction' }).click();
    await page.getByRole('dialog').getByRole('textbox').first().fill('400');
    await page.getByRole('button', { name: 'Split Transaction' }).click();

    await expect(page.getByText(/split successfully/i)).toBeVisible();
    await expect(page.getByRole('gridcell', { name: 'Salary', exact: true })).toHaveCount(2);
    await expect(page.getByRole('gridcell', { name: 'Income: Salary' })).toHaveCount(2);
    await expect(page.getByRole('gridcell', { name: 'Food: Supermarket' })).toBeVisible();
});

test('adding a transaction while on an earlier page shows the new row', async ({ page }) => {
    const many = Array.from({ length: 60 }, (_, i) => ({
        ...transactions[0], id: 100 + i, remarks: `Entry ${i}`,
        date: new Date(Date.UTC(2024, 0, 1 + i)).toISOString(),
    }));
    const newTx = { ...transactions[0], id: 500, remarks: 'Latest entry', date: new Date(Date.UTC(2024, 5, 1)).toISOString() };
    await mockApi(page, { 'POST /api/transaction': [ newTx ] });
    await routeListSequence(page, [ many ]);

    await page.goto('/tx/1');
    await page.getByRole('button', { name: 'Go to first page' }).click();
    await expect(page.getByRole('gridcell', { name: 'Entry 0', exact: true })).toBeVisible();

    await page.getByRole('button', { name: /add/i }).click();
    await page.getByRole('button', { name: 'Credit' }).click();
    await page.getByLabel('Amount').fill('10');
    await page.getByLabel('Remarks').fill('Latest entry');
    await page.getByLabel('Category').fill('Income');
    await page.getByRole('button', { name: 'Add Transaction' }).click();

    await expect(page.getByRole('gridcell', { name: 'Latest entry' })).toBeVisible();
});
