import React from 'react';
import type { BadgeRole } from '../../design-system/tokens';
import { cx } from './cx';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeRole;
  size?: 'sm' | 'md';
  icon?: React.ReactNode;
}

const BADGE_CLASSES: Record<BadgeRole, string> = {
  primary: 'bg-[#eff6ff] text-[#172554] border-[#bfdbfe]',
  secondary: 'bg-[#f5f3ff] text-[#5b21b6] border-[#ddd6fe]',
  accent: 'bg-[#f0fdfa] text-[#0f766e] border-[#99f6e4]',
  neutral: 'bg-[#F1F5F9] text-[#334155] border-[#CBD5E1]',
  success: 'bg-[#F0FDF4] text-[#166534] border-[#BBF7D0]',
  warning: 'bg-[#FFFBEB] text-[#92400E] border-[#FDE68A]',
  danger: 'bg-[#FEF2F2] text-[#991B1B] border-[#FECACA]',
};

const SIZE_CLASSES: Record<'sm' | 'md', string> = {
  sm: 'px-2 py-0.5 text-[11px] gap-1 rounded-md',
  md: 'px-2.5 py-1 text-xs gap-1.5 rounded-md',
};

export const Badge: React.FC<BadgeProps> = ({
  variant = 'neutral',
  size = 'sm',
  icon,
  className,
  children,
  ...rest
}) => (
  <span
    className={cx(
      'inline-flex items-center font-display font-semibold border whitespace-nowrap shrink-0 leading-none tabular-nums',
      BADGE_CLASSES[variant],
      SIZE_CLASSES[size],
      className
    )}
    {...rest}
  >
    {icon && <span className="inline-flex shrink-0">{icon}</span>}
    <span>{children}</span>
  </span>
);
