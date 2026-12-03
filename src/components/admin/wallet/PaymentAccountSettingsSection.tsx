import React, { useState, useEffect } from 'react';
import {
  Plus,
  Edit3,
  Power,
  ShieldCheck,
  Smartphone,
  Building2,
  Save,
  AlertTriangle,
} from 'lucide-react';
import type {
  DepositProvider,
  PaymentSettingsConfig,
  ReceivingAccount,
} from '../../../types/wallet';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  Dialog,
  DialogBody,
  Input,
  Textarea,
  TableContainer,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableEmpty,
} from '../../ui';

interface PaymentAccountSettingsSectionProps {
  receivingAccounts: ReceivingAccount[];
  paymentSettings: PaymentSettingsConfig | null;
  actionLoading: boolean;
  onCreateAccount: (payload: {
    provider: DepositProvider;
    accountNumber: string;
    accountHolderName: string;
    accountLabel?: string;
    isActive: boolean;
    isAuthorized: boolean;
  }) => Promise<boolean>;
  onUpdateAccount: (
    accountId: string,
    payload: {
      accountNumber?: string;
      accountHolderName?: string;
      accountLabel?: string;
      isActive?: boolean;
      isAuthorized?: boolean;
    }
  ) => Promise<boolean>;
  onSaveSettings: (payload: Partial<PaymentSettingsConfig> & { reason?: string }) => Promise<boolean>;
}

