import React from 'react';
import { cx } from './cx';

export const TableContainer: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...rest
}) => (
  <div
    className={cx(
      'w-full overflow-x-auto rounded-xl border border-[#E2E8F0] bg-white shadow-[var(--shadow-xs)] admin-scrollbar',
      className
    )}
    {...rest}
  >
    {children}
  </div>
);

export const Table: React.FC<React.TableHTMLAttributes<HTMLTableElement>> = ({
  className,
  children,
  ...rest
}) => (
  <table
    className={cx('w-full border-collapse text-left text-xs sm:text-sm text-[#334155]', className)}
    {...rest}
  >
    {children}
  </table>
);

export const TableHeader: React.FC<React.HTMLAttributes<HTMLTableSectionElement>> = ({
  className,
  children,
  ...rest
}) => (
  <thead
    className={cx('bg-[#F1F5F9] border-b border-[#E2E8F0] text-[#475569]', className)}
    {...rest}
  >
    {children}
  </thead>
);

export const TableBody: React.FC<React.HTMLAttributes<HTMLTableSectionElement>> = ({
  className,
  children,
  ...rest
}) => (
  <tbody className={cx('divide-y divide-[#E2E8F0] bg-white', className)} {...rest}>
    {children}
  </tbody>
);

export const TableRow: React.FC<React.HTMLAttributes<HTMLTableRowElement>> = ({
  className,
  children,
  ...rest
}) => (
  <tr
    className={cx('transition-colors duration-150 hover:bg-[#F8FAFC]', className)}
    {...rest}
  >
    {children}
  </tr>
);

export interface TableHeadProps extends React.ThHTMLAttributes<HTMLTableCellElement> {
  align?: 'left' | 'center' | 'right';
}

export const TableHead: React.FC<TableHeadProps> = ({
  align = 'left',
  className,
  children,
  ...rest
}) => (
  <th
    scope="col"
    className={cx(
      'px-3.5 py-2.5 font-display text-xs font-semibold text-[#475569] whitespace-nowrap',
      align === 'right' && 'text-right',
      align === 'center' && 'text-center',
      className
    )}
    {...rest}
  >
    {children}
  </th>
);

export interface TableCellProps extends React.TdHTMLAttributes<HTMLTableCellElement> {
  align?: 'left' | 'center' | 'right';
  tabular?: boolean;
}

export const TableCell: React.FC<TableCellProps> = ({
  align = 'left',
  tabular = false,
  className,
  children,
  ...rest
}) => (
  <td
    className={cx(
      'px-3.5 py-3 text-xs sm:text-sm text-[#334155] align-middle',
      tabular && 'font-mono tabular-nums',
      align === 'right' && 'text-right',
      align === 'center' && 'text-center',
      className
    )}
    {...rest}
  >
    {children}
  </td>
);

export interface TableEmptyProps {
  colSpan: number;
  title: string;
  description?: string;
  action?: React.ReactNode;
}

export const TableEmpty: React.FC<TableEmptyProps> = ({
  colSpan,
  title,
  description,
  action,
}) => (
  <tr>
    <td colSpan={colSpan} className="px-4 py-10 text-center">
      <p className="font-display text-sm font-semibold text-[#0F172A]">{title}</p>
      {description && <p className="text-xs text-[#64748B] mt-1 max-w-md mx-auto">{description}</p>}
      {action && <div className="mt-3 flex justify-center">{action}</div>}
    </td>
  </tr>
);
