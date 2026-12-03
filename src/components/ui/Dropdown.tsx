import React, { useEffect, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { FormField } from './Input';
import { cx } from './cx';

export interface SelectOption {
  value: string;
  label: string;
  disabled?: boolean;
}

export interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  hint?: string;
  error?: string | null;
  options?: SelectOption[];
  containerClassName?: string;
}

export const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  (
    { id, label, hint, error, required, options, children, containerClassName, className, disabled, ...rest },
    ref
  ) => {
    const generatedId = React.useId();
    const selectId = id || generatedId;

    const control = (
      <div className="relative w-full">
        <select
          ref={ref}
          id={selectId}
          required={required}
          disabled={disabled}
          aria-invalid={Boolean(error) || undefined}
          className={cx(
            'w-full appearance-none min-h-[44px] sm:min-h-[40px] rounded-lg border bg-white pl-3 pr-9 py-2 text-sm text-[#0F172A] transition-colors duration-150 focus:outline-none cursor-pointer',
            error
              ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-2 focus:ring-[#DC2626]/20'
              : 'border-[#CBD5E1] focus:border-[#172554] focus:ring-2 focus:ring-[#172554]/15',
            disabled && 'bg-[#F1F5F9] text-[#64748B] cursor-not-allowed opacity-75',
            className
          )}
          {...rest}
        >
          {options
            ? options.map((opt) => (
                <option key={opt.value} value={opt.value} disabled={opt.disabled}>
                  {opt.label}
                </option>
              ))
            : children}
        </select>
        <ChevronDown
          className="w-4 h-4 text-[#64748B] pointer-events-none absolute right-3 top-1/2 -translate-y-1/2"
          aria-hidden="true"
        />
      </div>
    );

    if (!label && !hint && !error) {
      return <div className={containerClassName}>{control}</div>;
    }

    return (
      <FormField id={selectId} label={label} hint={hint} error={error} required={required} className={containerClassName}>
        {control}
      </FormField>
    );
  }
);
Select.displayName = 'Select';

export interface DropdownMenuItem {
  id: string;
  label: string;
  icon?: React.ReactNode;
  onSelect: () => void;
  destructive?: boolean;
  disabled?: boolean;
}

export interface DropdownProps {
  trigger: React.ReactNode;
  items: DropdownMenuItem[];
  align?: 'left' | 'right';
  className?: string;
}

export const Dropdown: React.FC<DropdownProps> = ({
  trigger,
  items,
  align = 'right',
  className,
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEscape);
    };
  }, [open]);

  return (
    <div ref={rootRef} className={cx('relative inline-block text-left', className)}>
      <div
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="inline-flex"
      >
        {trigger}
      </div>

      {open && (
        <div
          role="menu"
          className={cx(
            'absolute z-40 mt-1.5 min-w-[180px] rounded-xl border border-[#E2E8F0] bg-white p-1 shadow-[var(--shadow-sm)]',
            align === 'right' ? 'right-0' : 'left-0'
          )}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onClick={() => {
                if (item.disabled) return;
                setOpen(false);
                item.onSelect();
              }}
              className={cx(
                'w-full min-h-[38px] flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-xs font-medium text-left transition-colors cursor-pointer whitespace-nowrap',
                'disabled:opacity-50 disabled:cursor-not-allowed',
                item.destructive
                  ? 'text-[#991B1B] hover:bg-[#FEF2F2]'
                  : 'text-[#334155] hover:bg-[#F1F5F9]'
              )}
            >
              {item.icon && <span className="inline-flex shrink-0">{item.icon}</span>}
              <span className="truncate">{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
