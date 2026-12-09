import KeyboardArrowLeftIcon from '@mui/icons-material/KeyboardArrowLeft';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import Autocomplete, { createFilterOptions } from '@mui/material/Autocomplete';
import Button from '@mui/material/Button';
import Dialog from '../core/dialog';
import DialogContent from '@mui/material/DialogContent';
import DialogTitle from '@mui/material/DialogTitle';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import { useTheme } from '@mui/material/styles';
import useMediaQuery from '@mui/material/useMediaQuery';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import dayjs from 'dayjs';
import 'dayjs/locale/en-sg';
import minMax from 'dayjs/plugin/minMax';
import utc from 'dayjs/plugin/utc';
import { useEffect, useMemo, useRef, useState } from 'react';
import api from '../core/api';
import state from '../core/state';
import { cpfCodes } from '../util/cpf-codes';
import { numericProps, numericPropsNegative } from '../util/formatters';
import AutoFill from './auto-fill';
import FxField from './fx-field';
import { upsertRows } from './transaction-rows';
import { isMultiCurrency, Transaction } from '../core/types';

// End adornment for the date and month fields: back/forward arrows ahead of the picker's own calendar button.
// The arrows keep clicks to themselves so the field does not take focus and highlight a section.
const StepperAdornment = ({ children, onStep, unit, ownerState, ...props }) => {
    const stepButton = (amount, label, icon) => (
        <IconButton
            aria-label={label}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => { e.stopPropagation(); onStep(amount); }}
        >
            {icon}
        </IconButton>
    );
    return (
        <InputAdornment {...props}>
            {stepButton(-1, `Previous ${unit}`, <KeyboardArrowLeftIcon />)}
            {stepButton(1, `Next ${unit}`, <KeyboardArrowRightIcon />)}
            {children}
        </InputAdornment>
    );
};

