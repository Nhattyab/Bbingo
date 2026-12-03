import React from 'react';
import { cx } from './cx';

export interface NavBarProps extends React.HTMLAttributes<HTMLElement> {
  sticky?: boolean;
}

export const NavBar: React.FC<NavBarProps> = ({
  sticky = true,
  className,
  children,
  ...rest
}) => (
  <header
    className={cx(
      'w-full bg-white/95 backdrop-blur-md border-b border-[#E2E8F0] text-[#334155] select-none',
      sticky && 'sticky top-0 z-30',
      className
    )}
    {...rest}
  >
    {children}
  </header>
);

export interface NavItemProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  active?: boolean;
  icon?: React.ReactNode;
  trailing?: React.ReactNode;
  collapsed?: boolean;
  surface?: 'light' | 'dark';
}

export const NavItem: React.FC<NavItemProps> = ({
  active = false,
  icon,
  trailing,
  collapsed = false,
  surface = 'light',
  className,
  children,
  ...rest
}) => {
  const lightClasses = active
    ? 'bg-[#eff6ff] text-[#172554] border border-[#bfdbfe] font-semibold'
    : 'text-[#475569] border border-transparent hover:bg-[#F1F5F9] hover:text-[#0F172A] font-medium';

  const darkClasses = active
    ? 'bg-[#7C3AED] text-white border border-transparent font-semibold shadow-[var(--shadow-xs)]'
    : 'text-slate-300 border border-transparent hover:bg-slate-800 hover:text-white font-medium';

  return (
    <button
      type="button"
      className={cx(
        'w-full min-h-[42px] flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-xs sm:text-sm transition-colors duration-150 cursor-pointer whitespace-nowrap',
        surface === 'dark' ? darkClasses : lightClasses,
        className
      )}
      {...rest}
    >
      <span className="flex items-center gap-2.5 min-w-0">
        {icon && (
          <span
            className={cx(
              'inline-flex shrink-0',
              active
                ? surface === 'dark'
                  ? 'text-white'
                  : 'text-[#172554]'
                : surface === 'dark'
                ? 'text-slate-400'
                : 'text-[#64748B]'
            )}
          >
            {icon}
          </span>
        )}
        {!collapsed && <span className="truncate">{children}</span>}
      </span>
      {!collapsed && trailing && <span className="inline-flex items-center shrink-0">{trailing}</span>}
    </button>
  );
};

export interface NavTabOption<T extends string = string> {
  id: T;
  label: string;
  icon?: React.ReactNode;
  count?: number;
}

export interface NavTabsProps<T extends string = string> {
  tabs: NavTabOption<T>[];
  activeId: T;
  onChange: (id: T) => void;
  variant?: 'segmented' | 'underline';
  className?: string;
}

export function NavTabs<T extends string = string>({
  tabs,
  activeId,
  onChange,
  variant = 'segmented',
  className,
}: NavTabsProps<T>) {
  if (variant === 'underline') {
    return (
      <div
        role="tablist"
        className={cx(
          'flex items-center gap-1 overflow-x-auto border-b border-[#E2E8F0] admin-scrollbar',
          className
        )}
      >
        {tabs.map((tab) => {
          const isActive = tab.id === activeId;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange(tab.id)}
              className={cx(
                'min-h-[40px] px-3.5 py-2 inline-flex items-center gap-2 text-xs sm:text-sm font-display whitespace-nowrap shrink-0 border-b-2 transition-colors cursor-pointer',
                isActive
                  ? 'border-[#172554] text-[#0F172A] font-semibold'
                  : 'border-transparent text-[#64748B] hover:text-[#0F172A] font-medium'
              )}
            >
              {tab.icon && <span className="inline-flex shrink-0">{tab.icon}</span>}
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span className="font-mono tabular-nums text-[11px] px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#475569]">
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div
      role="tablist"
      className={cx(
        'inline-flex items-center gap-1 p-1 rounded-lg bg-[#F1F5F9] border border-[#E2E8F0] overflow-x-auto max-w-full admin-scrollbar',
        className
      )}
    >
      {tabs.map((tab) => {
        const isActive = tab.id === activeId;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.id)}
            className={cx(
              'min-h-[34px] px-3 py-1.5 rounded-md inline-flex items-center gap-1.5 text-xs font-display whitespace-nowrap shrink-0 transition-colors cursor-pointer',
              isActive
                ? 'bg-white text-[#172554] font-semibold shadow-[var(--shadow-xs)]'
                : 'text-[#475569] hover:text-[#0F172A] font-medium'
            )}
          >
            {tab.icon && <span className="inline-flex shrink-0">{tab.icon}</span>}
            <span>{tab.label}</span>
            {typeof tab.count === 'number' && (
              <span className="font-mono tabular-nums text-[11px] text-[#64748B]">
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
