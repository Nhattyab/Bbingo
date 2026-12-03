import React from 'react';
import { AlertCircle } from 'lucide-react';
import { cx } from './cx';

export interface FormFieldProps {
  id?: string;
  label?: string;
  hint?: string;
  error?: string | null;
  required?: boolean;
  className?: string;
  children: React.ReactNode;
}

export const FormField: React.FC<FormFieldProps> = ({
  id,
  label,
  hint,
  error,
  required,
  className,
  children,
}) => (
  <div className={cx('space-y-1.5 w-full', className)}>
    {label && (
      <label htmlFor={id} className="block font-display text-xs font-semibold text-[#0F172A]">
        {label}
        {required && <span className="text-[#DC2626] ml-0.5" aria-hidden="true">*</span>}
      </label>
    )}
    {children}
    {error ? (
      <p role="alert" className="flex items-center gap-1.5 text-xs font-medium text-[#991B1B]">
        <AlertCircle className="w-3.5 h-3.5 shrink-0 text-[#DC2626]" aria-hidden="true" />
        <span>{error}</span>
      </p>
    ) : (
      hint && <p className="text-xs text-[#64748B] leading-snug">{hint}</p>
    )}
  </div>
);

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  hint?: string;
  error?: string | null;
  tabular?: boolean;
  leftAddon?: React.ReactNode;
  rightAddon?: React.ReactNode;
  containerClassName?: string;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      id,
      label,
      hint,
      error,
      required,
      tabular = false,
      leftAddon,
      rightAddon,
      containerClassName,
      className,
      disabled,
      ...rest
    },
    ref
  ) => {
    const generatedId = React.useId();
    const inputId = id || generatedId;

    const field = (
      <div
        className={cx(
          'flex items-center w-full min-h-[44px] sm:min-h-[40px] rounded-lg border bg-white transition-colors duration-150',
          error
            ? 'border-[#DC2626] focus-within:border-[#DC2626] focus-within:ring-2 focus-within:ring-[#DC2626]/20'
            : 'border-[#CBD5E1] focus-within:border-[#172554] focus-within:ring-2 focus-within:ring-[#172554]/15',
          disabled && 'bg-[#F1F5F9] text-[#64748B] cursor-not-allowed opacity-75'
        )}
      >
        {leftAddon && (
          <span className="pl-3 pr-1 text-[#64748B] inline-flex items-center shrink-0">
            {leftAddon}
          </span>
        )}
        <input
          ref={ref}
          id={inputId}
          required={required}
          disabled={disabled}
          aria-invalid={Boolean(error) || undefined}
          className={cx(
            'w-full bg-transparent px-3 py-2 text-sm text-[#0F172A] placeholder:text-[#94A3B8] focus:outline-none disabled:cursor-not-allowed',
            tabular && 'font-mono tabular-nums',
            Boolean(leftAddon) && 'pl-1.5',
            Boolean(rightAddon) && 'pr-1.5',
            className
          )}
          {...rest}
        />
        {rightAddon && (
          <span className="pr-3 pl-1 text-[#64748B] inline-flex items-center shrink-0">
            {rightAddon}
          </span>
        )}
      </div>
    );

    if (!label && !hint && !error) {
      return <div className={containerClassName}>{field}</div>;
    }

    return (
      <FormField id={inputId} label={label} hint={hint} error={error} required={required} className={containerClassName}>
        {field}
      </FormField>
    );
  }
);
Input.displayName = 'Input';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  hint?: string;
  error?: string | null;
  containerClassName?: string;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ id, label, hint, error, required, containerClassName, className, disabled, ...rest }, ref) => {
    const generatedId = React.useId();
    const areaId = id || generatedId;

    const control = (
      <textarea
        ref={ref}
        id={areaId}
        required={required}
        disabled={disabled}
        aria-invalid={Boolean(error) || undefined}
        className={cx(
          'w-full min-h-[88px] rounded-lg border bg-white px-3 py-2 text-sm text-[#0F172A] placeholder:text-[#94A3B8] transition-colors duration-150 focus:outline-none',
          error
            ? 'border-[#DC2626] focus:border-[#DC2626] focus:ring-2 focus:ring-[#DC2626]/20'
            : 'border-[#CBD5E1] focus:border-[#172554] focus:ring-2 focus:ring-[#172554]/15',
          disabled && 'bg-[#F1F5F9] text-[#64748B] cursor-not-allowed opacity-75',
          className
        )}
        {...rest}
      />
    );

    if (!label && !hint && !error) {
      return <div className={containerClassName}>{control}</div>;
    }

    return (
      <FormField id={areaId} label={label} hint={hint} error={error} required={required} className={containerClassName}>
        {control}
      </FormField>
    );
  }
);
Textarea.displayName = 'Textarea';
