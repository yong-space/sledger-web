import CallSplitIcon from '@mui/icons-material/CallSplit';
import VerticalAlignBottomIcon from '@mui/icons-material/VerticalAlignBottom';
import VerticalAlignTopIcon from '@mui/icons-material/VerticalAlignTop';
import Autocomplete, { autocompleteClasses, createFilterOptions } from '@mui/material/Autocomplete';
import { inputBaseClasses } from '@mui/material/InputBase';
import IconButton from '@mui/material/IconButton';
import { alpha } from '@mui/material/styles';
import Table from '@mui/material/Table';
import TableBody from '@mui/material/TableBody';
import TableCell from '@mui/material/TableCell';
import TableHead from '@mui/material/TableHead';
import TableRow from '@mui/material/TableRow';
import TextField from '@mui/material/TextField';
import Tooltip from '@mui/material/Tooltip';
import { DataGrid, useGridApiContext } from '@mui/x-data-grid';
import { AdapterDayjs } from '@mui/x-date-pickers/AdapterDayjs';
import { DatePicker } from '@mui/x-date-pickers/DatePicker';
import { LocalizationProvider } from '@mui/x-date-pickers/LocalizationProvider';
import dayjs from 'dayjs';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import styled, { css } from 'styled-components';
import api from '../core/api';
import ConfirmDialog from '../core/confirm-dialog';
import state from '../core/state';
import { formatDate, formatDecimal, formatMonth } from '../util/formatters';
import AutoFill from './auto-fill';
import SplitTransactionDialog from './split-transaction-dialog';
import { mergeTransactions } from './transaction-rows';

const compactInput = css`
    .${inputBaseClasses.input} { padding: .4rem .7rem; font-size: 14px; }
`;

const compactAutocomplete = css`
    .${autocompleteClasses.inputRoot} {
        padding: 0 .4rem; font-size: 14px;
        input.${autocompleteClasses.input} { padding: .4rem }
    }
`;

const CompactTextField = styled(TextField)`${compactInput}`;
const CompactDatePicker = styled(DatePicker)`${compactInput}`;
const CompactAutoFill = styled(AutoFill)`${compactAutocomplete}`;
const CompactAutocomplete = styled(Autocomplete)`${compactAutocomplete}`;

const NumberEditor = (props) => {
    const { id, value, field } = props;
    const apiRef = useGridApiContext();

    return (
        <CompactTextField
            size="small"
            type="number"
            defaultValue={value}
            onChange={({ target }) => apiRef.current.setEditCellValue({ id, field, value: target.value })}
        />
    );
};

const DateEditor = (props) => {
    const { id, value, field } = props;
    const apiRef = useGridApiContext();

    return (
        <CompactDatePicker
            value={dayjs.utc(value)}
            format="YYYY-MM-DD"
            onChange={(v) => apiRef.current.setEditCellValue({ id, field, value: v.toISOString() })}
            slotProps={{ textField: { size: 'small' } }}
        />
    );
};

const MonthEditor = (props) => {
    const { id, value, field } = props;
    const apiRef = useGridApiContext();

    return (
        <CompactDatePicker
            openTo="month"
            views={[ 'year', 'month' ]}
            value={dayjs.utc(value)}
            format="YYYY MMM"
            onChange={(v) => apiRef.current.setEditCellValue({ id, field, value: v.toISOString() })}
            slotProps={{ textField: { size: 'small' } }}
        />
    );
};

const RemarksEditor = (props) => {
    const { id, value, field, hasFocus } = props;
    const apiRef = useGridApiContext();
    const ref = useRef(null);
    const { suggestRemarks } = api();
    const transactions = state.useState(state.transactions)[0];

    useLayoutEffect(() => {
        if (hasFocus) {
            // @ts-ignore
            ref.current.focus();
        }
    }, [ hasFocus ]);

    const handleChange = (_, v) => {
        apiRef.current.setEditCellValue({ id, field, value: v?.label || v });
        const match = transactions.find((t) => t.remarks === v);
        if (match) {
            apiRef.current.setEditCellValue({ id, field: 'category', value: match.category });
            apiRef.current.setEditCellValue({ id, field: 'subCategory', value: match.subCategory });
        }
    };

    return (
        <CompactAutoFill
            promise={suggestRemarks}
            initValue={value || ""}
            onChange={handleChange}
            onBlur={(e) => handleChange(e, e.target.value)}
            disableClearable
            sx={{ flex: 1 }}
            fieldProps={{
                inputRef: ref,
                slotProps: { htmlInput: { minLength: 2 } },
                name: 'remarks',
                size: 'small',
            }}
        />
    );
};

