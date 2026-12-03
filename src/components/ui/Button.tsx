import React from 'react';
import { Loader2 } from 'lucide-react';
import type { ButtonRole } from '../../design-system/tokens';
import { cx } from './cx';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonRole;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  loading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
  fullWidth?: boolean;
}

const VARIANT_CLASSES: Record<ButtonRole, string> = {
  primary:
    'bg-[#172554] text-white border border-transparent hover:bg-[#1e3a8a] active:bg-[#0f172a] shadow-[var(--shadow-xs)]',
  secondary:
    'bg-[#7C3AED] text-white border border-transparent hover:bg-[#6d28d9] active:bg-[#5b21b6] shadow-[var(--shadow-xs)]',
  accent:
    'bg-[#14B8A6] text-white border border-transparent hover:bg-[#0d9488] active:bg-[#0f766e] shadow-[var(--shadow-xs)]',
  success:
    'bg-[#16A34A] text-white border border-transparent hover:bg-[#15803D] active:bg-[#166534] shadow-[var(--shadow-xs)]',
  warning:
    'bg-[#D97706] text-white border border-transparent hover:bg-[#B45309] active:bg-[#92400E] shadow-[var(--shadow-xs)]',
  danger:
    'bg-[#DC2626] text-white border border-transparent hover:bg-[#B91C1C] active:bg-[#991B1B] shadow-[var(--shadow-xs)]',
  neutral:
    'bg-[#F1F5F9] text-[#334155] border border-[#CBD5E1] hover:bg-[#E2E8F0] active:bg-[#CBD5E1]',
  outline:
    'bg-white text-[#334155] border border-[#CBD5E1] hover:bg-[#F8FAFC] active:bg-[#F1F5F9]',
  ghost:
    'bg-transparent text-[#475569] border border-transparent hover:bg-[#F1F5F9] hover:text-[#0F172A] active:bg-[#E2E8F0]',
};

const SIZE_CLASSES: Record<'xs' | 'sm' | 'md' | 'lg', string> = {
  xs: 'min-h-[34px] sm:min-h-[32px] px-2.5 py-1 text-xs gap-1.5 rounded-md',
  sm: 'min-h-[40px] sm:min-h-[38px] px-3.5 py-1.5 text-xs gap-1.5 rounded-lg',
  md: 'min-h-[44px] sm:min-h-[40px] px-4 py-2 text-sm gap-2 rounded-lg',
  lg: 'min-h-[48px] px-5 py-2.5 text-sm gap-2 rounded-xl',
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      variant = 'primary',
      size = 'md',
      loading = false,
      leftIcon,
      rightIcon,
      fullWidth = false,
      disabled,
      className,
      children,
      type = 'button',
      ...rest
    },
    ref
  ) => {
    const isDisabled = Boolean(disabled || loading);

    return (
      <button
        ref={ref}
        type={type}
        disabled={isDisabled}
        aria-busy={loading || undefined}
        className={cx(
          'inline-flex items-center justify-center font-display font-semibold tracking-tight whitespace-nowrap shrink-0 select-none transition-colors duration-150 ease-[var(--ease-ui)] cursor-pointer',
          'disabled:opacity-50 disabled:cursor-not-allowed disabled:pointer-events-none',
          'active:scale-[0.985]',
          VARIANT_CLASSES[variant],
          SIZE_CLASSES[size],
          fullWidth && 'w-full',
          className
        )}
        {...rest}
      >
        {loading ? (
          <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
        ) : (
          leftIcon && <span className="inline-flex shrink-0">{leftIcon}</span>
        )}
        {children && <span className="truncate">{children}</span>}
        {!loading && rightIcon && <span className="inline-flex shrink-0">{rightIcon}</span>}
      </button>
    );
  }
);

Button.displayName = 'Button';
