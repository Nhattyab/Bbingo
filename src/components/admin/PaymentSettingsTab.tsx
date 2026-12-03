import React, { useState, useEffect, useCallback } from 'react';
import {
  Smartphone,
  Landmark,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ToggleLeft,
  ToggleRight,
  Pencil,
  Check,
  X,
  ShieldAlert,
} from 'lucide-react';
import {
  PaymentMethodSettingsMap,
  ReceivingAccountConfig,
  User,
  VerifyEtPaymentMethod,
} from '../../types/bingo';
import { authFetch } from '../../utils/apiClient';
import {
  Badge,
  Button,
  Card,
  CardTitle,
  CardDescription,
  Input,
  TableContainer,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from '../ui';

interface PaymentSettingsTabProps {
  currentUser: User | null;
}

interface ProviderDraft {
  accountNumber: string;
  accountName: string;
  submitting: boolean;
  error: string | null;
  success: string | null;
}

const INITIAL_DRAFT: ProviderDraft = {
  accountNumber: '',
  accountName: '',
  submitting: false,
  error: null,
  success: null,
};

export function PaymentSettingsTab({ currentUser }: PaymentSettingsTabProps) {
  const [methods, setMethods] = useState<PaymentMethodSettingsMap>({
    telebirr: { enabled: true },
    cbe: { enabled: true },
  });
  const [accounts, setAccounts] = useState<ReceivingAccountConfig[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [drafts, setDrafts] = useState<Record<VerifyEtPaymentMethod, ProviderDraft>>({
    telebirr: { ...INITIAL_DRAFT },
    cbe: { ...INITIAL_DRAFT },
  });

  const [togglingMethod, setTogglingMethod] = useState<VerifyEtPaymentMethod | null>(null);
  const [busyAccountId, setBusyAccountId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editNumber, setEditNumber] = useState<string>('');
  const [editName, setEditName] = useState<string>('');
  const [editError, setEditError] = useState<string | null>(null);

  const isAdmin = currentUser?.role === 'admin';
  const userId = currentUser?.id || '';

  const fetchSettings = useCallback(async () => {
    if (!isAdmin || !userId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setLoadError(null);
    try {
      const res = await authFetch('/api/admin/payment-settings', {
        headers: {
          Accept: 'application/json',
        },
      });
      const data = await res.json();
      if (!res.ok) {
        setLoadError(data.error || 'Failed to load payment settings.');
        return;
      }
      if (data.methods) {
        setMethods(data.methods);
      }
      setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
    } catch {
      setLoadError('Network error while loading payment settings.');
    } finally {
      setLoading(false);
    }
  }, [isAdmin, userId]);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const updateDraft = (method: VerifyEtPaymentMethod, patch: Partial<ProviderDraft>) => {
    setDrafts((prev) => ({
      ...prev,
      [method]: { ...prev[method], ...patch },
    }));
  };

  const handleToggleMethod = async (method: VerifyEtPaymentMethod) => {
    if (!isAdmin || togglingMethod) return;
    const nextEnabled = !methods[method]?.enabled;
    setTogglingMethod(method);
    setLoadError(null);
    try {
      const res = await authFetch(`/api/admin/payment-settings/methods/${method}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({ enabled: nextEnabled }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLoadError(data.error || `Failed to update ${method.toUpperCase()} status.`);
        return;
      }
      if (data.methods) setMethods(data.methods);
      if (Array.isArray(data.accounts)) setAccounts(data.accounts);
    } catch {
      setLoadError('Network error while updating payment method status.');
    } finally {
      setTogglingMethod(null);
    }
  };

  const handleAddAccount = async (e: React.FormEvent, method: VerifyEtPaymentMethod) => {
    e.preventDefault();
    const draft = drafts[method];
    if (!isAdmin || draft.submitting) return;

    const trimmedNumber = draft.accountNumber.trim();
    const trimmedName = draft.accountName.trim();

    if (!trimmedNumber) {
      updateDraft(method, {
        error:
          method === 'telebirr'
            ? 'Receiving phone number is required.'
            : 'Receiving bank account number is required.',
        success: null,
      });
      return;
    }

    if (trimmedName.length < 2) {
      updateDraft(method, {
        error: 'Account holder name is required (at least 2 characters).',
        success: null,
      });
      return;
    }

    updateDraft(method, { submitting: true, error: null, success: null });
    try {
      const res = await authFetch('/api/admin/payment-settings/accounts', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          method,
          accountNumber: trimmedNumber,
          accountName: trimmedName,
          isActive: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        updateDraft(method, {
          submitting: false,
          error: data.error || 'Could not save receiving account.',
        });
        return;
      }
      if (data.methods) setMethods(data.methods);
      setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
      updateDraft(method, {
        accountNumber: '',
        accountName: '',
        submitting: false,
        error: null,
        success: `${method === 'telebirr' ? 'Telebirr' : 'CBE'} receiving account saved.`,
      });
      setTimeout(() => {
        setDrafts((prev) => ({
          ...prev,
          [method]: { ...prev[method], success: null },
        }));
      }, 3500);
    } catch {
      updateDraft(method, {
        submitting: false,
        error: 'Network error while saving receiving account.',
      });
    }
  };

  const handleStartEdit = (acc: ReceivingAccountConfig) => {
    setEditingId(acc.id);
    setEditNumber(acc.accountNumber);
    setEditName(acc.accountName || '');
    setEditError(null);
    setConfirmDeleteId(null);
  };

  const handleCancelEdit = () => {
    setEditingId(null);
    setEditNumber('');
    setEditName('');
    setEditError(null);
  };

  const handleSaveEdit = async (acc: ReceivingAccountConfig) => {
    if (!isAdmin || busyAccountId) return;
    const trimmedNumber = editNumber.trim();
    const trimmedName = editName.trim();

    if (!trimmedNumber) {
      setEditError(
        acc.method === 'telebirr'
          ? 'Receiving phone number is required.'
          : 'Receiving bank account number is required.'
      );
      return;
    }
    if (trimmedName.length < 2) {
      setEditError('Account holder name is required (at least 2 characters).');
      return;
    }

    setBusyAccountId(acc.id);
    setEditError(null);
    try {
      const res = await authFetch(
        `/api/admin/payment-settings/accounts/${encodeURIComponent(acc.id)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({
            accountNumber: trimmedNumber,
            accountName: trimmedName,
          }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setEditError(data.error || 'Could not update receiving account.');
        return;
      }
      if (data.methods) setMethods(data.methods);
      setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
      handleCancelEdit();
    } catch {
      setEditError('Network error while updating receiving account.');
    } finally {
      setBusyAccountId(null);
    }
  };

  const handleToggleAccountActive = async (acc: ReceivingAccountConfig) => {
    if (!isAdmin || busyAccountId) return;
    setBusyAccountId(acc.id);
    setLoadError(null);
    try {
      const res = await authFetch(
        `/api/admin/payment-settings/accounts/${encodeURIComponent(acc.id)}`,
        {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
          },
          body: JSON.stringify({ isActive: !acc.isActive }),
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setLoadError(data.error || 'Could not update receiving account status.');
        return;
      }
      if (data.methods) setMethods(data.methods);
      setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
    } catch {
      setLoadError('Network error while updating receiving account.');
    } finally {
      setBusyAccountId(null);
    }
  };

  const handleDeleteAccount = async (id: string) => {
    if (!isAdmin || busyAccountId) return;
    setBusyAccountId(id);
    setLoadError(null);
    try {
      const res = await authFetch(
        `/api/admin/payment-settings/accounts/${encodeURIComponent(id)}`,
        {
          method: 'DELETE',
          headers: {
            Accept: 'application/json',
          },
        }
      );
      const data = await res.json();
      if (!res.ok) {
        setLoadError(data.error || 'Could not delete receiving account.');
        return;
      }
      if (data.methods) setMethods(data.methods);
      setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
      setConfirmDeleteId(null);
    } catch {
      setLoadError('Network error while deleting receiving account.');
    } finally {
      setBusyAccountId(null);
    }
  };

  if (!isAdmin) {
    return (
      <Card padding="lg" className="max-w-3xl flex items-start gap-4">
        <div className="w-10 h-10 rounded-lg bg-[#fef2f2] border border-[#fecaca] text-[#dc2626] flex items-center justify-center shrink-0">
          <ShieldAlert className="w-5 h-5" />
        </div>
        <div>
          <h2 className="font-display text-base font-bold text-[#171717]">
            Administrator Access Required
          </h2>
          <p className="text-xs text-[#525250] mt-1 leading-relaxed">
            Payment Settings and receiving accounts can only be viewed or modified by an authenticated Administrator account.
          </p>
        </div>
      </Card>
    );
  }

  const renderProviderSection = (method: VerifyEtPaymentMethod) => {
    const isTelebirr = method === 'telebirr';
    const Icon = isTelebirr ? Smartphone : Landmark;
    const title = isTelebirr ? 'Telebirr' : 'CBE (Commercial Bank of Ethiopia)';
    const numberLabel = isTelebirr
      ? 'Receiving Phone Number'
      : 'Receiving Bank Account Number';
    const numberPlaceholder = isTelebirr ? 'e.g. 0911234567' : 'e.g. 1000123456789';
    const helperCopy = isTelebirr
      ? 'Ethiopian Telebirr phone number (09... / 07... / +251...). Sent to Verify.ET as settlementAccount.'
      : 'CBE 13-digit bank account number. Sent to Verify.ET as settlementAccount and used for CBE FT reference verification.';

    const methodEnabled = Boolean(methods[method]?.enabled);
    const providerAccounts = accounts.filter((a) => a.method === method);
    const activeCount = providerAccounts.filter((a) => a.isActive).length;
    const draft = drafts[method];
    const isToggling = togglingMethod === method;

    return (
      <Card key={method} padding="none" className="overflow-hidden">
        <div className="p-5 border-b border-[#e5e5e3] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div
              className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 border ${
                isTelebirr
                  ? 'bg-[#f0fdf4] border-[#bbf7d0] text-[#15803d]'
                  : 'bg-[#faf6e8] border-[#e5d8a7] text-[#8a6e0b]'
              }`}
            >
              <Icon className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold text-[#171717]">{title}</h3>
              <p className="text-xs text-[#525250] mt-0.5">{helperCopy}</p>
              <div className="mt-1.5 text-[11px] text-[#525250] font-mono tabular-nums">
                Active accounts: <strong className="text-[#171717]">{activeCount}</strong>
                <span aria-hidden="true" className="mx-2 text-[#d1d1ce]">
                  ·
                </span>
                Player availability:{' '}
                <strong
                  className={
                    methodEnabled && activeCount > 0 ? 'text-[#15803d]' : 'text-[#b45309]'
                  }
                >
                  {methodEnabled && activeCount > 0
                    ? 'Visible to players'
                    : methodEnabled
                    ? 'Hidden (add an active receiving account)'
                    : 'Disabled for players'}
                </strong>
              </div>
            </div>
          </div>

          <Button
            variant={methodEnabled ? 'success' : 'outline'}
            size="sm"
            disabled={isToggling}
            onClick={() => handleToggleMethod(method)}
            leftIcon={
              isToggling ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : methodEnabled ? (
                <ToggleRight className="w-4 h-4" />
              ) : (
                <ToggleLeft className="w-4 h-4" />
              )
            }
          >
            {methodEnabled ? 'Enabled' : 'Disabled'}
          </Button>
        </div>

        {/* Add Receiving Account Form */}
        <form
          onSubmit={(e) => handleAddAccount(e, method)}
          className="p-5 bg-[#fafafa] border-b border-[#e5e5e3] space-y-4"
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className="md:col-span-5">
              <Input
                id={`add-${method}-number`}
                label={numberLabel}
                type="text"
                tabular
                value={draft.accountNumber}
                onChange={(e) =>
                  updateDraft(method, {
                    accountNumber: e.target.value,
                    error: null,
                  })
                }
                placeholder={numberPlaceholder}
              />
            </div>

            <div className="md:col-span-5">
              <Input
                id={`add-${method}-holder`}
                label="Account Holder Name"
                type="text"
                maxLength={80}
                value={draft.accountName}
                onChange={(e) =>
                  updateDraft(method, {
                    accountName: e.target.value,
                    error: null,
                  })
                }
                placeholder="e.g. Abebe Bikila"
              />
            </div>

            <div className="md:col-span-2">
              <Button
                type="submit"
                variant="primary"
                size="md"
                fullWidth
                loading={draft.submitting}
                disabled={draft.submitting}
                leftIcon={<Plus className="w-4 h-4" />}
              >
                Add Account
              </Button>
            </div>
          </div>

          {draft.error && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-[#fef2f2] border border-[#fecaca] text-[#991b1b] text-xs flex items-center gap-2"
            >
              <AlertCircle className="w-4 h-4 text-[#dc2626] shrink-0" />
              <span>{draft.error}</span>
            </div>
          )}

          {draft.success && (
            <div className="p-3 rounded-xl bg-[#f0fdf4] border border-[#bbf7d0] text-[#166534] text-xs flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-[#15803d] shrink-0" />
              <span>{draft.success}</span>
            </div>
          )}
        </form>

        {/* Accounts List */}
        {loading ? (
          <div className="p-5 space-y-2.5">
            {[1, 2].map((n) => (
              <div key={n} className="h-10 rounded-lg bg-[#ededed]" />
            ))}
          </div>
        ) : providerAccounts.length === 0 ? (
          <div className="p-8 text-center">
            <p className="font-display text-sm font-semibold text-[#171717]">
              No {isTelebirr ? 'Telebirr' : 'CBE'} receiving accounts configured
            </p>
            <p className="text-xs text-[#737370] mt-1">
              Add a receiving account above to enable {isTelebirr ? 'Telebirr' : 'CBE'} deposit verification for players.
            </p>
          </div>
        ) : (
          <TableContainer className="border-0 rounded-none shadow-none">
            <Table>
              <TableHeader>
                <tr>
                  <TableHead>{numberLabel}</TableHead>
                  <TableHead>Account Holder Name</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead align="right">Actions</TableHead>
                </tr>
              </TableHeader>
              <TableBody>
                {providerAccounts.map((acc) => {
                  const isBusy = busyAccountId === acc.id;
                  const isEditing = editingId === acc.id;
                  const isConfirmingDelete = confirmDeleteId === acc.id;

                  return (
                    <TableRow key={acc.id}>
                      <TableCell className="align-top">
                        {isEditing ? (
                          <Input
                            type="text"
                            tabular
                            value={editNumber}
                            onChange={(e) => {
                              setEditNumber(e.target.value);
                              if (editError) setEditError(null);
                            }}
                            aria-label={numberLabel}
                            error={editError}
                          />
                        ) : (
                          <span className="font-mono tabular-nums font-semibold text-[#171717]">
                            {acc.accountNumber}
                          </span>
                        )}
                      </TableCell>

                      <TableCell className="align-top">
                        {isEditing ? (
                          <Input
                            type="text"
                            maxLength={80}
                            value={editName}
                            onChange={(e) => {
                              setEditName(e.target.value);
                              if (editError) setEditError(null);
                            }}
                            aria-label="Account Holder Name"
                          />
                        ) : (
                          <span className="text-[#525250] font-medium">
                            {acc.accountName || '—'}
                          </span>
                        )}
                      </TableCell>

                      <TableCell className="align-top whitespace-nowrap">
                        <Badge variant={acc.isActive ? 'success' : 'neutral'}>
                          {acc.isActive ? 'Active' : 'Disabled'}
                        </Badge>
                      </TableCell>

                      <TableCell align="right" className="align-top whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              variant="primary"
                              size="xs"
                              loading={isBusy}
                              disabled={isBusy}
                              onClick={() => handleSaveEdit(acc)}
                              leftIcon={<Check className="w-3.5 h-3.5" />}
                            >
                              Save
                            </Button>
                            <Button
                              variant="outline"
                              size="xs"
                              disabled={isBusy}
                              onClick={handleCancelEdit}
                              leftIcon={<X className="w-3.5 h-3.5" />}
                            >
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              variant="outline"
                              size="xs"
                              disabled={isBusy}
                              onClick={() => handleStartEdit(acc)}
                              leftIcon={<Pencil className="w-3.5 h-3.5" />}
                            >
                              Edit
                            </Button>

                            <Button
                              variant="outline"
                              size="xs"
                              disabled={isBusy}
                              onClick={() => handleToggleAccountActive(acc)}
                              leftIcon={
                                acc.isActive ? (
                                  <ToggleRight className="w-4 h-4 text-[#15803d]" />
                                ) : (
                                  <ToggleLeft className="w-4 h-4 text-[#737370]" />
                                )
                              }
                            >
                              {acc.isActive ? 'Disable' : 'Enable'}
                            </Button>

                            {isConfirmingDelete ? (
                              <div className="inline-flex items-center gap-1">
                                <Button
                                  variant="danger"
                                  size="xs"
                                  disabled={isBusy}
                                  onClick={() => handleDeleteAccount(acc.id)}
                                >
                                  Confirm
                                </Button>
                                <Button
                                  variant="outline"
                                  size="xs"
                                  disabled={isBusy}
                                  onClick={() => setConfirmDeleteId(null)}
                                >
                                  Cancel
                                </Button>
                              </div>
                            ) : (
                              <Button
                                variant="danger"
                                size="xs"
                                disabled={isBusy}
                                onClick={() => setConfirmDeleteId(acc.id)}
                                leftIcon={<Trash2 className="w-3.5 h-3.5" />}
                              >
                                Remove
                              </Button>
                            )}
                          </div>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Card>
    );
  };

  return (
    <div className="max-w-5xl space-y-5">
      <Card padding="md" className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <CardTitle className="text-lg">Payment Settings</CardTitle>
          <CardDescription className="text-xs mt-1">
            Configure Telebirr and CBE receiving accounts and control which deposit methods are available to players. All Verify.ET checks validate against the active receiving account snapshot.
          </CardDescription>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Badge variant={methods.telebirr?.enabled ? 'success' : 'neutral'}>
            Telebirr: {methods.telebirr?.enabled ? 'Enabled' : 'Disabled'}
          </Badge>
          <Badge variant={methods.cbe?.enabled ? 'primary' : 'neutral'}>
            CBE: {methods.cbe?.enabled ? 'Enabled' : 'Disabled'}
          </Badge>
        </div>
      </Card>

      {loadError && (
        <div
          role="alert"
          className="p-4 rounded-xl bg-[#fef2f2] border border-[#fecaca] text-[#991b1b] text-xs flex items-center gap-2"
        >
          <AlertCircle className="w-4 h-4 text-[#dc2626] shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {renderProviderSection('telebirr')}
      {renderProviderSection('cbe')}
    </div>
  );
}
