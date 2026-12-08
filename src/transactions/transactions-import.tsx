import { CircularLoader } from '../core/utils';
import { GridRowId, GridRowSelectionModel, useGridApiRef } from '@mui/x-data-grid';
import { useState } from 'react';
import api from '../core/api';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { pickersInputBaseClasses } from '@mui/x-date-pickers/PickersTextField';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import dayjs from 'dayjs';
import state from '../core/state';
import styled from 'styled-components';
import ImportGrid from './transactions-import-grid';
import DropZone from './dropzone';
import { withCategoryLabel } from './transaction-rows';

const ImportRoot = styled.div`
    display: flex;
    flex-direction: column;
    flex: 1 1 1px;
    gap: 1rem;
    padding-bottom: 1rem;
`;

// A small field is 40px tall, taller than the 36.5px buttons beside it, and the page has no
// height to spare for that: trim the field's vertical padding so the bar stays button height.
const compactPicker = { [`& .${pickersInputBaseClasses.sectionsContainer}`]: { py: '6.75px' } };

const TransactionsImport = ({ setImportMode, selectedAccount }) => {
    const [ loading, setLoading ] = state.useState(state.loading);
    const [ importTransactions, setImportTransactions ] = useState();
    const setTransactions = state.useState(state.transactions)[1];
    const setParentSelectedRows = state.useState(state.selectedRows)[1];
    const setVisibleTransactionId = state.useState(state.visibleTransactionId)[1];
    const { addTransaction, showStatus, listTransactions } = api();
    const [ selectionModel, setSelectionModel ] = useState<GridRowSelectionModel>({ type: 'include', ids: new Set<GridRowId>() });

    const apiRef = useGridApiRef();

    // Shows the batch's billing month when every row agrees, and is empty when they differ;
    // either way the picker opens on the batch's most common month rather than today
    const monthCounts = new Map<string, number>();
    (importTransactions || []).filter((t) => t.billingMonth).forEach((t) => {
        const month = dayjs.utc(t.billingMonth).format('YYYY-MM');
        monthCounts.set(month, (monthCounts.get(month) || 0) + 1);
    });
    const commonMonth = [ ...monthCounts.entries() ].sort((a, b) => b[1] - a[1])[0]?.[0];
    const allRowsAgree = monthCounts.size === 1 && monthCounts.get(commonMonth) === importTransactions.length;
    const batchBillingMonth = allRowsAgree ? dayjs.utc(commonMonth + '-01') : null;

    const setBatchBillingMonth = (month) => {
        if (!month?.isValid()) {
            return;
        }
        // take the month as displayed: converting a local-time pick to UTC can land in the previous month
        const billingMonth = dayjs.utc(month.format('YYYY-MM') + '-01').toISOString();
        // a row mid-edit would write its old month back when saved, so update its edit state too
        importTransactions
            .filter(({ id }) => apiRef.current.getRowMode(id) === 'edit')
            .forEach(({ id }) => apiRef.current.setEditCellValue({ id, field: 'billingMonth', value: billingMonth }));
        setImportTransactions((rows) => rows.map((row) => ({ ...row, billingMonth })));
    };

    const submitTransactions = () => {
        const tx = Array.from(apiRef.current.getSelectedRows().values());
        if (tx.length === 0) {
            showStatus('warning', 'No transactions selected for import');
            return;
        }

        setLoading(true);
        const selectedTransactions = tx.map((r) => {
            const parts = r.category.split(':');
            const category = parts.shift().trim();
            const subCategory = parts.join(':').trim() || category;
            return { ...r, category, subCategory };
        });

        addTransaction(selectedTransactions, (response) => {
            listTransactions(selectedAccount?.id, (allTx) => {
                setTransactions(allTx.map(withCategoryLabel));
                setParentSelectedRows({ type: 'include', ids: new Set(response.map(({ id }) => id))});
                setVisibleTransactionId(response[0].id);
                setLoading(false);
                setImportMode(false);
                showStatus('success', selectedTransactions.length + ' Transactions imported');
            });
        });
    };

    return (
        <ImportRoot>
            { loading ? <CircularLoader /> : !importTransactions ? (
                <DropZone
                    selectedAccountId={selectedAccount.id}
                    setLoading={setLoading}
                    setImportTransactions={setImportTransactions}
                    setSelectionModel={setSelectionModel}
                />
            ) : (
                <ImportGrid
                    transactions={importTransactions}
                    setTransactions={setImportTransactions}
                    apiRef={apiRef}
                    accountType={selectedAccount.type}
                    selectionModel={selectionModel}
                    setSelectionModel={setSelectionModel}
                />
            ) }
            <Stack direction="row" spacing={2}>
                <Button
                    color="info"
                    variant="contained"
                    onClick={submitTransactions}
                    disabled={loading || !importTransactions}
                >
                    Import Transactions
                </Button>
                <Button
                    variant="contained"
                    onClick={() => setImportMode(false)}
                    disabled={loading}
                >
                    Cancel
                </Button>
                { selectedAccount.type === 'Credit' && importTransactions && !loading && (
                    <LocalizationProvider dateAdapter={AdapterDayjs}>
                        <DatePicker
                            openTo="month"
                            views={[ 'year', 'month' ]}
                            label="Billing Month (all rows)"
                            format="YYYY MMM"
                            value={batchBillingMonth}
                            referenceDate={commonMonth ? dayjs.utc(commonMonth + '-01') : undefined}
                            onChange={setBatchBillingMonth}
                            slotProps={{ textField: { size: 'small', sx: compactPicker } }}
                        />
                    </LocalizationProvider>
                ) }
            </Stack>
        </ImportRoot>
    );
};
export default TransactionsImport;
