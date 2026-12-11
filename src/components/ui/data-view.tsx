import { useCallback, useEffect, useMemo, useState, type Key, type ReactNode } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '@/lib/cn';
import { Button } from './button';

export type SortDirection = 'asc' | 'desc';

export type SortValue = string | number | boolean | Date | null | undefined;

export type TableSortController<K extends string = string> = {
  sortKey: K | null;
  sortDir: SortDirection;
  toggleSort: (key: K) => void;
};

function isBlankSortValue(v: SortValue): v is null | undefined {
  return v == null || (typeof v === 'string' && v.trim() === '');
}

/**
 * Type-aware comparator for table sorting:
 * - null / undefined / blank always sink to the bottom (both asc & desc)
 * - numbers & booleans compare numerically
 * - Date objects compare chronologically
 * - strings use natural localeCompare (case-insensitive, numeric: true so "1–2t" < "12–14t")
 */
export function compareSortValues(a: SortValue, b: SortValue, dir: SortDirection): number {
  const aBlank = isBlankSortValue(a);
  const bBlank = isBlankSortValue(b);
  if (aBlank && bBlank) return 0;
  if (aBlank) return 1;
  if (bBlank) return -1;

  let cmp = 0;
  if (a instanceof Date && b instanceof Date) {
    cmp = a.getTime() - b.getTime();
  } else if (typeof a === 'number' && typeof b === 'number') {
    cmp = a - b;
  } else if (typeof a === 'boolean' && typeof b === 'boolean') {
    cmp = Number(a) - Number(b);
  } else {
    cmp = String(a).localeCompare(String(b), undefined, {
      numeric: true,
      sensitivity: 'base',
    });
  }
  return dir === 'asc' ? cmp : -cmp;
}

/**
 * Reusable client-side table sort hook.
 * Cycle: asc (↑) → desc (↓) → default order (⇅).
 */
export function useTableSort<T, K extends string>(
  rows: readonly T[],
  accessors: Record<K, (row: T) => SortValue>,
  initial?: { key?: K | null; dir?: SortDirection },
): TableSortController<K> & { sortedRows: T[]; resetSort: () => void } {
  const [sortState, setSortState] = useState<{ key: K | null; dir: SortDirection }>({
    key: initial?.key ?? null,
    dir: initial?.dir ?? 'asc',
  });
  const sortKey = sortState.key;
  const sortDir = sortState.dir;

  const toggleSort = useCallback((key: K) => {
    setSortState((prev) => {
      if (prev.key !== key) {
        return { key, dir: 'asc' };
      }
      if (prev.dir === 'asc') {
        return { key, dir: 'desc' };
      }
      return { key: null, dir: 'asc' };
    });
  }, []);

  const resetSort = useCallback(() => {
    setSortState({
      key: initial?.key ?? null,
      dir: initial?.dir ?? 'asc',
    });
  }, [initial?.dir, initial?.key]);

  const sortedRows = useMemo(() => {
    if (!sortKey) return [...rows];
    const accessor = accessors[sortKey];
    if (!accessor) return [...rows];
    return [...rows].sort((a, b) => compareSortValues(accessor(a), accessor(b), sortDir));
  }, [rows, sortKey, sortDir, accessors]);

  return { sortedRows, sortKey, sortDir, toggleSort, resetSort };
}

export type DataViewMode = 'list' | 'grid';

const STORAGE_PREFIX = 'clox.dataView.';

export function useDataViewMode(
  storageKey: string,
  defaultMode: DataViewMode = 'list',
): [DataViewMode, (mode: DataViewMode) => void] {
  const [mode, setMode] = useState<DataViewMode>(() => {
    if (typeof window === 'undefined') return defaultMode;
    const stored = window.localStorage.getItem(`${STORAGE_PREFIX}${storageKey}`);
    return stored === 'grid' || stored === 'list' ? stored : defaultMode;
  });

  useEffect(() => {
    window.localStorage.setItem(`${STORAGE_PREFIX}${storageKey}`, mode);
  }, [mode, storageKey]);

  return [mode, setMode];
}

