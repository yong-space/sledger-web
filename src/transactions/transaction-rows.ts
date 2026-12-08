import { Transaction } from '../core/types';

// The free DataGrid only accepts one row per apiRef.updateRows() call, so grid changes go
// through the transactions atom instead: build the next row list here and set it once.

// Grid rows show "Category: Sub" when the sub-category adds information.
// Safe to apply to rows that already carry the combined label.
export const withCategoryLabel = <T extends Transaction>(tx: T): T => {
    const category = tx.category && tx.category.indexOf(':') === -1 && tx.subCategory && tx.subCategory !== tx.category
        ? `${tx.category}: ${tx.subCategory}`
        : tx.category;
    return { ...tx, category };
};

// Replace rows already in the grid with their server version; rows the server did not return are kept
export const refreshRows = <T extends Transaction>(rows: T[], serverRows: T[]): T[] => {
    const serverById = new Map(serverRows.map((row) => [ row.id, row ]));
    return rows.map((row) => serverById.has(row.id) ? withCategoryLabel(serverById.get(row.id)) : row);
};

// refreshRows, plus append server rows that are not in the grid yet
export const upsertRows = <T extends Transaction>(rows: T[], serverRows: T[]): T[] => {
    const existingIds = new Set(rows.map(({ id }) => id));
    return [
        ...refreshRows(rows, serverRows),
        ...serverRows.filter(({ id }) => !existingIds.has(id)).map(withCategoryLabel),
    ];
};

// Amount-like fields that add up when two transactions become one (CPF splits included)
const summedFields = [ 'amount', 'originalAmount', 'ordinaryAmount', 'specialAmount', 'medisaveAmount' ];
const round2 = (n: number) => Math.round(n * 100) / 100;

// Fold `others` into a copy of `main`: amounts are summed, distinct remarks are joined; everything else is main's
export const mergeTransactions = <T extends Transaction>(main: T, others: T[]): T => {
    const merged: any = { ...main };
    for (const other of others as any[]) {
        for (const field of summedFields) {
            if (typeof merged[field] === 'number' && typeof other[field] === 'number') {
                merged[field] = round2(merged[field] + other[field]);
            }
        }
        if (other.remarks && other.remarks !== merged.remarks) {
            merged.remarks = merged.remarks ? `${merged.remarks} ${other.remarks}` : other.remarks;
        }
    }
    return merged;
};
