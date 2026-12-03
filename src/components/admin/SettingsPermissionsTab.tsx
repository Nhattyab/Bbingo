import React, { useState } from 'react';
import { Shield, Save, CheckCircle2, Sliders } from 'lucide-react';
import { SystemSettings, User } from '../../types/bingo';
import { Badge, Button, Card, Input } from '../ui';

interface SettingsPermissionsTabProps {
  settings: SystemSettings;
  onUpdateSettings: (newSettings: Partial<SystemSettings>) => Promise<void>;
  currentUser: User | null;
}

export function SettingsPermissionsTab({
  settings,
  onUpdateSettings,
  currentUser,
}: SettingsPermissionsTabProps) {
  const [formData, setFormData] = useState<SystemSettings>({ ...settings });
  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedSuccess(false);
    try {
      await onUpdateSettings(formData);
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-4">
      <Card padding="md">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#171717]">
              System Configuration &amp; Policies
            </h2>
            <p className="text-xs text-[#737370] mt-0.5">
              Global gameplay timers, limits, and host administrative policies
              {currentUser ? ` · Signed in as ${currentUser.displayName}` : ''}
            </p>
          </div>
          {savedSuccess && (
            <Badge variant="success" size="md" icon={<CheckCircle2 className="w-3.5 h-3.5" />}>
              Settings saved successfully!
            </Badge>
          )}
        </div>
      </Card>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Gameplay Timings */}
        <Card padding="md" className="space-y-4">
          <div className="flex items-center gap-2 border-b border-[#e5e5e3] pb-3">
            <Sliders className="w-4 h-4 text-[#8a6e0b]" />
            <h3 className="font-display font-bold text-[#171717] text-sm">
              Timings &amp; Interval Rules
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              type="number"
              min="5"
              max="20"
              tabular
              label="Default Auto-Call Interval (seconds)"
              hint="Pace between ball draws (5 - 20s). Default: 7s."
              value={formData.defaultAutoCallInterval}
              onChange={(e) =>
                setFormData({ ...formData, defaultAutoCallInterval: Number(e.target.value) })
              }
            />

            <Input
              type="number"
              min="1"
              max="24"
              tabular
              label="Max Cards Per Player"
              hint="Maximum registered cards allowed per user session."
              value={formData.maxCardsPerPlayer}
              onChange={(e) =>
                setFormData({ ...formData, maxCardsPerPlayer: Number(e.target.value) })
              }
            />

            <Input
              type="number"
              min="10"
              max="60"
              tabular
              label="Pre-Game Countdown Duration (seconds)"
              hint="Official preparation timer before ball draws begin (15s)."
              value={formData.countdownDurationSeconds}
              onChange={(e) =>
                setFormData({ ...formData, countdownDurationSeconds: Number(e.target.value) })
              }
            />

            <Input
              type="number"
              min="10"
              max="30"
              tabular
              label="Winner Claim Window Duration (seconds)"
              hint="Time window when a player claims Bingo (15s)."
              value={formData.claimWindowDurationSeconds}
              onChange={(e) =>
                setFormData({ ...formData, claimWindowDurationSeconds: Number(e.target.value) })
              }
            />
          </div>
        </Card>

        {/* Security & Enforcement */}
        <Card padding="md" className="space-y-4">
          <div className="flex items-center gap-2 border-b border-[#e5e5e3] pb-3">
            <Shield className="w-4 h-4 text-[#ba2961]" />
            <h3 className="font-display font-bold text-[#171717] text-sm">
              Security &amp; Claim Verification Policies
            </h3>
          </div>

          <div className="space-y-3 text-xs">
            <label className="flex items-start gap-3 cursor-pointer p-3.5 rounded-xl border border-[#e5e5e3] bg-[#fafafa] hover:bg-[#ededed]/60 transition-colors">
              <input
                type="checkbox"
                checked={formData.autoBlockFalseClaims}
                onChange={(e) =>
                  setFormData({ ...formData, autoBlockFalseClaims: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 rounded accent-[#8a6e0b] cursor-pointer"
              />
              <div>
                <span className="font-display font-bold text-[#171717] block">
                  Strict Auto-Block for Fraudulent Claims
                </span>
                <span className="text-[#525250] text-[11px] leading-relaxed">
                  Automatically block any card that claims Bingo without meeting official verified numbers or winning patterns.
                </span>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer p-3.5 rounded-xl border border-[#e5e5e3] bg-[#fafafa] hover:bg-[#ededed]/60 transition-colors">
              <input
                type="checkbox"
                checked={formData.announcementsEnabled}
                onChange={(e) =>
                  setFormData({ ...formData, announcementsEnabled: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 rounded accent-[#8a6e0b] cursor-pointer"
              />
              <div>
                <span className="font-display font-bold text-[#171717] block">
                  Broadcast Live Announcements
                </span>
                <span className="text-[#525250] text-[11px] leading-relaxed">
                  Deliver real-time text announcements and notifications to all active player dashboards.
                </span>
              </div>
            </label>
          </div>
        </Card>

        <div className="flex items-center justify-end gap-3 pt-1">
          <Button
            type="submit"
            variant="primary"
            size="md"
            loading={saving}
            disabled={saving}
            leftIcon={<Save className="w-4 h-4" />}
          >
            {saving ? 'Saving...' : 'Save Configuration'}
          </Button>
        </div>
      </form>
    </div>
  );
}