export function ViewModeToggle({
  value,
  onChange,
  className,
}: {
  value: DataViewMode;
  onChange: (mode: DataViewMode) => void;
  className?: string;
}) {
  const { t } = useTranslation('common');

  return (
    <div
      className={cn(
        'inline-flex rounded-clox-sm border border-clox-border bg-clox-surface p-0.5',
        className,
      )}
      role="group"
      aria-label={t('dataView.viewMode')}
    >
      <button
        type="button"
        className={cn(
          'cursor-pointer rounded-[5px] px-2.5 py-1.5 font-mono text-[11px] font-medium uppercase tracking-wide transition',
          value === 'list'
            ? 'bg-clox-navy-ink text-white'
            : 'text-clox-mute hover:text-clox-ink',
        )}
        aria-pressed={value === 'list'}
        onClick={() => onChange('list')}
      >
        {t('dataView.list')}
      </button>
      <button
        type="button"
        className={cn(
          'cursor-pointer rounded-[5px] px-2.5 py-1.5 font-mono text-[11px] font-medium uppercase tracking-wide transition',
          value === 'grid'
            ? 'bg-clox-navy-ink text-white'
            : 'text-clox-mute hover:text-clox-ink',
        )}
        aria-pressed={value === 'grid'}
        onClick={() => onChange('grid')}
      >
        {t('dataView.grid')}
      </button>
    </div>
  );
}

/** Mobile cards + desktop table (breakpoint md). */
export function ResponsiveDataView({
  cards,
  table,
  className,
}: {
  cards: ReactNode;
  table: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <div className="md:hidden">{cards}</div>
      <div className="hidden md:block">{table}</div>
    </div>
  );
}

