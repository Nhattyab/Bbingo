import React from 'react';
import { cx } from './cx';

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  variant?: 'default' | 'tertiary' | 'subtle' | 'elevated';
  padding?: 'none' | 'sm' | 'md' | 'lg';
}

const CARD_VARIANTS: Record<NonNullable<CardProps['variant']>, string> = {
  default: 'bg-white border border-[#E2E8F0] shadow-[var(--shadow-xs)]',
  tertiary: 'bg-[#F1F5F9] border border-[#CBD5E1]',
  subtle: 'bg-[#F8FAFC] border border-[#E2E8F0]',
  elevated: 'bg-white border border-[#E2E8F0] shadow-[var(--shadow-sm)]',
};

const CARD_PADDING: Record<NonNullable<CardProps['padding']>, string> = {
  none: '',
  sm: 'p-3.5 sm:p-4',
  md: 'p-4 sm:p-5',
  lg: 'p-5 sm:p-6',
};

export const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ variant = 'default', padding = 'md', className, children, ...rest }, ref) => (
    <div
      ref={ref}
      className={cx('rounded-xl text-[#334155]', CARD_VARIANTS[variant], CARD_PADDING[padding], className)}
      {...rest}
    >
      {children}
    </div>
  )
);
Card.displayName = 'Card';

export const CardHeader: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...rest
}) => (
  <div
    className={cx('flex items-start justify-between gap-3 pb-3 border-b border-[#E2E8F0]', className)}
    {...rest}
  >
    {children}
  </div>
);

export const CardTitle: React.FC<React.HTMLAttributes<HTMLHeadingElement>> = ({
  className,
  children,
  ...rest
}) => (
  <h3 className={cx('font-display text-base font-bold text-[#0F172A] leading-snug', className)} {...rest}>
    {children}
  </h3>
);

export const CardDescription: React.FC<React.HTMLAttributes<HTMLParagraphElement>> = ({
  className,
  children,
  ...rest
}) => (
  <p className={cx('text-xs sm:text-sm text-[#64748B] leading-relaxed', className)} {...rest}>
    {children}
  </p>
);

export const CardContent: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...rest
}) => (
  <div className={cx('pt-4', className)} {...rest}>
    {children}
  </div>
);

export const CardFooter: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...rest
}) => (
  <div
    className={cx('pt-3 mt-4 border-t border-[#E2E8F0] flex flex-wrap items-center justify-end gap-2', className)}
    {...rest}
  >
    {children}
  </div>
);
