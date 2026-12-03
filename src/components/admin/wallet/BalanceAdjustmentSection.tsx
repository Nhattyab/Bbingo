import React, { useState, useMemo } from 'react';
import {
  SlidersHorizontal,
  PlusCircle,
  MinusCircle,
  AlertTriangle,
  CheckCircle2,
  ArrowLeft,
  ShieldCheck,
  Search,
} from 'lucide-react';
import type { User } from '../../../types/bingo';
import type { AdminWalletRecord } from './shared';
import { formatETB } from './shared';
import { Badge, Button, Card, CardHeader, CardTitle, CardDescription, Input, Select, Textarea } from '../../ui';

interface BalanceAdjustmentSectionProps {
  wallets: AdminWalletRecord[];
  currentUser: User | null;
  actionLoading: boolean;
  onSubmitAdjustment: (params: {
    userId: string;
    direction: 'credit' | 'debit';
    amount: number;
    reason: string;
  }) => Promise<boolean>;
}

export function BalanceAdjustmentSection({
  wallets,
  currentUser,
  actionLoading,
  onSubmitAdjustment,
}: BalanceAdjustmentSectionProps) {
  const [playerSearch, setPlayerSearch] = useState('');
  const [selectedUserId, setSelectedUserId] = useState<string>(() => wallets[0]?.userId || '');
  const [direction, setDirection] = useState<'credit' | 'debit'>('credit');
  const [amountInput, setAmountInput] = useState('50.00');
  const [reason, setReason] = useState('');
  const [step, setStep] = useState<'form' | 'review'>('form');
  const [confirmed, setConfirmed] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const filteredPlayers = useMemo(() => {
    const q = playerSearch.trim().toLowerCase();
    if (!q) return wallets;
    return wallets.filter(
      (w) =>
        w.displayName.toLowerCase().includes(q) ||
        w.username.toLowerCase().includes(q) ||
        w.userId.toLowerCase().includes(q) ||
        (w.phoneNumber || '').toLowerCase().includes(q)
    );
  }, [wallets, playerSearch]);

  const selectedWallet = useMemo(
    () =>
      wallets.find((w) => w.userId === selectedUserId) ||
      filteredPlayers[0] ||
      wallets[0] ||
      null,
    [wallets, filteredPlayers, selectedUserId]
  );

  const parsedAmount = parseFloat(amountInput);
  const validAmount =
    Number.isFinite(parsedAmount) && parsedAmount > 0 ? Math.round(parsedAmount * 100) / 100 : 0;
  const currentAvailable = selectedWallet?.availableBalance ?? 0;
  const projectedBalance =
    direction === 'credit'
      ? Math.round((currentAvailable + validAmount) * 100) / 100
      : Math.round((currentAvailable - validAmount) * 100) / 100;

  const handleReview = (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    if (!selectedWallet) {
      setValidationError('Please select a player wallet.');
      return;
    }
    if (!Number.isFinite(parsedAmount) || validAmount <= 0) {
      setValidationError('Enter a valid positive adjustment amount in ETB.');
      return;
    }
    if (direction === 'debit' && validAmount > currentAvailable) {
      setValidationError(
        `Debit exceeds available balance (${formatETB(currentAvailable)}). Negative player balances are prohibited.`
      );
      return;
    }
    if (reason.trim().length < 3) {
      setValidationError('A clear audit reason (minimum 3 characters) is mandatory.');
      return;
    }

    setConfirmed(false);
    setStep('review');
  };

  const handleExecute = async () => {
    if (!selectedWallet || !confirmed || actionLoading) return;
    setValidationError(null);
    const ok = await onSubmitAdjustment({
      userId: selectedWallet.userId,
      direction,
      amount: validAmount,
      reason: reason.trim(),
    });
    if (ok) {
      setAmountInput('50.00');
      setReason('');
      setConfirmed(false);
      setStep('form');
    }
  };

  return (
    <div className="space-y-4">
      <Card padding="md" className="space-y-4">
        <CardHeader>
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#faf6e8] border border-[#e5d8a7] text-[#8a6e0b] flex items-center justify-center shrink-0">
              <SlidersHorizontal className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <CardTitle>Audited Balance Adjustment Management</CardTitle>
              <CardDescription className="text-xs">
                Credit or debit a player&apos;s available wallet balance with mandatory reason, pre-submit review summary, negative-balance prevention, and immutable ledger logging.
              </CardDescription>
            </div>
          </div>
          <Badge variant="neutral" className="font-mono shrink-0">
            Admin: {currentUser?.displayName || 'Administrator'}
          </Badge>
        </CardHeader>

        {validationError && (
          <div className="p-3 rounded-lg bg-[#fef2f2] border border-[#fecaca] text-[#991b1b] text-xs font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-[#dc2626] shrink-0" />
            <span>{validationError}</span>
          </div>
        )}

        {step === 'form' ? (
          <form onSubmit={handleReview} className="space-y-4">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="space-y-3">
                <Input
                  label="1. Select Player Wallet"
                  required
                  type="text"
                  value={playerSearch}
                  onChange={(e) => setPlayerSearch(e.target.value)}
                  placeholder="Filter players by name, @username, ID, phone..."
                  leftAddon={<Search className="w-4 h-4" />}
                />

                <Select
                  aria-label="Choose player wallet"
                  value={selectedWallet?.userId || ''}
                  onChange={(e) => {
                    setSelectedUserId(e.target.value);
                    setValidationError(null);
                  }}
                >
                  {filteredPlayers.length === 0 ? (
                    <option value="">No players match filter</option>
                  ) : (
                    filteredPlayers.map((w) => (
                      <option key={w.userId} value={w.userId}>
                        {w.displayName} (@{w.username}) — Avail: {w.availableBalance.toFixed(2)} ETB [
                        {w.userId}]
                      </option>
                    ))
                  )}
                </Select>

                {selectedWallet && (
                  <div className="p-3.5 bg-[#fafafa] border border-[#e5e5e3] rounded-xl grid grid-cols-3 gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="text-[#737370] font-semibold uppercase text-[10px]">Player ID</div>
                      <div className="font-mono font-bold text-[#171717] truncate mt-0.5">
                        {selectedWallet.userId}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#737370] font-semibold uppercase text-[10px]">Available</div>
                      <div className="font-mono tabular-nums font-bold text-[#15803d] mt-0.5">
                        {formatETB(selectedWallet.availableBalance)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#737370] font-semibold uppercase text-[10px]">Reserved</div>
                      <div className="font-mono tabular-nums font-bold text-[#b45309] mt-0.5">
                        {formatETB(selectedWallet.reservedBalance)}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <div className="space-y-1.5">
                  <label className="block font-display text-xs font-semibold text-[#171717]">
                    2. Adjustment Type <span className="text-[#dc2626]">*</span>
                  </label>
                  <div className="grid grid-cols-2 gap-2.5">
                    <Button
                      type="button"
                      variant={direction === 'credit' ? 'success' : 'outline'}
                      size="sm"
                      fullWidth
                      leftIcon={<PlusCircle className="w-4 h-4" />}
                      onClick={() => {
                        setDirection('credit');
                        setValidationError(null);
                      }}
                    >
                      Credit (+ Add Funds)
                    </Button>
                    <Button
                      type="button"
                      variant={direction === 'debit' ? 'danger' : 'outline'}
                      size="sm"
                      fullWidth
                      leftIcon={<MinusCircle className="w-4 h-4" />}
                      onClick={() => {
                        setDirection('debit');
                        setValidationError(null);
                      }}
                    >
                      Debit (- Deduct Funds)
                    </Button>
                  </div>
                </div>

                <Input
                  label="3. Adjustment Amount (ETB)"
                  required
                  tabular
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={amountInput}
                  onChange={(e) => {
                    setAmountInput(e.target.value);
                    setValidationError(null);
                  }}
                  hint={
                    selectedWallet && validAmount > 0
                      ? `Projected Balance: ${formatETB(projectedBalance)}`
                      : undefined
                  }
                  error={
                    selectedWallet && validAmount > 0 && projectedBalance < 0
                      ? `Insufficient available balance (${formatETB(currentAvailable)})`
                      : null
                  }
                />

                <Textarea
                  label="4. Mandatory Audit Reason"
                  required
                  minLength={3}
                  maxLength={280}
                  rows={2}
                  value={reason}
                  onChange={(e) => {
                    setReason(e.target.value);
                    setValidationError(null);
                  }}
                  placeholder="Provide clear accounting / support justification (minimum 3 characters)..."
                />
              </div>
            </div>

            <div className="pt-3 border-t border-[#e5e5e3] flex items-center justify-end">
              <Button
                type="submit"
                variant="primary"
                size="md"
                disabled={!selectedWallet || actionLoading}
              >
                Continue to Review Summary →
              </Button>
            </div>
          </form>
        ) : (
          <div className="space-y-4 text-xs">
            <div className="p-3.5 bg-[#fffbeb] border border-[#fde68a] rounded-xl flex items-start gap-2.5 text-[#92400e]">
              <ShieldCheck className="w-5 h-5 text-[#b45309] shrink-0 mt-0.5" />
              <div>
                <div className="font-display font-bold text-sm">
                  Step 2: Review &amp; Confirm Immutable Ledger Entry
                </div>
                <div className="text-xs mt-0.5">
                  This action atomically updates SQLite player balance inside a locked transaction, appends an ADMIN_ADJUSTMENT ledger record, and writes a security audit log.
                </div>
              </div>
            </div>

            {selectedWallet && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 bg-[#fafafa] border border-[#e5e5e3] rounded-xl p-4">
                <div>
                  <div className="text-[10px] font-bold uppercase text-[#737370]">Player</div>
                  <div className="font-bold text-[#171717] mt-0.5">
                    {selectedWallet.displayName} (@{selectedWallet.username})
                  </div>
                  <div className="font-mono text-[10px] text-[#737370]">{selectedWallet.userId}</div>
                </div>

                <div>
                  <div className="text-[10px] font-bold uppercase text-[#737370]">Adjustment</div>
                  <div
                    className={`font-mono tabular-nums font-bold text-sm mt-0.5 ${
                      direction === 'credit' ? 'text-[#15803d]' : 'text-[#dc2626]'
                    }`}
                  >
                    {direction === 'credit' ? '+' : '-'}
                    {formatETB(validAmount)} ({direction.toUpperCase()})
                  </div>
                </div>

                <div>
                  <div className="text-[10px] font-bold uppercase text-[#737370]">Balance Impact</div>
                  <div className="font-mono tabular-nums font-bold text-[#171717] mt-0.5">
                    {currentAvailable.toFixed(2)} → {projectedBalance.toFixed(2)} ETB
                  </div>
                </div>

                <div className="sm:col-span-2">
                  <div className="text-[10px] font-bold uppercase text-[#737370]">Audit Reason</div>
                  <div className="font-medium text-[#171717] mt-0.5">{reason.trim()}</div>
                </div>

                <div>
                  <div className="text-[10px] font-bold uppercase text-[#737370]">Responsible Admin</div>
                  <div className="font-bold text-[#171717] mt-0.5">
                    {currentUser?.displayName} ({currentUser?.id})
                  </div>
                </div>
              </div>
            )}

            <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-[#fafafa] border border-[#e5e5e3] cursor-pointer">
              <input
                type="checkbox"
                checked={confirmed}
                onChange={(e) => setConfirmed(e.target.checked)}
                className="mt-0.5 accent-[#8a6e0b] cursor-pointer"
              />
              <span className="font-semibold text-[#171717] text-xs">
                I have reviewed the player, direction, amount, and audit reason above and authorize committing this immutable ledger adjustment.
              </span>
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-[#e5e5e3]">
              <Button
                variant="neutral"
                size="sm"
                disabled={actionLoading}
                onClick={() => setStep('form')}
                leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
              >
                Back &amp; Edit
              </Button>

              <Button
                variant="primary"
                size="sm"
                loading={actionLoading}
                disabled={!confirmed || actionLoading}
                onClick={handleExecute}
                leftIcon={<CheckCircle2 className="w-4 h-4" />}
              >
                {actionLoading ? 'Recording...' : 'Confirm & Apply Adjustment'}
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