export function CardCollection({
  mode = 'list',
  className,
  children,
}: {
  mode?: DataViewMode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        mode === 'grid'
          ? // Base 2-col so List/Grid is visibly different on phone-width viewports too.
            'grid grid-cols-2 gap-3 xl:grid-cols-3'
          : 'flex flex-col gap-3',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function DataTable<K extends string = string>({
  headers,
  children,
  footer,
  className,
  minWidthClassName = 'min-w-[40rem]',
  headerClassNames,
  sortKeys,
  sort,
}: {
  headers: ReactNode[];
  children: ReactNode;
  footer?: ReactNode;
  className?: string;
  minWidthClassName?: string;
  /** Optional per-column th classes (e.g. text-right to match action cells). */
  headerClassNames?: Array<string | undefined>;
  /** Parallel to `headers`; non-null keys make that column clickable to sort. */
  sortKeys?: Array<K | null | undefined>;
  /** Sort controller from `useTableSort` (or server-side sort handler). */
  sort?: TableSortController<K>;
}) {
  return (
    <div
      className={cn(
        'min-w-0 max-w-full overflow-x-auto rounded-clox-md border border-clox-border bg-clox-surface shadow-clox-1',
        className,
      )}
    >
      <table className={cn('w-full text-left text-sm', minWidthClassName)}>
        <thead className="bg-clox-surface-alt font-mono text-[11px] uppercase tracking-wide text-clox-faint">
          <tr>
            {headers.map((header, index) => {
              const colKey = sortKeys?.[index] ?? null;
              const colClass = headerClassNames?.[index];
              const isSortable = Boolean(colKey && sort);
              const isActive = Boolean(isSortable && sort?.sortKey === colKey);
              const isRight = Boolean(colClass?.includes('text-right'));
              const isCenter = Boolean(colClass?.includes('text-center'));
              const ariaSort = isSortable
                ? isActive
                  ? sort?.sortDir === 'asc'
                    ? 'ascending'
                    : 'descending'
                  : 'none'
                : undefined;

              return (
                <th
                  key={index}
                  aria-sort={ariaSort}
                  className={cn('px-4 py-3 font-medium', colClass)}
                >
                  {isSortable && colKey && sort ? (
                    <button
                      type="button"
                      onClick={() => sort.toggleSort(colKey)}
                      className={cn(
                        'group inline-flex w-full cursor-pointer items-center gap-1 select-none uppercase tracking-wide transition hover:text-clox-ink',
                        isActive ? 'text-clox-ink font-semibold' : 'text-clox-faint',
                        isRight ? 'justify-end' : isCenter ? 'justify-center' : 'justify-start',
                      )}
                    >
                      <span>{header}</span>
                      {isActive ? (
                        sort.sortDir === 'asc' ? (
                          <ArrowUp className="h-3.5 w-3.5 shrink-0 text-clox-orange" aria-hidden />
                        ) : (
                          <ArrowDown className="h-3.5 w-3.5 shrink-0 text-clox-orange" aria-hidden />
                        )
                      ) : (
                        <ArrowUpDown
                          className="h-3.5 w-3.5 shrink-0 opacity-40 transition group-hover:opacity-100"
                          aria-hidden
                        />
                      )}
                    </button>
                  ) : (
                    header
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>{children}</tbody>
        {footer ? <tfoot>{footer}</tfoot> : null}
      </table>
    </div>
  );
}

export const dataCardClassName =
  'rounded-clox-md border border-clox-border bg-clox-surface p-4 shadow-clox-1 transition hover:border-clox-orange';

export function DataCard({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return <div className={cn(dataCardClassName, className)}>{children}</div>;
}

/** Map items into list or grid of cards. */
export function DataCardList<T>({
  items,
  getKey,
  mode = 'list',
  renderItem,
  className,
}: {
  items: T[];
  getKey: (item: T) => Key;
  mode?: DataViewMode;
  renderItem: (item: T) => ReactNode;
  className?: string;
}) {
  return (
    <CardCollection mode={mode} className={className}>
      {items.map((item) => (
        <div
          key={getKey(item)}
          className={cn('min-w-0', mode === 'grid' && 'h-full')}
        >
          {renderItem(item)}
        </div>
      ))}
    </CardCollection>
  );
}

export function PaginationBar({
  page,
  totalPages,
  onPageChange,
  disabled = false,
  className,
  totalCount,
  hideOnSinglePage = false,
}: {
  page: number;
  totalPages: number;
  onPageChange: (nextPage: number) => void;
  disabled?: boolean;
  className?: string;
  totalCount?: number;
  hideOnSinglePage?: boolean;
}) {
  const { t } = useTranslation('common');
  const safeTotalPages = Math.max(1, totalPages);
  const safePage = Math.min(Math.max(1, page), safeTotalPages);

  if (hideOnSinglePage && safeTotalPages <= 1) {
    return null;
  }

  return (
    <div
      className={cn(
        'mt-4 flex flex-wrap items-center justify-between gap-3 text-sm text-clox-mute',
        className,
      )}
    >
      <Button
        type="button"
        variant="secondary"
        disabled={disabled || safePage <= 1}
        onClick={() => onPageChange(safePage - 1)}
      >
        {t('previous')}
      </Button>
      <span className="order-first w-full text-center sm:order-none sm:w-auto font-medium">
        {t('pageOf', { page: safePage, totalPages: safeTotalPages })}
        {typeof totalCount === 'number' ? ` (${t('totalCount', { count: totalCount })})` : ''}
      </span>
      <Button
        type="button"
        variant="secondary"
        disabled={disabled || safePage >= safeTotalPages}
        onClick={() => onPageChange(safePage + 1)}
      >
        {t('next')}
      </Button>
    </div>
  );
}

export function useClientPagination<T>(items: readonly T[], pageSize = 10) {
  const [page, setPage] = useState(1);
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);

  useEffect(() => {
    if (page !== safePage) {
      setPage(safePage);
    }
  }, [page, safePage]);

  const pagedItems = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return items.slice(start, start + pageSize);
  }, [items, safePage, pageSize]);

  return {
    page: safePage,
    setPage,
    totalPages,
    total: items.length,
    pagedItems,
  };
}