const CategoryEditor = (props) => {
    const [ categories, setCategories ] = state.useState(state.categories);
    const { id, value, field, hasFocus } = props;
    const apiRef = useGridApiContext();
    const ref = useRef(null);
    const { getCategories } = api();

    useEffect(() => {
        if (categories.length > 0) {
            return;
        }
        getCategories((response) => {
            const processed = response.map(({ category, subCategory }) =>
                subCategory && subCategory !== category ? `${category}: ${subCategory}` : category);
            setCategories(processed);
        });
    }, []);

    useLayoutEffect(() => {
        if (hasFocus) {
            // @ts-ignore
            ref.current.focus();
        }
    }, [ hasFocus ]);

    const handleChange = (_, v) => {
        apiRef.current.setEditCellValue({ id, field, value: v?.label || v });
    };

    return (
        <CompactAutocomplete
            freeSolo
            options={categories}
            filterOptions={createFilterOptions({ limit: 5 })}
            value={value || ""}
            onChange={handleChange}
            // @ts-ignore
            onBlur={(e) => handleChange(e, e.target.value)}
            disableClearable
            sx={{ flex: 1 }}
            renderInput={(params) => (
                <TextField
                    inputRef={ref}
                    name="category"
                    size="small"
                    {...params}
                />
            )}
        />
    );
};

// Read-only preview of a merge, styled like a diff: the two rows being replaced in red,
// the merged result in green, using the grid's own columns and formatting
const MergePreview = ({ columns, upper, lower }) => {
    const merged = mergeTransactions(upper, [ lower ]);
    const cellProps = (col) => ({
        align: col.type === 'number' ? 'right' as const : 'left' as const,
        // dates, months and amounts stay on one line; text columns take the wrapping
        sx: col.type === 'number' || col.type === 'date' ? { whiteSpace: 'nowrap' } : undefined,
    });
    const value = (tx, col) => col.valueFormatter ? col.valueFormatter(tx[col.field]) : tx[col.field];
    const diffRow = (tx, colour, marker) => (
        <TableRow key={marker + tx.id} sx={{ bgcolor: (theme) => alpha(theme.palette[colour].main, 0.15) }}>
            <TableCell aria-hidden sx={{ color: `${colour}.light`, pr: 0, width: '1em' }}>{marker}</TableCell>
            { columns.map((col) => <TableCell key={col.field} {...cellProps(col)}>{value(tx, col)}</TableCell>) }
        </TableRow>
    );
    return (
        <Table size="small" aria-label="Merge preview">
            <TableHead>
                <TableRow>
                    <TableCell sx={{ pr: 0 }} />
                    { columns.map((col) => <TableCell key={col.field} {...cellProps(col)}>{col.headerName}</TableCell>) }
                </TableRow>
            </TableHead>
            <TableBody>
                { diffRow(upper, 'error', '−') }
                { diffRow(lower, 'error', '−') }
                { diffRow(merged, 'success', '+') }
            </TableBody>
        </Table>
    );
};

