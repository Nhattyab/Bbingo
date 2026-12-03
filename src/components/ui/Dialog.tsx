import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { cx } from './cx';

export interface DialogProps {
  isOpen: boolean;
  onClose: () => void;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
  closeOnBackdrop?: boolean;
  closeOnEscape?: boolean;
  showCloseButton?: boolean;
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  headerIcon?: React.ReactNode;
  footer?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

const SIZE_CLASSES: Record<NonNullable<DialogProps['size']>, string> = {
  sm: 'max-w-sm',
  md: 'max-w-md',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
  full: 'max-w-6xl',
};

export const Dialog: React.FC<DialogProps> = ({
  isOpen,
  onClose,
  size = 'md',
  closeOnBackdrop = true,
  closeOnEscape,
  showCloseButton,
  title,
  subtitle,
  headerIcon,
  footer,
  className,
  children,
}) => {
  const allowEscape = closeOnEscape ?? closeOnBackdrop;
  const displayClose = showCloseButton ?? closeOnBackdrop;

  useEffect(() => {
    if (!isOpen || !allowEscape) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, allowEscape, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
    >
      <div
        className="fixed inset-0 bg-[#0F172A]/60 backdrop-blur-[2px] transition-opacity duration-150"
        onClick={closeOnBackdrop ? onClose : undefined}
        aria-hidden="true"
      />

      <div
        className={cx(
          'relative z-10 w-full bg-white border border-[#E2E8F0] rounded-2xl shadow-[var(--shadow-modal)] max-h-[92vh] flex flex-col overflow-hidden',
          SIZE_CLASSES[size],
          className
        )}
      >
        {(title || subtitle) && (
          <DialogHeader
            title={title}
            subtitle={subtitle}
            icon={headerIcon}
            onClose={displayClose ? onClose : undefined}
          />
        )}
        <div className="flex-1 overflow-y-auto admin-scrollbar">{children}</div>
        {footer && <DialogFooter>{footer}</DialogFooter>}
      </div>
    </div>
  );
};

export interface DialogHeaderProps {
  title?: React.ReactNode;
  subtitle?: React.ReactNode;
  icon?: React.ReactNode;
  onClose?: () => void;
  className?: string;
}

export const DialogHeader: React.FC<DialogHeaderProps> = ({
  title,
  subtitle,
  icon,
  onClose,
  className,
}) => (
  <div
    className={cx(
      'px-4 sm:px-5 py-3.5 bg-white border-b border-[#E2E8F0] flex items-center justify-between gap-3 shrink-0',
      className
    )}
  >
    <div className="flex items-center gap-3 min-w-0">
      {icon && (
        <div className="w-9 h-9 rounded-lg bg-[#eff6ff] border border-[#bfdbfe] text-[#172554] flex items-center justify-center shrink-0">
          {icon}
        </div>
      )}
      <div className="min-w-0">
        {title && (
          <h3 className="font-display text-sm sm:text-base font-bold text-[#0F172A] truncate">
            {title}
          </h3>
        )}
        {subtitle && <p className="text-xs text-[#64748B] truncate">{subtitle}</p>}
      </div>
    </div>
    {onClose && (
      <button
        type="button"
        onClick={onClose}
        aria-label="Close dialog"
        className="min-h-[40px] min-w-[40px] sm:min-h-[36px] sm:min-w-[36px] rounded-lg bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#475569] hover:text-[#0F172A] flex items-center justify-center transition-colors cursor-pointer shrink-0"
      >
        <X className="w-4 h-4" />
      </button>
    )}
  </div>
);

export const DialogBody: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...rest
}) => (
  <div className={cx('p-4 sm:p-5 space-y-4', className)} {...rest}>
    {children}
  </div>
);

export const DialogFooter: React.FC<React.HTMLAttributes<HTMLDivElement>> = ({
  className,
  children,
  ...rest
}) => (
  <div
    className={cx(
      'px-4 sm:px-5 py-3 bg-[#F8FAFC] border-t border-[#E2E8F0] flex flex-wrap items-center justify-end gap-2 shrink-0',
      className
    )}
    {...rest}
  >
    {children}
  </div>
);
