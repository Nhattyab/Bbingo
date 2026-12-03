import React, { useEffect } from 'react';
import {
  X,
  Home,
  BookOpen,
  History,
  User as UserIcon,
  Settings,
  Bell,
  LogOut,
  LogIn,
  Shield,
  Globe,
  Wallet,
  Bookmark,
  ArrowLeftRight,
} from 'lucide-react';
import { User } from '../types/bingo';
import { useLanguage } from '../context/LanguageContext';
import { Badge, Button, NavItem } from './ui';

interface NavigationDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  activeItem: string;
  onNavigate: (item: string) => void;
  user: User | null;
  onLogout: () => void;
  onOpenSavedCards: () => void;
  onOpenHostDashboard?: () => void;
  onOpenAuth: () => void;
  unreadNotificationsCount?: number;
}

interface SidebarNavEntry {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  onClick?: () => void;
}

export const NavigationDrawer: React.FC<NavigationDrawerProps> = ({
  isOpen,
  onClose,
  activeItem,
  onNavigate,
  user,
  onLogout,
  onOpenSavedCards,
  onOpenHostDashboard,
  onOpenAuth,
  unreadNotificationsCount = 0,
}) => {
  const { language, setLanguage, t } = useLanguage();

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, onClose]);

  const isHost = user?.role === 'host' || user?.role === 'admin';

  const accountLinks: SidebarNavEntry[] = [
    { id: 'game', label: t.homeGame, icon: Home },
    { id: 'wallets', label: t.wallets, icon: Wallet },
    {
      id: 'transactions',
      label: language === 'am' ? 'የግብይት ታሪክ' : 'Transaction History',
      icon: ArrowLeftRight,
    },
    { id: 'notifications', label: t.notifications, icon: Bell },
    { id: 'profile', label: t.profile, icon: UserIcon },
  ];

  const gameLinks: SidebarNavEntry[] = [
    { id: 'history', label: t.gameHistory, icon: History },
    ...(user
      ? [
          {
            id: 'saved',
            label: language === 'am' ? 'የተቀመጡ ካርዶች' : 'Saved Cards',
            icon: Bookmark,
            onClick: onOpenSavedCards,
          },
        ]
      : []),
    { id: 'rules', label: t.gameRules, icon: BookOpen },
    { id: 'settings', label: t.settings, icon: Settings },
  ];

  const renderSection = (title: string, links: SidebarNavEntry[]) => (
    <div className="space-y-1">
      <div className="px-3 pt-1 pb-1 text-[11px] font-display font-semibold text-[#64748B] tracking-wide">
        {title}
      </div>
      {links.map((link) => {
        const Icon = link.icon;
        const isActive = activeItem === link.id;

        return (
          <NavItem
            key={link.id}
            active={isActive}
            aria-current={isActive ? 'page' : undefined}
            icon={<Icon className="w-4 h-4" />}
            className="min-h-[44px]"
            onClick={() => {
              if (link.onClick) {
                link.onClick();
              } else {
                onNavigate(link.id);
              }
              onClose();
            }}
            trailing={
              <>
                {link.id === 'wallets' && user && (
                  <span className="font-mono tabular-nums text-xs font-semibold text-[#16A34A]">
                    {(user.balance ?? 0).toFixed(2)} ETB
                  </span>
                )}
                {link.id === 'notifications' && user && unreadNotificationsCount > 0 && (
                  <Badge variant="secondary" size="sm">
                    {unreadNotificationsCount > 99 ? '99+' : unreadNotificationsCount}
                  </Badge>
                )}
              </>
            }
          >
            {link.label}
          </NavItem>
        );
      })}
    </div>
  );

  return (
    <div
      className={`fixed inset-0 z-50 overflow-hidden transition-[visibility] duration-200 ${
        isOpen ? 'visible pointer-events-auto' : 'invisible pointer-events-none'
      }`}
      role="dialog"
      aria-modal={isOpen}
      aria-hidden={!isOpen}
      aria-label="Navigation menu"
    >
      {/* Backdrop */}
      <div
        className={`fixed inset-0 bg-[#0F172A]/50 backdrop-blur-[2px] transition-opacity duration-200 ease-out ${
          isOpen ? 'opacity-100' : 'opacity-0'
        }`}
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Slide-over Sidebar */}
      <aside
        className={`fixed inset-y-0 right-0 max-w-[300px] sm:max-w-xs w-[86vw] bg-white border-l border-[#E2E8F0] shadow-[var(--shadow-modal)] flex flex-col z-10 transform transition-transform duration-200 ease-[cubic-bezier(0.16,1,0.3,1)] will-change-transform ${
          isOpen ? 'translate-x-0' : 'translate-x-full'
        }`}
      >
        {/* Drawer Header */}
        <div className="px-4 py-3 bg-white border-b border-[#E2E8F0] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-[#172554] text-white flex items-center justify-center font-display font-bold text-xs shrink-0">
              <span>75</span>
            </div>
            <div className="min-w-0">
              <div className="font-display font-bold text-sm text-[#0F172A] truncate">
                {language === 'am' ? t.appName : 'MY Bingo'}
              </div>
              <div className="text-[11px] text-[#64748B] truncate">{t.classicEdition}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation menu"
            className="min-h-[44px] min-w-[44px] rounded-lg bg-[#F1F5F9] hover:bg-[#E2E8F0] text-[#475569] hover:text-[#0F172A] flex items-center justify-center transition-colors cursor-pointer shrink-0 touch-manipulation"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Player Profile & Wallet Summary */}
        <div className="px-4 py-3 bg-[#F8FAFC] border-b border-[#E2E8F0] space-y-2.5">
          {user ? (
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => {
                  onNavigate('profile');
                  onClose();
                }}
                className="w-full min-h-[48px] p-2 -mx-2 rounded-lg hover:bg-white border border-transparent hover:border-[#E2E8F0] flex items-center justify-between gap-2.5 text-left group transition-colors cursor-pointer touch-manipulation"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-9 h-9 rounded-lg bg-[#172554] text-white font-display font-bold text-xs flex items-center justify-center shrink-0">
                    {(user.displayName || 'P')
                      .trim()
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((part) => part[0]?.toUpperCase() || '')
                      .join('') || <UserIcon className="w-4 h-4" />}
                  </span>
                  <div className="min-w-0">
                    <div className="font-display font-bold text-[#0F172A] group-hover:text-[#7C3AED] text-xs sm:text-sm truncate transition-colors">
                      {user.displayName}
                    </div>
                    <div className="text-[11px] text-[#64748B] truncate">{user.email}</div>
                  </div>
                </div>
                <Badge variant={isHost ? 'secondary' : 'primary'} size="sm">
                  {user.role === 'admin' ? 'Admin' : isHost ? 'Host' : 'Player'}
                </Badge>
              </button>

              <button
                type="button"
                onClick={() => {
                  onNavigate('wallets');
                  onClose();
                }}
                className="w-full min-h-[44px] px-3 py-2 rounded-lg bg-white border border-[#E2E8F0] hover:border-[#14B8A6] flex items-center justify-between text-xs transition-colors cursor-pointer touch-manipulation"
              >
                <span className="text-[#475569] font-medium">{t.availableBalance}</span>
                <span className="font-mono tabular-nums font-bold text-[#16A34A]">
                  {(user.balance ?? 0).toFixed(2)} ETB
                </span>
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-display font-bold text-[#0F172A] text-xs">{t.notSignedIn}</div>
                <div className="text-xs text-[#64748B]">{t.guestMode}</div>
              </div>
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  onClose();
                  onOpenAuth();
                }}
              >
                {t.signIn}
              </Button>
            </div>
          )}
        </div>

        {/* Navigation List */}
        <nav
          aria-label="Sidebar navigation"
          className="flex-1 overflow-y-auto admin-scrollbar p-3 space-y-4"
        >
          {isHost && onOpenHostDashboard && (
            <div className="pb-3 border-b border-[#E2E8F0]">
              <Button
                variant="secondary"
                size="sm"
                fullWidth
                leftIcon={<Shield className="w-4 h-4" />}
                onClick={() => {
                  onOpenHostDashboard();
                  onClose();
                }}
                className="justify-start min-h-[44px]"
              >
                {t.adminPanel}
              </Button>
            </div>
          )}

          {renderSection(
            language === 'am' ? 'መለያ እና ዋሌት' : 'Account & Wallet',
            accountLinks
          )}

          <div className="border-t border-[#E2E8F0] pt-3">
            {renderSection(
              language === 'am' ? 'ጨዋታ እና መረጃ' : 'Game & Preferences',
              gameLinks
            )}
          </div>
        </nav>

        {/* Language & Auth Footer */}
        <div className="p-3 border-t border-[#E2E8F0] bg-[#F8FAFC] space-y-2.5">
          <div className="flex items-center justify-between gap-2 px-1">
            <div className="flex items-center gap-1.5 text-xs font-medium text-[#475569]">
              <Globe className="w-3.5 h-3.5 text-[#172554]" />
              <span>{language === 'am' ? 'ቋንቋ' : 'Language'}</span>
            </div>
            <div className="flex items-center gap-1 bg-[#E2E8F0]/70 p-0.5 rounded-lg border border-[#CBD5E1]">
              <button
                type="button"
                aria-pressed={language === 'en'}
                onClick={() => setLanguage('en')}
                className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-display font-semibold transition-colors cursor-pointer ${
                  language === 'en'
                    ? 'bg-white text-[#172554] shadow-[var(--shadow-xs)]'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                EN
              </button>
              <button
                type="button"
                aria-pressed={language === 'am'}
                onClick={() => setLanguage('am')}
                className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-display font-semibold transition-colors cursor-pointer ${
                  language === 'am'
                    ? 'bg-white text-[#172554] shadow-[var(--shadow-xs)]'
                    : 'text-[#475569] hover:text-[#0F172A]'
                }`}
              >
                አማርኛ
              </button>
            </div>
          </div>

          {user ? (
            <Button
              variant="outline"
              size="sm"
              fullWidth
              leftIcon={<LogOut className="w-4 h-4 text-[#DC2626]" />}
              onClick={() => {
                onLogout();
                onClose();
              }}
              className="min-h-[44px] text-[#991B1B] border-[#FECACA] bg-[#FEF2F2] hover:bg-[#FEE2E2]"
            >
              {t.signOut}
            </Button>
          ) : (
            <Button
              variant="primary"
              size="sm"
              fullWidth
              leftIcon={<LogIn className="w-4 h-4" />}
              onClick={() => {
                onClose();
                onOpenAuth();
              }}
              className="min-h-[44px]"
            >
              {t.signIn}
            </Button>
          )}
        </div>
      </aside>
    </div>
  );
};
