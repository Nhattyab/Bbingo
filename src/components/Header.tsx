import React from 'react';
import {
  RotateCcw,
  RotateCw,
  Settings,
  Menu,
  Shield,
  LogIn,
} from 'lucide-react';
import { User } from '../types/bingo';
import { useLanguage } from '../context/LanguageContext';
import { Button, NavBar } from './ui';

interface HeaderProps {
  appName: string;
  user: User | null;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onOpenSettings: () => void;
  onOpenMenu: () => void;
  onOpenHostControls: () => void;
  onOpenAuth: () => void;
}

export const Header: React.FC<HeaderProps> = React.memo(({
  appName,
  user,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onOpenSettings,
  onOpenMenu,
  onOpenHostControls,
  onOpenAuth,
}) => {
  const { language, t } = useLanguage();
  const isHost = user?.role === 'host' || user?.role === 'admin';

  const displayedAppName =
    language === 'am' && (!appName || appName === 'MY Bingo') ? t.appName : appName || 'MY Bingo';

  return (
    <NavBar className="border-b-[#CBD5E1]">
      <div className="max-w-7xl mx-auto px-3 sm:px-5 h-[56px] flex items-center justify-between gap-2 sm:gap-4 min-w-0">
        {/* Zone 1: Brand Mark & Wordmark */}
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-[#172554] text-white flex items-center justify-center font-display font-extrabold text-xs sm:text-sm tracking-tight shrink-0">
            <span>75</span>
          </div>
          <h1 className="font-display text-sm sm:text-base font-extrabold tracking-tight text-[#0F172A] truncate whitespace-nowrap">
            {displayedAppName}
          </h1>
        </div>

        {/* Zone 2 & 3: Undo, Redo, Game Settings, Optional Host Button, Sign In / Menu */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0 min-w-0">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            title={canUndo ? t.undo : 'Nothing to undo'}
            aria-label={t.undo}
            className="min-h-[40px] min-w-[40px] rounded-lg bg-[#F8FAFC] hover:bg-[#F1F5F9] active:bg-[#E2E8F0] border border-[#E2E8F0] text-[#0F172A] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer touch-manipulation"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            title={canRedo ? t.redo : 'Nothing to redo'}
            aria-label={t.redo}
            className="min-h-[40px] min-w-[40px] rounded-lg bg-[#F8FAFC] hover:bg-[#F1F5F9] active:bg-[#E2E8F0] border border-[#E2E8F0] text-[#0F172A] disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center transition-colors cursor-pointer touch-manipulation"
          >
            <RotateCw className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            title={t.settings}
            aria-label={t.settings}
            className="min-h-[40px] min-w-[40px] sm:px-2.5 rounded-lg bg-[#F8FAFC] hover:bg-[#eff6ff] active:bg-[#E2E8F0] border border-[#E2E8F0] hover:border-[#bfdbfe] text-[#172554] inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer touch-manipulation"
          >
            <Settings className="w-4 h-4 shrink-0" />
            <span className="hidden md:inline text-xs font-display font-semibold">{t.settings}</span>
          </button>

          {isHost && (
            <Button
              variant="secondary"
              size="xs"
              onClick={onOpenHostControls}
              title={t.adminPanel}
              aria-label={t.adminPanel}
              leftIcon={<Shield className="w-3.5 h-3.5" />}
              className="hidden md:inline-flex min-h-[40px]"
            >
              <span>{t.adminPanel}</span>
            </Button>
          )}

          {!user && (
            <Button
              variant="primary"
              size="xs"
              onClick={onOpenAuth}
              title={t.signIn}
              leftIcon={<LogIn className="w-3.5 h-3.5" />}
              className="min-h-[40px]"
            >
              <span className="hidden sm:inline">{t.signIn}</span>
            </Button>
          )}

          {/* Menu Button (Sidebar trigger) */}
          <button
            type="button"
            onClick={onOpenMenu}
            title={t.openMenu}
            aria-label={t.openMenu}
            className="min-h-[40px] min-w-[40px] sm:min-h-[42px] sm:min-w-[42px] rounded-lg bg-[#172554] hover:bg-[#1e3a8a] text-white flex items-center justify-center transition-colors cursor-pointer shrink-0 touch-manipulation"
          >
            <Menu className="w-5 h-5" />
          </button>
        </div>
      </div>
    </NavBar>
  );
});
