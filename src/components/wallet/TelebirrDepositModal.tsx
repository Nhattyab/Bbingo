import React, { useEffect, useState, useCallback } from 'react';
import {
  Wallet,
  Copy,
  Check,
  Send,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Clock,
  XCircle,
  ArrowDownLeft,
  ArrowUpRight,
  ShieldCheck,
  History,
  BookOpen,
  Loader2,
} from 'lucide-react';
import {
  TelebirrDeposit,
  User,
  WalletLedgerEntry,
  WalletSummary,
} from '../../types/bingo';
import { authFetch } from '../../utils/apiClient';
import { useLanguage } from '../../context/LanguageContext';
import { Badge, Button, Card, Dialog, DialogBody, Input, Textarea } from '../ui';

interface TelebirrDepositModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: User | null;
  onBalanceUpdated: (newBalance: number) => void;
}

function getStatusBadge(deposit: TelebirrDeposit) {
  if (deposit.processingStatus === 'credited' || deposit.verificationStatus === 'verified') {
    return (
      <Badge variant="success" icon={<CheckCircle2 className="w-3 h-3" />}>
        Credited
      </Badge>
    );
  }
  if (deposit.verificationStatus === 'mismatch') {
    return (
      <Badge variant="danger" icon={<AlertTriangle className="w-3 h-3" />}>
        Amount Mismatch
      </Badge>
    );
  }
  if (deposit.processingStatus === 'queued' || deposit.processingStatus === 'submitted_to_provider') {
    return (
      <Badge variant="warning" icon={<Loader2 className="w-3 h-3 animate-spin" />}>
        Verifying...
      </Badge>
    );
  }
  return (
    <Badge variant="danger" icon={<XCircle className="w-3 h-3" />}>
      {deposit.verificationStatus === 'rejected' ? 'Rejected' : 'Failed'}
    </Badge>
  );
}