const AddTransactionDialog = ({
    setShowAddDialog, transactionToEdit, setTransactionToEdit, setSelectedRows, apiRef,
 }) => {
    dayjs.extend(utc);
    dayjs.extend(minMax);
    const theme = useTheme();
    const isMobile = useMediaQuery(theme.breakpoints.down('sm'));
    const [ side, setSide ] = useState(-1);
    const [ month, setMonth ] = useState(dayjs.utc().startOf('day'));

    // Date and currency are bound to the last-used values so they stick across dialogs
    const [ { date, currency }, setLastTx ] = state.useState(state.lastTx);
    const setDate = (date) => setLastTx((last) => ({ ...last, date }));
    const setCurrency = (currency) => setLastTx((last) => ({ ...last, currency }));
    const [ code, setCode ] = useState(transactionToEdit?.code || '');
    const [ amountValue, setAmountValue ] = useState(Math.abs(transactionToEdit?.amount) || 0);
    const [ originalAmount, setOriginalAmount ] = useState(Math.abs(transactionToEdit?.originalAmount) || 0);
    const [ cpfAmounts, setCpfAmounts ] = useState({
        ordinaryAmount: transactionToEdit?.ordinaryAmount || 0,
        specialAmount: transactionToEdit?.specialAmount || 0,
        medisaveAmount: transactionToEdit?.medisaveAmount || 0,
    });
    const [ loading, setLoading ] = state.useState(state.loading);
    const [ accounts, setAccounts ] = state.useState(state.accounts);
    const [ transactions, setTransactions ] = state.useState(state.transactions);
    const selectedAccount = !transactionToEdit ? state.useState(state.selectedAccount)[0]
        : accounts.find(({ id }) => id === transactionToEdit.accountId);
    const [ categories, setCategories ] = state.useState(state.categories);
    const [ category, setCategory ] = useState('');
    const setVisibleTransactionId = state.useState(state.visibleTransactionId)[1];
    const {
        listAccounts, addTransaction, editTransaction, listTransactions,
        showStatus, suggestRemarks, getCategories, getCpfAllocation,
    } = api();

    // Contributions are split by the backend, which knows the account's limits and balances.
    // Only a change the user makes asks for a new split, so editing keeps the stored amounts,
    // and only the latest request may apply its result.
    // Until it arrives the split is stale, so submitting waits for it.
    const allocationWanted = useRef(false);
    const allocationRequest = useRef(0);
    const [ allocating, setAllocating ] = useState(false);
    const wantAllocation = () => { allocationWanted.current = true; };

    // Companies from the loaded CPF history, most recently used first, so a new employer
    // is suggested as soon as it appears instead of waiting to outnumber the old one
    const recentCompanies = useMemo(() => {
        if (selectedAccount?.type !== 'Retirement') {
            return [];
        }
        const byDate = (transactions ?? [])
            .filter(({ company }) => company?.trim())
            .sort((a, b) => dayjs.utc(b.date).valueOf() - dayjs.utc(a.date).valueOf());
        return Array.from(new Set(byDate.map(({ company }) => company.trim())));
    }, [ transactions, selectedAccount ]);

    useEffect(() => {
        if (categories.length > 0) {
            return;
        }
        getCategories((response) => {
            const processed = response.map(({ category, subCategory}) =>
                subCategory && subCategory !== category ? `${category}: ${subCategory}` : category);
            setCategories(processed);
        });
    }, []);

    useEffect(() => {
        if (!transactionToEdit) {
            return;
        }
        setSide(transactionToEdit.amount > 0 ? 1 : -1);
        setDate(dayjs.utc(transactionToEdit.date));
        if (selectedAccount?.type === 'Credit') {
            setMonth(dayjs.utc(transactionToEdit.billingMonth));
        } else if (selectedAccount?.type === 'Retirement') {
            setMonth(dayjs.utc(transactionToEdit.forMonth));
        }
        if (transactionToEdit.category) {
            setCategory(transactionToEdit.category);
        }
        if (isMultiCurrency(selectedAccount)) {
            setCurrency(transactionToEdit.currency || 'SGD');
        }
    }, [ selectedAccount, transactionToEdit ]);

    useEffect(() => {
        if (!date?.isValid()) {
            return;
        }
        if (selectedAccount?.type === 'Credit') {
            if (transactionToEdit && date.isSame(dayjs.utc(transactionToEdit.date))) {
                setMonth(dayjs.utc(transactionToEdit.billingMonth));
                return;
            }
            let offset = selectedAccount.billingMonthOffset || 0;
            if (date.get('date') < selectedAccount?.billingCycle) {
                offset -= 1;
            }
            if (category && category.toLowerCase() === 'credit card bill') {
                offset -= 1;
            }
            setMonth(date.add(offset, 'month').startOf('month'));

        } else if (selectedAccount?.type === 'Retirement') {
            setMonth(date.subtract(1, 'month').startOf('month'));
        }
    }, [ transactionToEdit, date, category ]);

    const submit = (event) => {
        event.preventDefault();
        if (allocating) {
            return;
        }
        if (!date?.isValid()) {
            showStatus('error', 'Enter a valid date');
            return;
        }
        const tx : Transaction = {
            date: (transactionToEdit ? date : date.second(0)).toISOString(),
            accountId: selectedAccount?.id,
            ...Object.fromEntries(new FormData(event.target).entries()),
        };

        if (tx.category) {
            const parts = tx.category.split(':');
            tx.category = parts.shift().trim();
            tx.subCategory = parts.join(':').trim() || tx.category;
        }
        if (tx.remarks) {
            tx.remarks = tx.remarks.trim();
        }
        if (selectedAccount?.type !== 'Retirement') {
            tx.amount *= side;
        }
        if (tx.originalAmount) {
            tx.originalAmount *= side;
        }
        if (tx.code && tx.code.indexOf(':') > -1) {
            tx.code = tx.code.split(':').shift();
        }
        const fxPrefix = isMultiCurrency(selectedAccount) ? 'fx-' : '';
        tx['@type'] = fxPrefix + selectedAccount.type.toLowerCase();
        if (selectedAccount.type === 'Credit') {
            tx.billingMonth = month.toISOString();
        } else if (selectedAccount.type === 'Retirement') {
            tx.code = tx.code.toUpperCase();
            if (code === 'CON') {
                tx.forMonth = month.toISOString();
            } else {
                delete tx.forMonth;
            }
        }
        if (transactionToEdit) {
            tx.id = transactionToEdit.id;
        }
        const currentTransactions : Transaction[] = Array.from(apiRef.current.getRowModels().values());
        const maxDate = dayjs.max(currentTransactions.map(({ date }) => dayjs.utc(date)));

        setLoading(true);
        const endpoint = transactionToEdit ? editTransaction : addTransaction;

        const postProcess = (response, tx) => {
            setTransactions((rows) => upsertRows(rows, tx));

            setSelectedRows({ type: 'include', ids: new Set(response.map(({ id }) => id)) });
            setShowAddDialog(false);
            showStatus('success', 'Transaction ' + (transactionToEdit ? 'edited' : 'added'));
            setTransactionToEdit(undefined);
            setVisibleTransactionId(response[0].id);
            setTimeout(() => setLoading(false), 500);
        };

        endpoint([ tx ], (response) => {
            const minDate = dayjs.min(response.map(t => dayjs.utc(t.date)));
            if (transactionToEdit) {
                const existing = apiRef.current.getRow(tx.id);
                if (existing.amount === tx.amount) {
                    postProcess(response, currentTransactions.map((t) => response.find((r) => r.id === t.id) || t));
                } else {
                    listTransactions(selectedAccount?.id, (allTx) => postProcess(response, allTx));
                }
            } else if (minDate.isAfter(maxDate)) {
                postProcess(response, [ ...currentTransactions, ...response ]);
            } else {
                listTransactions(selectedAccount?.id, (allTx) => postProcess(response, allTx));
            }
            listAccounts((data) => setAccounts(data));
        });
    };

    const dismiss = () => {
        setShowAddDialog(false);
        setTransactionToEdit(undefined);
    };

    const handleAmountChange = ({ target }) => {
        setAmountValue(target.value);
        if (selectedAccount?.type === 'Retirement') {
            updateCpfAmounts({ target });
        } else if (isMultiCurrency(selectedAccount) && currency === 'SGD') {
            setOriginalAmount(target.value);
        }
    };

    const handleFocus = ({ target }) => target.select();

    const updateCpfAmounts = ({ target }) => {
        if (code === 'CON') {
            wantAllocation();
        } else {
            setCpfAmounts({
                ordinaryAmount: target.value,
                specialAmount: 0,
                medisaveAmount: 0
            });
        }
    };

    useEffect(() => {
        // Any change supersedes a request still in flight, even when no new one is needed
        const request = ++allocationRequest.current;
        const amount = parseFloat(amountValue);
        if (!allocationWanted.current || selectedAccount?.type !== 'Retirement' || code !== 'CON'
            || isNaN(amount) || !date?.isValid()) {
            setAllocating(false);
            return;
        }
        setAllocating(true);
        const isCurrent = () => request === allocationRequest.current;
        const timer = setTimeout(() => getCpfAllocation(selectedAccount.id, amount, date.toISOString(), transactionToEdit?.id,
            (allocation) => {
                if (isCurrent()) {
                    if (allocation) {
                        setCpfAmounts(allocation);
                    }
                    setAllocating(false);
                }
            },
            ({ message }) => {
                if (isCurrent()) {
                    setAllocating(false);
                    showStatus('error', message);
                }
            },
        ), 300);
        return () => clearTimeout(timer);
    }, [ code, amountValue, date ]);

    const updateAmount = ({ target }) => {
        // A split entered by hand (e.g. a voluntary top-up) is kept, not re-allocated
        allocationWanted.current = false;
        const newCpfAmounts = { ...cpfAmounts, [target.name]: target.value };
        setCpfAmounts(newCpfAmounts);
        setAmountValue(Object.values(newCpfAmounts).reduce((a, i) => a + (parseFloat(i) || 0), 0).toFixed(2));
    };

    const lookupCategory = (_, value) => {
        if (!value) {
            return;
        }
        const currentTransactions : Transaction[] = Array.from(apiRef.current.getRowModels().values());
        const match = currentTransactions.find((t) => t.remarks === value);
        if (match) {
            setCategory(match.category);
        }
    };

    const shiftDate = (amount, unit) => {
        wantAllocation();
        setDate((date?.isValid() ? date : dayjs.utc()).add(amount, unit).startOf('day'));
    };

    const shiftMonth = (amount) =>
        setMonth((month?.isValid() ? month : dayjs.utc().startOf('month')).add(amount, 'month'));

    const fields = {
        date: (
            <DatePicker
                key="date"
                label="Date"
                value={date}
                format="YYYY-MM-DD"
                onChange={(newValue) => { wantAllocation(); setDate(newValue); }}
                slots={{ inputAdornment: StepperAdornment }}
                slotProps={{
                    textField: { variant: 'outlined' },
                    // @ts-ignore: extra props for the custom adornment slot
                    inputAdornment: { unit: 'day', onStep: (amount) => shiftDate(amount, 'day') },
                }}
            />
        ),
        month: (
            <DatePicker
                key="month"
                openTo="month"
                views={[ 'year', 'month' ]}
                label={`${selectedAccount?.type === 'Credit' ? 'Billing' : 'For'} Month`}
                value={month}
                format="YYYY MMM"
                onChange={(newValue) => setMonth(newValue)}
                slots={{ inputAdornment: StepperAdornment }}
                slotProps={{
                    textField: { variant: 'outlined' },
                    // @ts-ignore: extra props for the custom adornment slot
                    inputAdornment: { unit: 'month', onStep: shiftMonth },
                }}
                sx={{ display: (selectedAccount?.type === 'Credit' || code === 'CON') ? 'flex' : 'none' }}
            />
        ),
        creditDebit: (
            <ToggleButtonGroup
                key="creditDebit"
                color="info"
                value={side}
                exclusive
                fullWidth
                onChange={(_, s) => s && setSide(s)}
            >
                <ToggleButton value={1} aria-label="Credit">
                    Credit
                </ToggleButton>
                <ToggleButton value={-1} aria-label="Debit">
                    Debit
                </ToggleButton>
            </ToggleButtonGroup>
        ),
        amount: (
            <TextField
                key="amount"
                id="amount"
                required
                name="amount"
                label="Amount"
                value={amountValue}
                onChange={handleAmountChange}
                slotProps={{ htmlInput: numericProps}}
                onFocus={handleFocus}
            />
        ),
        fx: (
            <FxField
                key="fx"
                originalAmount={originalAmount}
                setOriginalAmount={setOriginalAmount}
                currency={currency}
                setCurrency={setCurrency}
                amountValue={amountValue}
            />
        ),
        remarks: (
            <AutoFill
                key="remarks"
                promise={suggestRemarks}
                initValue={transactionToEdit?.remarks}
                fieldProps={{
                    required: true,
                    slotProps: { htmlInput: { minLength: 2 } },
                    name: 'remarks',
                    label: 'Remarks'
                }}
                onChange={lookupCategory}
            />
        ),
        category: (
            <Autocomplete
                key="category"
                freeSolo
                options={categories}
                filterOptions={createFilterOptions({ limit: 5 })}
                value={category}
                onChange={(_, v) => setCategory(v)}
                renderInput={(params) => (
                    <TextField
                        required
                        name="category"
                        label="Category"
                        {...params}
                        slotProps={{
                            ...params.slotProps,
                            htmlInput: { ...params.slotProps.htmlInput, minLength: 2 }
                        }} />
                )}
            />
        ),
        code: (
            <Autocomplete
                key="code"
                freeSolo
                autoComplete
                options={cpfCodes.map((c) => c.code)}
                filterOptions={createFilterOptions({ limit: 5 })}
                getOptionLabel={(o) => cpfCodes.find(({ code }) => code === o) ? (o + ': ' + cpfCodes.find(({ code }) => code === o).description) : o}
                renderInput={(params) => (
                    <TextField
                        required
                        name="code"
                        label="Code"
                        {...params}
                        slotProps={{
                            ...params.slotProps,
                            htmlInput: { ...params.slotProps.htmlInput, minLength: 3, maxLength: 3 }
                        }} />
                )}
                value={code}
                onChange={(_, v) => { wantAllocation(); setCode(v?.toUpperCase() || ''); }}
            />
        ),
        company: (
            <Autocomplete
                key="company"
                freeSolo
                autoComplete
                options={recentCompanies}
                filterOptions={createFilterOptions({ limit: 5 })}
                defaultValue={transactionToEdit?.company || null}
                renderInput={(params) => (
                    <TextField name="company" label="Company" {...params} />
                )}
                sx={{ display: (code === 'CON') ? 'flex' : 'none' }}
            />
        ),
        ordinaryAmount: (
            <TextField
                required
                key="ordinaryAmount"
                name="ordinaryAmount"
                label="Ordinary Amount"
                value={cpfAmounts.ordinaryAmount}
                onChange={updateAmount}
                slotProps={{ htmlInput: numericPropsNegative }}
                onFocus={handleFocus}
            />
        ),
        specialAmount: (
            <TextField
                required
                key="specialAmount"
                name="specialAmount"
                label="Special Amount"
                value={cpfAmounts.specialAmount}
                onChange={updateAmount}
                slotProps={{ htmlInput: numericPropsNegative }}
                onFocus={handleFocus}
            />
        ),
        medisaveAmount: (
            <TextField
                required
                key="medisaveAmount"
                name="medisaveAmount"
                label="Medisave Amount"
                value={cpfAmounts.medisaveAmount}
                onChange={updateAmount}
                slotProps={{ htmlInput: numericPropsNegative }}
                onFocus={handleFocus}
            />
        ),
    };

    const cashFields = [
        fields.date,
        fields.creditDebit,
        fields.amount,
        fields.remarks,
        fields.category,
    ];
    const cpfFields = [
        fields.date,
        fields.code,
        fields.month,
        fields.company,
        fields.amount,
        fields.ordinaryAmount,
        fields.specialAmount,
        fields.medisaveAmount,
    ];

    const getFields = () => {
        if (selectedAccount.type === 'Retirement') {
            return cpfFields;
        }
        const result = [ ...cashFields ];
        if (isMultiCurrency(selectedAccount)) {
            result.splice(3, 0, fields.fx);
        }
        if (selectedAccount.type === 'Credit') {
            result.splice(1, 0, fields.month);
        }
        return result;
    };

    const addTransactionForm = (
        <form onSubmit={submit} autoComplete="off">
            <Stack spacing={2} sx={{
                mt: 1
            }}>
                <LocalizationProvider dateAdapter={AdapterDayjs}>
                    { getFields() }
                </LocalizationProvider>

                <Stack direction="row" sx={{
                    justifyContent: "space-between"
                }}>
                    <Button
                        type="submit"
                        loading={loading || allocating}
                        loadingPosition="center"
                        variant="contained"
                        color={transactionToEdit ? 'warning' : 'success'}
                    >
                        { transactionToEdit ? 'Save Changes' : 'Add Transaction' }
                    </Button>
                    <Button variant="contained" onClick={dismiss} autoFocus>
                        Cancel
                    </Button>
                </Stack>
            </Stack>
        </form>
    );

    return (
        <Dialog
            open
            fullWidth
            fullScreen={isMobile}
            aria-labelledby="add-transaction-dialog-title"
            aria-describedby="add-transaction-dialog-description"
        >
            <DialogTitle id="add-transaction-dialog-title">
                { transactionToEdit ? 'Edit' : 'Add' } Transaction
            </DialogTitle>
            <DialogContent>
                { selectedAccount && addTransactionForm }
            </DialogContent>
        </Dialog>
    );
};
export default AddTransactionDialog;