export function PaymentAccountSettingsSection({
  receivingAccounts,
  paymentSettings,
  actionLoading,
  onCreateAccount,
  onUpdateAccount,
  onSaveSettings,
}: PaymentAccountSettingsSectionProps) {
  const [accountModalMode, setAccountModalMode] = useState<'create' | 'edit' | null>(null);
  const [editingAccount, setEditingAccount] = useState<ReceivingAccount | null>(null);
  const [accProvider, setAccProvider] = useState<DepositProvider>('TELEBIRR');
  const [accNumber, setAccNumber] = useState('');
  const [accHolderName, setAccHolderName] = useState('');
  const [accLabel, setAccLabel] = useState('');
  const [accActive, setAccActive] = useState(true);
  const [accAuthorized, setAccAuthorized] = useState(true);

  const [depositsEnabled, setDepositsEnabled] = useState(true);
  const [telebirrEnabled, setTelebirrEnabled] = useState(true);
  const [cbeEnabled, setCbeEnabled] = useState(true);
  const [withdrawalsEnabled, setWithdrawalsEnabled] = useState(true);
  const [minDepositETB, setMinDepositETB] = useState('20');
  const [maxDepositETB, setMaxDepositETB] = useState('50000');
  const [dailyDepositLimitETB, setDailyDepositLimitETB] = useState('100000');
  const [minWithdrawalETB, setMinWithdrawalETB] = useState('50');
  const [maxWithdrawalETB, setMaxWithdrawalETB] = useState('50000');
  const [dailyWithdrawalLimitETB, setDailyWithdrawalLimitETB] = useState('100000');
  const [instructionsText, setInstructionsText] = useState('');
  const [telebirrInstructions, setTelebirrInstructions] = useState('');
  const [cbeInstructions, setCbeInstructions] = useState('');
  const [settingsReason, setSettingsReason] = useState('');
  const [settingsConfirmed, setSettingsConfirmed] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (!paymentSettings) return;
    setDepositsEnabled(paymentSettings.depositsEnabled);
    setTelebirrEnabled(paymentSettings.telebirrEnabled !== false);
    setCbeEnabled(paymentSettings.cbeEnabled !== false);
    setWithdrawalsEnabled(paymentSettings.withdrawalsEnabled);
    setMinDepositETB(String(paymentSettings.minDepositETB));
    setMaxDepositETB(String(paymentSettings.maxDepositETB));
    setDailyDepositLimitETB(String(paymentSettings.dailyDepositLimitETB));
    setMinWithdrawalETB(String(paymentSettings.minWithdrawalETB));
    setMaxWithdrawalETB(String(paymentSettings.maxWithdrawalETB));
    setDailyWithdrawalLimitETB(String(paymentSettings.dailyWithdrawalLimitETB));
    setInstructionsText((paymentSettings.depositInstructions || []).join('\n'));
    setTelebirrInstructions(paymentSettings.telebirrInstructions || '');
    setCbeInstructions(paymentSettings.cbeInstructions || '');
  }, [paymentSettings]);

  const openCreateModal = () => {
    setAccountModalMode('create');
    setEditingAccount(null);
    setAccProvider('TELEBIRR');
    setAccNumber('');
    setAccHolderName('');
    setAccLabel('');
    setAccActive(true);
    setAccAuthorized(true);
  };

  const openEditModal = (account: ReceivingAccount) => {
    setAccountModalMode('edit');
    setEditingAccount(account);
    setAccProvider(account.provider);
    setAccNumber(account.accountNumber);
    setAccHolderName(account.accountHolderName);
    setAccLabel(account.accountLabel || '');
    setAccActive(account.isActive);
    setAccAuthorized(account.isAuthorized);
  };

  const handleSubmitAccountModal = async (e: React.FormEvent) => {
    e.preventDefault();
    let ok = false;
    if (accountModalMode === 'create') {
      ok = await onCreateAccount({
        provider: accProvider,
        accountNumber: accNumber.trim(),
        accountHolderName: accHolderName.trim(),
        accountLabel: accLabel.trim() || undefined,
        isActive: accActive,
        isAuthorized: accAuthorized,
      });
    } else if (accountModalMode === 'edit' && editingAccount) {
      ok = await onUpdateAccount(editingAccount.id, {
        accountNumber: accNumber.trim(),
        accountHolderName: accHolderName.trim(),
        accountLabel: accLabel.trim(),
        isActive: accActive,
        isAuthorized: accAuthorized,
      });
    }
    if (ok) {
      setAccountModalMode(null);
      setEditingAccount(null);
    }
  };

  const handleSaveSettingsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const minDep = parseFloat(minDepositETB);
    const maxDep = parseFloat(maxDepositETB);
    const dailyDep = parseFloat(dailyDepositLimitETB);
    const minWd = parseFloat(minWithdrawalETB);
    const maxWd = parseFloat(maxWithdrawalETB);
    const dailyWd = parseFloat(dailyWithdrawalLimitETB);

    if (
      [minDep, maxDep, dailyDep, minWd, maxWd, dailyWd].some(
        (n) => !Number.isFinite(n) || n <= 0
      )
    ) {
      setFormError('All ETB limit values must be positive numbers.');
      return;
    }
    if (minDep > maxDep) {
      setFormError('Minimum deposit limit cannot exceed maximum deposit limit.');
      return;
    }
    if (dailyDep < maxDep) {
      setFormError('Daily deposit limit cannot be lower than maximum single deposit limit.');
      return;
    }
    if (minWd > maxWd) {
      setFormError('Minimum withdrawal limit cannot exceed maximum withdrawal limit.');
      return;
    }
    if (dailyWd < maxWd) {
      setFormError('Daily withdrawal limit cannot be lower than maximum single withdrawal limit.');
      return;
    }

    if (!settingsConfirmed) {
      setFormError(
        'Please check the confirmation box to authorize applying these payment & limit settings.'
      );
      return;
    }

    const parsedSteps = instructionsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);

    const ok = await onSaveSettings({
      depositsEnabled,
      telebirrEnabled,
      cbeEnabled,
      withdrawalsEnabled,
      minDepositETB: minDep,
      maxDepositETB: maxDep,
      dailyDepositLimitETB: dailyDep,
      minWithdrawalETB: minWd,
      maxWithdrawalETB: maxWd,
      dailyWithdrawalLimitETB: dailyWd,
      depositInstructions: parsedSteps.length > 0 ? parsedSteps : undefined,
      telebirrInstructions: telebirrInstructions.trim(),
      cbeInstructions: cbeInstructions.trim(),
      reason: settingsReason.trim() || undefined,
    });
    if (ok) {
      setSettingsReason('');
      setSettingsConfirmed(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Receiving Accounts Management */}
      <Card padding="none" className="overflow-hidden">
        <div className="p-4 border-b border-[#e5e5e3] flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <CardTitle>Authorized Receiving Accounts (Telebirr &amp; CBE)</CardTitle>
            <CardDescription className="text-xs mt-0.5">
              Only active and authorized receiving accounts are shown to players during deposit and accepted by Verify.et matching. Historical accounts are deactivated rather than deleted to preserve deposit audit trails.
            </CardDescription>
          </div>
          <Button
            variant="primary"
            size="sm"
            disabled={actionLoading}
            onClick={openCreateModal}
            leftIcon={<Plus className="w-3.5 h-3.5" />}
          >
            Add Receiving Account
          </Button>
        </div>

        {/* Desktop Table */}
        <div className="hidden md:block overflow-x-auto">
          <Table>
            <TableHeader>
              <tr>
                <TableHead>Provider</TableHead>
                <TableHead>Account / Wallet Number</TableHead>
                <TableHead>Account Holder</TableHead>
                <TableHead>Label</TableHead>
                <TableHead>Availability &amp; Auth</TableHead>
                <TableHead>Updated</TableHead>
                <TableHead align="right">Actions</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {receivingAccounts.length === 0 ? (
                <TableEmpty colSpan={7} title="No receiving accounts configured." />
              ) : (
                receivingAccounts.map((acc) => (
                  <TableRow key={acc.id}>
                    <TableCell className="whitespace-nowrap">
                      <Badge
                        variant={acc.provider === 'TELEBIRR' ? 'success' : 'primary'}
                        icon={
                          acc.provider === 'TELEBIRR' ? (
                            <Smartphone className="w-3 h-3" />
                          ) : (
                            <Building2 className="w-3 h-3" />
                          )
                        }
                      >
                        {acc.provider}
                      </Badge>
                    </TableCell>
                    <TableCell tabular className="font-bold text-[#171717] whitespace-nowrap">
                      {acc.accountNumber}
                    </TableCell>
                    <TableCell className="font-semibold text-[#171717] whitespace-nowrap">
                      {acc.accountHolderName}
                    </TableCell>
                    <TableCell className="text-[#525250]">
                      {acc.accountLabel || <span className="text-[#737370]">—</span>}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <Badge variant={acc.isActive ? 'success' : 'neutral'}>
                          {acc.isActive ? 'ACTIVE' : 'INACTIVE'}
                        </Badge>
                        <Badge variant={acc.isAuthorized ? 'primary' : 'danger'}>
                          {acc.isAuthorized ? 'AUTHORIZED' : 'UNAUTHORIZED'}
                        </Badge>
                      </div>
                    </TableCell>
                    <TableCell tabular className="text-[11px] text-[#737370] whitespace-nowrap">
                      {new Date(acc.updatedAt).toLocaleString()}
                    </TableCell>
                    <TableCell align="right" className="whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          variant="outline"
                          size="xs"
                          disabled={actionLoading}
                          onClick={() => openEditModal(acc)}
                          leftIcon={<Edit3 className="w-3 h-3" />}
                        >
                          Edit
                        </Button>
                        <Button
                          variant={acc.isActive ? 'warning' : 'success'}
                          size="xs"
                          disabled={actionLoading}
                          onClick={() => onUpdateAccount(acc.id, { isActive: !acc.isActive })}
                          leftIcon={<Power className="w-3 h-3" />}
                        >
                          {acc.isActive ? 'Deactivate' : 'Activate'}
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        {/* Mobile Cards */}
        <div className="md:hidden divide-y divide-[#e5e5e3]">
          {receivingAccounts.length === 0 ? (
            <div className="p-6 text-center text-xs text-[#737370]">
              No receiving accounts configured.
            </div>
          ) : (
            receivingAccounts.map((acc) => (
              <div key={acc.id} className="p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <Badge variant={acc.provider === 'TELEBIRR' ? 'success' : 'primary'}>
                    {acc.provider}
                  </Badge>
                  <div className="flex items-center gap-1">
                    <Badge variant={acc.isActive ? 'success' : 'neutral'}>
                      {acc.isActive ? 'ACTIVE' : 'INACTIVE'}
                    </Badge>
                    <Badge variant={acc.isAuthorized ? 'primary' : 'danger'}>
                      {acc.isAuthorized ? 'AUTH' : 'UNAUTH'}
                    </Badge>
                  </div>
                </div>
                <div className="font-mono tabular-nums font-bold text-sm text-[#171717]">
                  {acc.accountNumber}
                </div>
                <div className="text-xs text-[#525250]">
                  {acc.accountHolderName} {acc.accountLabel ? `· ${acc.accountLabel}` : ''}
                </div>
                <div className="flex items-center justify-end gap-1.5 pt-1">
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={actionLoading}
                    onClick={() => openEditModal(acc)}
                    leftIcon={<Edit3 className="w-3 h-3" />}
                  >
                    Edit
                  </Button>
                  <Button
                    variant={acc.isActive ? 'warning' : 'success'}
                    size="xs"
                    disabled={actionLoading}
                    onClick={() => onUpdateAccount(acc.id, { isActive: !acc.isActive })}
                    leftIcon={<Power className="w-3 h-3" />}
                  >
                    {acc.isActive ? 'Deactivate' : 'Activate'}
                  </Button>
                </div>
              </div>
            ))
          )}
        </div>
      </Card>

      {/* Limits, Availability Toggles & Deposit Instructions */}
      <Card padding="md">
        <form onSubmit={handleSaveSettingsSubmit} className="space-y-5 text-xs">
          <CardHeader className="flex-wrap">
            <div>
              <CardTitle>Payment Limits, Availability &amp; Player Instructions</CardTitle>
              <CardDescription className="text-xs">
                Changes take effect immediately on both player wallet screens and backend financial validation.
              </CardDescription>
            </div>
            {paymentSettings?.updatedAt && (
              <span className="text-[11px] font-mono tabular-nums text-[#737370]">
                Last updated: {new Date(paymentSettings.updatedAt).toLocaleString()}
              </span>
            )}
          </CardHeader>

          {formError && (
            <div className="p-3 bg-[#fef2f2] border border-[#fecaca] rounded-xl text-[#991b1b] font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 text-[#dc2626]" />
              <span>{formError}</span>
            </div>
          )}

          {/* Availability Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="flex items-center justify-between p-3.5 rounded-xl border border-[#e5e5e3] bg-[#fafafa] cursor-pointer">
              <div>
                <div className="font-bold text-[#171717]">Player Deposits</div>
                <div className="text-[11px] text-[#525250]">
                  Global switch for all deposit methods
                </div>
              </div>
              <input
                type="checkbox"
                checked={depositsEnabled}
                onChange={(e) => setDepositsEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#8a6e0b] cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between p-3.5 rounded-xl border border-[#e5e5e3] bg-[#fafafa] cursor-pointer">
              <div>
                <div className="font-bold text-[#171717]">Telebirr Method</div>
                <div className="text-[11px] text-[#525250]">
                  Allow Telebirr deposits for players
                </div>
              </div>
              <input
                type="checkbox"
                checked={telebirrEnabled}
                onChange={(e) => setTelebirrEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#15803d] cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between p-3.5 rounded-xl border border-[#e5e5e3] bg-[#fafafa] cursor-pointer">
              <div>
                <div className="font-bold text-[#171717]">CBE Method</div>
                <div className="text-[11px] text-[#525250]">
                  Allow CBE bank deposits for players
                </div>
              </div>
              <input
                type="checkbox"
                checked={cbeEnabled}
                onChange={(e) => setCbeEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#8a6e0b] cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between p-3.5 rounded-xl border border-[#e5e5e3] bg-[#fafafa] cursor-pointer">
              <div>
                <div className="font-bold text-[#171717]">Player Withdrawals</div>
                <div className="text-[11px] text-[#525250]">
                  Allow Telebirr &amp; CBE withdrawal requests
                </div>
              </div>
              <input
                type="checkbox"
                checked={withdrawalsEnabled}
                onChange={(e) => setWithdrawalsEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#ba2961] cursor-pointer"
              />
            </label>
          </div>

          {/* ETB Limits Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-3 p-4 rounded-xl bg-[#fafafa] border border-[#e5e5e3]">
              <div className="font-display font-bold text-[#171717] uppercase tracking-wider text-[10px]">
                Deposit Limits (ETB)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Input
                  label="Min Deposit"
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  tabular
                  value={minDepositETB}
                  onChange={(e) => setMinDepositETB(e.target.value)}
                />
                <Input
                  label="Max Deposit"
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  tabular
                  value={maxDepositETB}
                  onChange={(e) => setMaxDepositETB(e.target.value)}
                />
                <Input
                  label="Daily Cap"
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  tabular
                  value={dailyDepositLimitETB}
                  onChange={(e) => setDailyDepositLimitETB(e.target.value)}
                />
              </div>
            </div>

            <div className="space-y-3 p-4 rounded-xl bg-[#fafafa] border border-[#e5e5e3]">
              <div className="font-display font-bold text-[#171717] uppercase tracking-wider text-[10px]">
                Withdrawal Limits (ETB)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <Input
                  label="Min Withdrawal"
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  tabular
                  value={minWithdrawalETB}
                  onChange={(e) => setMinWithdrawalETB(e.target.value)}
                />
                <Input
                  label="Max Withdrawal"
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  tabular
                  value={maxWithdrawalETB}
                  onChange={(e) => setMaxWithdrawalETB(e.target.value)}
                />
                <Input
                  label="Daily Cap"
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  tabular
                  value={dailyWithdrawalLimitETB}
                  onChange={(e) => setDailyWithdrawalLimitETB(e.target.value)}
                />
              </div>
            </div>
          </div>

          {/* Instructions */}
          <div className="space-y-3">
            <Textarea
              label="General Player Deposit Instructions (one step per line)"
              rows={4}
              value={instructionsText}
              onChange={(e) => setInstructionsText(e.target.value)}
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Input
                label="Telebirr Specific Note (Optional)"
                type="text"
                value={telebirrInstructions}
                onChange={(e) => setTelebirrInstructions(e.target.value)}
                placeholder="e.g. Transfer via Telebirr app and paste full SMS..."
              />
              <Input
                label="CBE Specific Note (Optional)"
                type="text"
                value={cbeInstructions}
                onChange={(e) => setCbeInstructions(e.target.value)}
                placeholder="e.g. Transfer via CBE Birr / Mobile Banking and paste full SMS..."
              />
            </div>
          </div>

          <div className="pt-3 border-t border-[#e5e5e3] space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 items-end">
              <Input
                label="Audit Reason / Change Note (Optional)"
                type="text"
                value={settingsReason}
                onChange={(e) => setSettingsReason(e.target.value)}
                placeholder="e.g. Updated daily limits and CBE maintenance toggle"
              />

              <label className="flex items-start gap-2.5 p-3 rounded-xl bg-[#fafafa] border border-[#e5e5e3] cursor-pointer">
                <input
                  type="checkbox"
                  checked={settingsConfirmed}
                  onChange={(e) => setSettingsConfirmed(e.target.checked)}
                  className="mt-0.5 w-4 h-4 accent-[#8a6e0b] cursor-pointer"
                />
                <span className="text-xs font-semibold text-[#171717]">
                  Confirm applying these deposit, withdrawal, and payment method settings immediately.
                </span>
              </label>
            </div>

            <div className="flex justify-end">
              <Button
                type="submit"
                variant="primary"
                size="md"
                loading={actionLoading}
                disabled={actionLoading || !settingsConfirmed}
                leftIcon={<Save className="w-3.5 h-3.5" />}
              >
                {actionLoading ? 'Saving...' : 'Save Payment Settings'}
              </Button>
            </div>
          </div>
        </form>
      </Card>

      {/* Add / Edit Receiving Account Dialog */}
      <Dialog
        isOpen={Boolean(accountModalMode)}
        onClose={() => setAccountModalMode(null)}
        size="sm"
        headerIcon={<ShieldCheck className="w-4 h-4" />}
        title={
          accountModalMode === 'create'
            ? 'Add Receiving Account'
            : `Edit ${editingAccount?.provider || ''} Receiving Account`
        }
      >
        {accountModalMode && (
          <form onSubmit={handleSubmitAccountModal}>
            <DialogBody className="text-xs">
              {accountModalMode === 'create' && (
                <div className="space-y-1.5">
                  <label className="block font-display text-xs font-semibold text-[#171717]">
                    Provider <span className="text-[#dc2626]">*</span>
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <Button
                      type="button"
                      variant={accProvider === 'TELEBIRR' ? 'success' : 'outline'}
                      size="sm"
                      fullWidth
                      onClick={() => setAccProvider('TELEBIRR')}
                    >
                      Telebirr
                    </Button>
                    <Button
                      type="button"
                      variant={accProvider === 'CBE' ? 'primary' : 'outline'}
                      size="sm"
                      fullWidth
                      onClick={() => setAccProvider('CBE')}
                    >
                      CBE
                    </Button>
                  </div>
                </div>
              )}

              <Input
                label="Account or Wallet Number"
                required
                tabular
                type="text"
                value={accNumber}
                onChange={(e) => setAccNumber(e.target.value)}
                placeholder={accProvider === 'TELEBIRR' ? 'e.g. 0911223344' : 'e.g. 1000123456789'}
              />

              <Input
                label="Account Holder Name"
                required
                type="text"
                value={accHolderName}
                onChange={(e) => setAccHolderName(e.target.value)}
                placeholder="e.g. 10:20 Bingo Championship"
              />

              <Input
                label="Account Label (Optional)"
                type="text"
                value={accLabel}
                onChange={(e) => setAccLabel(e.target.value)}
                placeholder="e.g. Primary Championship Wallet"
              />

              <div className="grid grid-cols-2 gap-3 pt-1">
                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-[#fafafa] border border-[#e5e5e3] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={accActive}
                    onChange={(e) => setAccActive(e.target.checked)}
                    className="accent-[#15803d]"
                  />
                  <span className="font-semibold text-[#171717]">Active</span>
                </label>

                <label className="flex items-center gap-2 p-2.5 rounded-xl bg-[#fafafa] border border-[#e5e5e3] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={accAuthorized}
                    onChange={(e) => setAccAuthorized(e.target.checked)}
                    className="accent-[#8a6e0b]"
                  />
                  <span className="font-semibold text-[#171717]">Authorized</span>
                </label>
              </div>

              <div className="pt-2 border-t border-[#e5e5e3] flex items-center justify-end gap-2">
                <Button
                  variant="neutral"
                  size="sm"
                  onClick={() => setAccountModalMode(null)}
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  loading={actionLoading}
                  disabled={actionLoading}
                >
                  {actionLoading
                    ? 'Saving...'
                    : accountModalMode === 'create'
                    ? 'Add Account'
                    : 'Save Changes'}
                </Button>
              </div>
            </DialogBody>
          </form>
        )}
      </Dialog>
    </div>
  );
}