export const TelebirrDepositModal: React.FC<TelebirrDepositModalProps> = ({
  isOpen,
  onClose,
  user,
  onBalanceUpdated,
}) => {
  const { t } = useLanguage();
  const [activeTab, setActiveTab] = useState<'deposit' | 'history' | 'ledger'>('deposit');
  const [summary, setSummary] = useState<WalletSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  // Form states
  const [amount, setAmount] = useState('');
  const [transactionNumber, setTransactionNumber] = useState('');
  const [paymentSms, setPaymentSms] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [referenceError, setReferenceError] = useState<string | null>(null);
  const [activeDeposit, setActiveDeposit] = useState<TelebirrDeposit | null>(null);

  const loadWalletSummary = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const res = await authFetch('/api/wallet/summary');
      if (res.ok) {
        const data: WalletSummary = await res.json();
        setSummary(data);
        onBalanceUpdated(data.balance);
      }
    } catch {
      // Ignore transient load error
    } finally {
      setLoading(false);
    }
  }, [user, onBalanceUpdated]);

  useEffect(() => {
    if (isOpen && user) {
      setFormError(null);
      setAmountError(null);
      setReferenceError(null);
      loadWalletSummary();
    }
  }, [isOpen, user, loadWalletSummary]);

  // Auto-poll queued deposit every 3 seconds
  useEffect(() => {
    if (!isOpen || !activeDeposit) return;
    if (
      activeDeposit.processingStatus !== 'queued' &&
      activeDeposit.processingStatus !== 'submitted_to_provider'
    ) {
      return;
    }

    const timer = setInterval(async () => {
      try {
        const res = await authFetch(`/api/deposits/telebirr/${activeDeposit.id}`);
        if (!res.ok) return;
        const data = await res.json();
        if (data.deposit) {
          setActiveDeposit(data.deposit);
          if (typeof data.newBalance === 'number') {
            onBalanceUpdated(data.newBalance);
          }
          if (
            data.deposit.processingStatus === 'credited' ||
            data.deposit.processingStatus === 'failed'
          ) {
            loadWalletSummary();
          }
        }
      } catch {
        // Ignore transient poll error
      }
    }, 3000);

    return () => clearInterval(timer);
  }, [isOpen, activeDeposit, loadWalletSummary, onBalanceUpdated]);

  if (!isOpen || !user) return null;

  const instructions = summary?.instructions;
  const currentBalance = summary?.balance ?? user.balance ?? 0;

  const handleCopyAccount = async () => {
    if (!instructions?.receivingAccount) return;
    try {
      await navigator.clipboard.writeText(instructions.receivingAccount);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in some embedded contexts
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setAmountError(null);
    setReferenceError(null);
    setActiveDeposit(null);

    const numericAmount = parseFloat(amount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      const msg = 'Please enter a valid transfer amount in ETB.';
      setAmountError(msg);
      setFormError(msg);
      return;
    }
    if (!transactionNumber.trim()) {
      const msg = 'Please enter your Telebirr transaction number.';
      setReferenceError(msg);
      setFormError(msg);
      return;
    }

    setSubmitting(true);
    try {
      const res = await authFetch('/api/deposits/telebirr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: numericAmount,
          transactionNumber: transactionNumber.trim(),
          paymentSms: paymentSms.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok && !data.deposit) {
        setFormError(data.error || 'Deposit submission failed.');
        return;
      }

      if (data.deposit) {
        setActiveDeposit(data.deposit);
        if (typeof data.newBalance === 'number') {
          onBalanceUpdated(data.newBalance);
        }
        if (data.deposit.processingStatus === 'credited') {
          setAmount('');
          setTransactionNumber('');
          setPaymentSms('');
        }
        await loadWalletSummary();
      }
    } catch {
      setFormError('Network failure submitting deposit verification.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleManualPoll = async (depositId: string) => {
    try {
      const res = await authFetch(`/api/deposits/telebirr/${depositId}`);
      if (res.ok) {
        const data = await res.json();
        if (data.deposit) {
          setActiveDeposit(data.deposit);
        }
        if (typeof data.newBalance === 'number') {
          onBalanceUpdated(data.newBalance);
        }
        await loadWalletSummary();
      }
    } catch {
      // Ignore
    }
  };

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      size="md"
      title={t.walletTitle}
      subtitle={`${t.currentBalance}: ${currentBalance.toFixed(2)} ETB`}
      headerIcon={<Wallet className="w-4 h-4" />}
    >
      {/* Navigation Tabs */}
      <div className="px-4 sm:px-5 pt-3 pb-3 bg-[#F8FAFC] border-b border-[#E2E8F0]">
        <div className="grid grid-cols-3 gap-1.5 bg-[#F1F5F9] p-1 rounded-xl border border-[#E2E8F0]">
          <button
            type="button"
            onClick={() => setActiveTab('deposit')}
            className={`min-h-[38px] px-2.5 py-1.5 rounded-lg font-display text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'deposit'
                ? 'bg-[#16A34A] text-white shadow-[var(--shadow-xs)]'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <Send className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t.depositViaTelebirr}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`min-h-[38px] px-2.5 py-1.5 rounded-lg font-display text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'history'
                ? 'bg-[#172554] text-white shadow-[var(--shadow-xs)]'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <History className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t.depositHistory}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ledger')}
            className={`min-h-[38px] px-2.5 py-1.5 rounded-lg font-display text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              activeTab === 'ledger'
                ? 'bg-[#7C3AED] text-white shadow-[var(--shadow-xs)]'
                : 'text-[#475569] hover:text-[#0F172A]'
            }`}
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">{t.walletLedger}</span>
          </button>
        </div>
      </div>

      <DialogBody className="text-xs text-[#475569]">
        {/* Compact Balance Banner */}
        <Card padding="sm" className="bg-[#F8FAFC] flex items-center justify-between gap-3">
          <div>
            <div className="text-[11px] text-[#64748B] font-medium">{t.currentBalance}</div>
            <div className="font-mono tabular-nums text-lg font-bold text-[#0F172A]">
              {currentBalance.toFixed(2)} <span className="text-xs font-semibold text-[#64748B]">ETB</span>
            </div>
          </div>
          <Button
            variant="outline"
            size="xs"
            loading={loading}
            onClick={loadWalletSummary}
            leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            Refresh
          </Button>
        </Card>

        {activeTab === 'deposit' && (
          <div className="space-y-4">
            {/* Verify.ET Configuration Warning */}
            {instructions && !instructions.verificationConfigured && (
              <div
                role="alert"
                className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-xl text-[#92400E] flex items-start gap-2.5"
              >
                <AlertTriangle className="w-4 h-4 text-[#D97706] shrink-0 mt-0.5" />
                <div>
                  <div className="font-display font-bold text-[#0F172A]">
                    Verification Gateway Not Configured
                  </div>
                  <p className="text-xs text-[#92400E] mt-0.5">
                    The server administrator has not configured Verify.ET API credentials yet. Submissions cannot be verified until configured.
                  </p>
                </div>
              </div>
            )}

            {/* Telebirr Transfer Instructions */}
            <Card padding="sm" className="bg-[#F8FAFC] space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-display font-bold text-[#0F172A] flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[#16A34A]" />
                  <span>Telebirr Transfer Details</span>
                </span>
                <Badge variant="success">ETB</Badge>
              </div>
              <p className="text-xs text-[#475569] leading-relaxed">{t.telebirrInstructions}</p>

              <div className="bg-white rounded-lg border border-[#E2E8F0] p-3 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[11px] font-medium text-[#64748B]">{t.receivingNumber}</div>
                  <div className="font-mono tabular-nums font-bold text-sm text-[#0F172A] break-all">
                    {instructions?.receivingAccount || 'Loading...'}
                  </div>
                  <div className="text-[11px] font-semibold text-[#16A34A] mt-0.5">
                    {t.receivingAccountName}: {instructions?.receivingName || '10:20 BINGO Merchant'}
                  </div>
                </div>
                <Button
                  variant={copied ? 'success' : 'outline'}
                  size="xs"
                  onClick={handleCopyAccount}
                  leftIcon={copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                >
                  {copied ? 'Copied' : 'Copy'}
                </Button>
              </div>

              {instructions && (
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#475569] px-0.5">
                  <span>Min Deposit: {instructions.minDepositEtb} ETB</span>
                  <span>Max Deposit: {instructions.maxDepositEtb.toLocaleString()} ETB</span>
                </div>
              )}
            </Card>

            {/* Active Verification Outcome Banner */}
            {activeDeposit && (
              <div
                role="status"
                className={`p-3.5 rounded-xl border space-y-2 ${
                  activeDeposit.processingStatus === 'credited'
                    ? 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
                    : activeDeposit.verificationStatus === 'mismatch'
                    ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                    : activeDeposit.processingStatus === 'queued'
                    ? 'bg-[#FFFBEB] border-[#FDE68A] text-[#92400E]'
                    : 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display font-bold text-xs text-[#0F172A]">
                    Ref: <span className="font-mono">{activeDeposit.transactionReference}</span>
                  </span>
                  {getStatusBadge(activeDeposit)}
                </div>

                {activeDeposit.processingStatus === 'credited' && (
                  <p className="text-xs font-semibold">
                    Verified{' '}
                    <span className="font-mono tabular-nums">
                      {activeDeposit.verifiedAmount?.toFixed(2)} ETB
                    </span>{' '}
                    and credited to your wallet!
                  </p>
                )}

                {activeDeposit.processingStatus === 'queued' && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <p className="text-xs">
                      Verify.ET queued your receipt check. Polling automatically...
                    </p>
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => handleManualPoll(activeDeposit.id)}
                      leftIcon={<RefreshCw className="w-3 h-3" />}
                    >
                      Check Now
                    </Button>
                  </div>
                )}

                {activeDeposit.failureReason && (
                  <p className="text-xs font-medium leading-relaxed">
                    {activeDeposit.failureReason}
                  </p>
                )}
              </div>
            )}

            {/* Form Error */}
            {formError && (
              <div
                role="alert"
                className="p-3 bg-[#FEF2F2] border border-[#FECACA] rounded-xl text-[#991B1B] font-medium text-xs flex items-start gap-2"
              >
                <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                <span>{formError}</span>
              </div>
            )}

            {/* Deposit Submission Form */}
            <form onSubmit={handleSubmit} className="space-y-3.5">
              <Input
                type="number"
                step="0.01"
                inputMode="decimal"
                min={instructions?.minDepositEtb ?? 1}
                max={instructions?.maxDepositEtb ?? 100000}
                required
                tabular
                label={t.depositAmountEtb}
                error={amountError}
                value={amount}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setAmountError(null);
                  setFormError(null);
                }}
                placeholder="e.g. 250.00"
                rightAddon={<span className="text-xs font-mono font-bold text-[#64748B]">ETB</span>}
              />

              <Input
                type="text"
                required
                tabular
                label={t.transactionNumber}
                error={referenceError}
                value={transactionNumber}
                onChange={(e) => {
                  setTransactionNumber(e.target.value);
                  setReferenceError(null);
                  setFormError(null);
                }}
                placeholder="e.g. BI87XYZ123"
                className="uppercase font-semibold"
              />

              <Textarea
                rows={3}
                label={t.paymentSmsOptional}
                value={paymentSms}
                onChange={(e) => setPaymentSms(e.target.value)}
                placeholder="Optional: Paste your Telebirr confirmation SMS for support audit..."
              />

              <Button
                type="submit"
                variant="success"
                size="md"
                fullWidth
                loading={submitting}
                disabled={submitting || (instructions ? !instructions.verificationConfigured : false)}
                leftIcon={<ShieldCheck className="w-4 h-4" />}
              >
                {submitting ? 'Verifying with Telebirr...' : t.submitVerification}
              </Button>
            </form>
          </div>
        )}

        {activeTab === 'history' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display font-bold text-xs text-[#0F172A]">
                Your Telebirr Deposits
              </h3>
              <span className="text-[11px] font-mono tabular-nums text-[#64748B]">
                {summary?.recentDeposits?.length ?? 0} item(s)
              </span>
            </div>

            {!summary?.recentDeposits?.length ? (
              <div className="py-10 text-center text-[#64748B] bg-[#F8FAFC] rounded-xl border border-dashed border-[#CBD5E1]">
                No Telebirr deposits submitted yet.
              </div>
            ) : (
              <div className="space-y-2.5">
                {summary.recentDeposits.map((dep) => (
                  <Card key={dep.id} padding="sm" className="bg-[#F8FAFC] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-xs text-[#0F172A]">
                        {dep.transactionReference}
                      </span>
                      {getStatusBadge(dep)}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#475569]">
                      <span>
                        Declared:{' '}
                        <strong className="font-mono tabular-nums text-[#0F172A]">
                          {dep.declaredAmount.toFixed(2)} ETB
                        </strong>
                      </span>
                      {dep.verifiedAmount !== null && (
                        <span>
                          Verified:{' '}
                          <strong className="font-mono tabular-nums text-[#16A34A]">
                            {dep.verifiedAmount.toFixed(2)} ETB
                          </strong>
                        </span>
                      )}
                    </div>
                    {dep.failureReason && (
                      <div className="text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-lg p-2">
                        {dep.failureReason}
                      </div>
                    )}
                    <div className="flex items-center justify-between gap-2 text-[11px] text-[#64748B]">
                      <span className="font-mono tabular-nums">
                        {new Date(dep.createdAt).toLocaleString()}
                      </span>
                      {(dep.processingStatus === 'queued' ||
                        dep.processingStatus === 'submitted_to_provider') && (
                        <Button
                          variant="outline"
                          size="xs"
                          onClick={() => handleManualPoll(dep.id)}
                        >
                          Check Status
                        </Button>
                      )}
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'ledger' && (
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display font-bold text-xs text-[#0F172A]">Wallet Ledger</h3>
              <span className="text-[11px] font-mono tabular-nums text-[#64748B]">
                {summary?.ledger?.length ?? 0} entry(s)
              </span>
            </div>

            {!summary?.ledger?.length ? (
              <div className="py-10 text-center text-[#64748B] bg-[#F8FAFC] rounded-xl border border-dashed border-[#CBD5E1]">
                No wallet transactions recorded yet.
              </div>
            ) : (
              <div className="space-y-2">
                {summary.ledger.map((entry: WalletLedgerEntry) => (
                  <Card
                    key={entry.id}
                    padding="sm"
                    className="bg-[#F8FAFC] flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                          entry.direction === 'credit'
                            ? 'bg-[#F0FDF4] text-[#16A34A] border border-[#BBF7D0]'
                            : 'bg-[#FEF2F2] text-[#DC2626] border border-[#FECACA]'
                        }`}
                      >
                        {entry.direction === 'credit' ? (
                          <ArrowDownLeft className="w-4 h-4" />
                        ) : (
                          <ArrowUpRight className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="font-display font-bold text-[#0F172A] capitalize truncate">
                          {entry.entry_type.replace(/_/g, ' ')}
                        </div>
                        <div className="text-[11px] text-[#475569] truncate">
                          {entry.note || entry.reference_id}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-[#64748B]">
                          {new Date(entry.created_at).toLocaleString()}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div
                        className={`font-mono tabular-nums font-bold text-xs ${
                          entry.direction === 'credit' ? 'text-[#16A34A]' : 'text-[#DC2626]'
                        }`}
                      >
                        {entry.direction === 'credit' ? '+' : '-'}
                        {entry.amount.toFixed(2)} ETB
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-[#64748B]">
                        Bal: {entry.balance_after.toFixed(2)} ETB
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}
      </DialogBody>
    </Dialog>
  );
};