const ImportGrid = ({ apiRef, transactions, setTransactions, accountType, selectionModel, setSelectionModel }) => {
    const { showStatus } = api();
    const [ mergePair, setMergePair ] = useState(null);
    const [ txToSplit, setTxToSplit ] = useState();
    const columns = {
        date: { editable: true, width: 150, field: 'date', headerName: 'Date', type: 'date', valueFormatter: formatDate, renderEditCell: (p) => <DateEditor {...p} /> },
        billingMonth: { editable: true, width: 150, field: 'billingMonth', headerName: 'Bill', type: 'date', valueFormatter: formatMonth, renderEditCell: (p) => <MonthEditor {...p} /> },
        forMonth: { editable: true, field: 'forMonth', headerName: 'Month' },
        amount: { editable: true, field: 'amount', headerName: 'Amount', type: 'number', valueFormatter: formatDecimal, renderEditCell: (p) => <NumberEditor {...p} /> },
        originalAmount: { editable: true, field: 'originalAmount', type: 'number', headerName: 'Original', valueFormatter: formatDecimal },
        remarks: { editable: true, flex: 1, field: 'remarks', headerName: 'Remarks', renderEditCell: (p) => <RemarksEditor {...p} /> },
        category: { editable: true, width: 200, field: 'category', headerName: 'Category', renderEditCell: (p) => <CategoryEditor {...p} /> },
        code: { editable: true, field: 'code', headerName: 'Code' },
        company: { editable: true, field: 'company', headerName: 'Company' },
        ordinaryAmount: { editable: true, field: 'ordinaryAmount', headerName: 'Ordinary', type: 'number', valueFormatter: formatDecimal },
        specialAmount: { editable: true, field: 'specialAmount', headerName: 'Special', type: 'number', valueFormatter: formatDecimal },
        medisaveAmount: { editable: true, field: 'medisaveAmount', headerName: 'Medisave', type: 'number', valueFormatter: formatDecimal },
    };

    // Neighbours follow what is on screen (current sort order), not the order the file was parsed in
    const neighbourId = (id, offset) => {
        const sortedIds = apiRef.current.getSortedRowIds();
        return sortedIds[sortedIds.indexOf(id) + offset];
    };

    const requestMerge = (id, offset) => {
        const otherId = neighbourId(id, offset);
        if (otherId === undefined) {
            return;
        }
        if ([ id, otherId ].some((rowId) => apiRef.current.getRowMode(rowId) === 'edit')) {
            showStatus('warning', 'Finish editing before merging');
            return;
        }
        // the upper row is kept, so the merged transaction takes its date and category
        const [ upper, lower ] = offset < 0 ? [ otherId, id ] : [ id, otherId ];
        setMergePair({ upper: apiRef.current.getRow(upper), lower: apiRef.current.getRow(lower) });
    };

    const actionsColumn = {
        field: 'actions',
        headerName: '',
        width: 120,
        sortable: false,
        filterable: false,
        renderCell: ({ id, row }) => (
            <>
                <Tooltip title="Split transaction">
                    <IconButton
                        size="small"
                        aria-label="Split transaction"
                        onClick={(e) => { e.stopPropagation(); setTxToSplit(row); }}
                    >
                        <CallSplitIcon fontSize="small" />
                    </IconButton>
                </Tooltip>
                <Tooltip title="Merge with row above">
                    <span>
                        <IconButton
                            size="small"
                            aria-label="Merge with row above"
                            disabled={neighbourId(id, -1) === undefined}
                            onClick={(e) => { e.stopPropagation(); requestMerge(id, -1); }}
                        >
                            <VerticalAlignTopIcon fontSize="small" />
                        </IconButton>
                    </span>
                </Tooltip>
                <Tooltip title="Merge with row below">
                    <span>
                        <IconButton
                            size="small"
                            aria-label="Merge with row below"
                            disabled={neighbourId(id, 1) === undefined}
                            onClick={(e) => { e.stopPropagation(); requestMerge(id, 1); }}
                        >
                            <VerticalAlignBottomIcon fontSize="small" />
                        </IconButton>
                    </span>
                </Tooltip>
            </>
        ),
    };

    const cashFields = [ columns.date, columns.amount, columns.remarks, columns.category ];
    const creditFields = [ ...cashFields ];
    creditFields.splice(1, 0, columns.billingMonth);
    const retirementFields = [ columns.date, columns.forMonth, columns.code, columns.company, columns.amount, columns.ordinaryAmount, columns.specialAmount, columns.medisaveAmount ];

    const columnMap = {
        Cash: [ ...cashFields, actionsColumn ],
        Credit: [ ...creditFields, actionsColumn ],
        Retirement: [ ...retirementFields, actionsColumn ],
    };

    const maxGridSize = {
        flex: 'none', // let the height prop size the grid instead of flex-filling the import page
        maxWidth: '100%', // of the page, not 100vw: that includes any vertical scrollbar and would overflow sideways
        maxHeight: `calc(100vh - 14rem)`,
    };

    const handleProcessRowUpdate = (newRow, _) => {
        setTransactions(prevTransactions =>
            prevTransactions.map(tx =>
                tx.id === newRow.id ? { ...tx, ...newRow } : tx
            )
        );
        return newRow;
    };

    const confirmMerge = () => {
        const { upper, lower } = mergePair;
        const merged = mergeTransactions(upper, [ lower ]);
        setTransactions((rows) => rows
            .filter(({ id }) => id !== lower.id)
            .map((row) => row.id === upper.id ? merged : row));
        // keep the rest of the import selection; the merged row is imported if either half was
        setSelectionModel((model) => {
            const ids = new Set(model.ids);
            if (ids.has(lower.id)) {
                ids.add(upper.id);
            }
            ids.delete(lower.id);
            return { type: 'include', ids };
        });
        setMergePair(null);
    };

    const handleProcessRowUpdateError = (error) => console.error('Row update error:', error);

    return (
        <LocalizationProvider dateAdapter={AdapterDayjs}>
            <DataGrid
                apiRef={apiRef}
                height="calc(100vh - 16rem)"
                checkboxSelection
                disableRowSelectionExcludeModel
                disableRowSelectionOnClick
                autoPageSize
                disableColumnMenu
                rows={transactions}
                columns={columnMap[accountType]}
                editMode="row"
                processRowUpdate={handleProcessRowUpdate}
                onProcessRowUpdateError={handleProcessRowUpdateError}
                sx={maxGridSize}
                rowSelectionModel={selectionModel}
                onRowSelectionModelChange={(n) => setSelectionModel(n)}
                initialState={{
                    density: 'compact',
                    sorting: {
                        sortModel: [{ field: 'date', sort: 'asc' }],
                    },
                }}
            />
            { mergePair && (
                <ConfirmDialog
                    open
                    setOpen={(open) => !open && setMergePair(null)}
                    title="Merge Transactions"
                    maxWidth="md"
                    message={(
                        <MergePreview
                            columns={columnMap[accountType].filter(({ field }) => field !== 'actions')}
                            upper={mergePair.upper}
                            lower={mergePair.lower}
                        />
                    )}
                    confirm={confirmMerge}
                />
            )}
            { txToSplit && (
                <SplitTransactionDialog
                    mode="import"
                    tx={txToSplit}
                    setTx={setTxToSplit}
                    apiRef={apiRef}
                    selectionModel={selectionModel}
                    setSelectionModel={setSelectionModel}
                    setTransactions={setTransactions}
                />
            )}
        </LocalizationProvider>
    );
};
export default ImportGrid;
