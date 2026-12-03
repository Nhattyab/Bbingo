import React from 'react';
import { Settings, Volume2, Globe, RefreshCw, Zap, Grid } from 'lucide-react';
import { UserPreferences } from '../types/bingo';
import { useLanguage } from '../context/LanguageContext';
import { Button, Dialog, DialogBody } from './ui';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  preferences: UserPreferences;
  onUpdatePreferences: (updated: Partial<UserPreferences>) => void;
  onClearMarkedNumbers: () => void;
  onLogout: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  preferences,
  onUpdatePreferences,
  onClearMarkedNumbers,
}) => {
  const { t, language, setLanguage } = useLanguage();

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      size="md"
      title={t.settingsTitle}
      subtitle={t.settingsSubtitle}
      headerIcon={<Settings className="w-5 h-5" />}
      footer={
        <Button variant="neutral" size="sm" onClick={onClose}>
          {t.close}
        </Button>
      }
    >
      <DialogBody className="space-y-4 text-xs text-[#475569]">
        {/* Language Selection */}
        <div className="p-3.5 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0] space-y-2.5">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-[#172554]" />
            <span className="font-display font-bold text-[#0F172A] text-xs">
              {t.language}: {t.languageName}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setLanguage('en');
                onUpdatePreferences({ language: 'en' });
              }}
              className={`min-h-[40px] py-2 px-3 rounded-lg font-display font-semibold text-xs border transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                language === 'en'
                  ? 'bg-[#172554] text-white border-[#172554]'
                  : 'bg-white text-[#334155] border-[#CBD5E1] hover:bg-[#F1F5F9]'
              }`}
            >
              <span>{t.englishOption}</span>
              {language === 'en' && <span className="text-[11px]">✓</span>}
            </button>

            <button
              type="button"
              onClick={() => {
                setLanguage('am');
                onUpdatePreferences({ language: 'am' });
              }}
              className={`min-h-[40px] py-2 px-3 rounded-lg font-display font-semibold text-xs border transition-colors cursor-pointer flex items-center justify-center gap-1.5 ${
                language === 'am'
                  ? 'bg-[#172554] text-white border-[#172554]'
                  : 'bg-white text-[#334155] border-[#CBD5E1] hover:bg-[#F1F5F9]'
              }`}
            >
              <span>{t.amharicOption}</span>
              {language === 'am' && <span className="text-[11px]">✓</span>}
            </button>
          </div>
        </div>

        {/* Auto Complete Toggle */}
        <div className="p-3.5 bg-[#f0fdfa] rounded-xl border border-[#99f6e4] flex items-center justify-between gap-3">
          <div>
            <span className="font-display font-bold text-[#0F172A] text-xs inline-flex items-center gap-1.5">
              <Zap className="w-3.5 h-3.5 text-[#0f766e]" />
              {language === 'am' ? 'ራስ-ሰር ምልክት (Auto Daub / Complete)' : 'Auto Complete (Cross-Card Sync)'}
            </span>
            <p className="text-[11px] text-[#475569] mt-1 leading-snug">
              {language === 'am'
                ? 'የተጠራ ቁጥር በአንድ ካርድ ላይ ሲመረጥ፣ በሌሎች ተዛማጅ ካርዶች ላይ በራስ-ሰር ይመረጣል።'
                : 'When you manually mark a called number on one card, automatically mark the same number on your other matching cards.'}
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={preferences.autoComplete}
            aria-label={t.autoSync}
            onClick={() => onUpdatePreferences({ autoComplete: !preferences.autoComplete })}
            className={`w-12 h-7 rounded-full transition-colors relative cursor-pointer shrink-0 ${
              preferences.autoComplete ? 'bg-[#14B8A6]' : 'bg-[#CBD5E1]'
            }`}
          >
            <span
              className={`w-5 h-5 rounded-full bg-white absolute top-1 transition-transform shadow-xs ${
                preferences.autoComplete ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        {/* Sound & Voice Options */}
        <div className="space-y-2">
          <h4 className="font-display font-bold text-[#0F172A] text-xs">
            {language === 'am' ? 'ድምፅ እና የቁጥር ጠሪ' : 'Audio & Caller'}
          </h4>

          <div className="flex items-center justify-between p-3 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0]">
            <div className="flex items-center gap-2 text-[#0F172A]">
              <Volume2 className="w-4 h-4 text-[#7C3AED]" />
              <span className="font-medium">{t.soundEffects}</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={preferences.soundEnabled}
              aria-label={t.soundEffects}
              onClick={() => onUpdatePreferences({ soundEnabled: !preferences.soundEnabled })}
              className={`w-12 h-7 rounded-full transition-colors relative cursor-pointer shrink-0 ${
                preferences.soundEnabled ? 'bg-[#172554]' : 'bg-[#CBD5E1]'
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full bg-white absolute top-1 transition-transform shadow-[var(--shadow-xs)] ${
                  preferences.soundEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div className="flex items-center justify-between p-3 bg-[#F8FAFC] rounded-xl border border-[#E2E8F0]">
            <div className="flex items-center gap-2 text-[#0F172A]">
              <Volume2 className="w-4 h-4 text-[#7C3AED]" />
              <span className="font-medium">
                {language === 'am' ? 'የድምፅ ጠሪ (B-7, I-22...)' : 'Voice Caller (B-7, I-22...)'}
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={preferences.voiceCallerEnabled}
              aria-label={t.voiceCaller}
              onClick={() => onUpdatePreferences({ voiceCallerEnabled: !preferences.voiceCallerEnabled })}
              className={`w-12 h-7 rounded-full transition-colors relative cursor-pointer shrink-0 ${
                preferences.voiceCallerEnabled ? 'bg-[#172554]' : 'bg-[#CBD5E1]'
              }`}
            >
              <span
                className={`w-5 h-5 rounded-full bg-white absolute top-1 transition-transform shadow-[var(--shadow-xs)] ${
                  preferences.voiceCallerEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </div>

        {/* Grid Layout Configuration */}
        <div>
          <h4 className="font-display font-bold text-[#0F172A] text-xs mb-1.5 inline-flex items-center gap-1.5">
            <Grid className="w-3.5 h-3.5 text-[#14B8A6]" />
            {language === 'am' ? 'የካርድ አቀማመጥ ረድፎች' : 'Card Grid Columns'}
          </h4>
          <div className="grid grid-cols-3 gap-2">
            {[1, 2, 3].map((cols) => (
              <button
                key={cols}
                type="button"
                onClick={() => onUpdatePreferences({ gridColumns: cols })}
                className={`min-h-[40px] py-2 px-3 rounded-lg font-display font-semibold text-xs border transition-colors cursor-pointer ${
                  preferences.gridColumns === cols
                    ? 'bg-[#172554] text-white border-[#172554]'
                    : 'bg-[#F8FAFC] text-[#334155] border-[#CBD5E1] hover:bg-[#F1F5F9]'
                }`}
              >
                {cols} {language === 'am' ? 'አምድ' : cols === 1 ? 'Column' : 'Columns'}
              </button>
            ))}
          </div>
        </div>

        {/* Sort Cards By */}
        <div>
          <h4 className="font-display font-bold text-[#0F172A] text-xs mb-1.5">
            {language === 'am' ? 'ካርዶችን ደርድር በ' : 'Sort Cards By'}
          </h4>
          <div className="grid grid-cols-2 gap-2">
            {[
              { id: 'id', label: language === 'am' ? 'በካርድ ቁጥር' : 'Card ID' },
              { id: 'recent', label: language === 'am' ? 'በቅርብ የተፈጠረ' : 'Recently Created' },
              { id: 'registration', label: language === 'am' ? 'የተመዘገቡት መጀመሪያ' : 'Registered First' },
              { id: 'marked', label: language === 'am' ? 'ብዙ የተመረጡ ሴሎች' : 'Most Marked Cells' },
            ].map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => onUpdatePreferences({ sortBy: s.id as UserPreferences['sortBy'] })}
                className={`min-h-[40px] py-2 px-3 rounded-lg font-display font-semibold text-xs border transition-colors cursor-pointer text-left ${
                  preferences.sortBy === s.id
                    ? 'bg-[#172554] text-white border-[#172554]'
                    : 'bg-[#F8FAFC] text-[#334155] border-[#CBD5E1] hover:bg-[#F1F5F9]'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {/* Reset Markings */}
        <div className="pt-2 border-t border-[#E2E8F0]">
          <Button
            variant="warning"
            size="md"
            fullWidth
            leftIcon={<RefreshCw className="w-4 h-4" />}
            onClick={() => {
              onClearMarkedNumbers();
              onClose();
            }}
          >
            {language === 'am' ? 'በካርዶቼ ላይ ያሉ ምልክቶችን አጥፋ' : 'Clear Marked Numbers on My Cards'}
          </Button>
        </div>
      </DialogBody>
    </Dialog>
  );
};
