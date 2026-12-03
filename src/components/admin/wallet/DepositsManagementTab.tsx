import React, { useState, useEffect, useCallback } from 'react';
import {
  Wallet,
  Search,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Clock,
  XCircle,
  Eye,
  RotateCw,
  ArrowDownLeft,
  ArrowUpRight,
  ShieldAlert,
  BookOpen,
  CreditCard,
} from 'lucide-react';
import {
  AdminTelebirrDeposit,
  PaymentAuditEvent,
  WalletLedgerEntry,
} from '../../../types/bingo';
import { authFetch } from '../../../utils/apiClient';
import {
  Badge,
  Button,
  Card,
  Dialog,
  DialogBody,
  DialogFooter,
  Input,
  Select,
  TableContainer,
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
  TableEmpty,
} from '../../ui';

interface DepositsManagementTabProps {
  onRefreshUsers?: () => void;
}

function renderStatusBadge(deposit: AdminTelebirrDeposit) {
  if (deposit.processingStatus === 'credited') {
    return (
      <Badge variant="success" icon={<CheckCircle2 className="w-3 h-3" />}>
        Credited
      </Badge>
    );
  }
  if (deposit.verificationStatus === 'mismatch') {
    return (
      <Badge variant="danger" icon={<AlertTriangle className="w-3 h-3" />}>
        Mismatch Flagged
      </Badge>
    );
  }
  if (
    deposit.processingStatus === 'queued' ||
    deposit.processingStatus === 'submitted_to_provider'
  ) {
    return (
      <Badge variant="warning" icon={<Clock className="w-3 h-3" />}>
        Queued
      </Badge>
    );
  }
  return (
    <Badge variant="danger" icon={<XCircle className="w-3 h-3" />}>
      {deposit.verificationStatus === 'rejected' ? 'Rejected' : 'Failed'}
    </Badge>
  );
}

export function DepositsManagementTab({ onRefreshUsers }: DepositsManagementTabProps) {
  const [subTab, setSubTab] = useState<'deposits' | 'ledger'>('deposits');
  const [deposits, setDeposits] = useState<AdminTelebirrDeposit[]>([]);
  const [ledger, setLedger] = useState<WalletLedgerEntry[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [search, setSearch] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);
  const [reverifyingId, setReverifyingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const [inspectedDeposit, setInspectedDeposit] = useState<AdminTelebirrDeposit | null>(null);
  const [inspectedAuditEvents, setInspectedAuditEvents] = useState<PaymentAuditEvent[]>([]);
  const [inspectLoading, setInspectLoading] = useState<boolean>(false);

  const showFeedback = (text: string, type: 'success' | 'error') => {
    setFeedback({ text, type });
    setTimeout(() => setFeedback(null), 5000);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (search.trim()) params.set('search', search.trim());

      const [depRes, ledRes] = await Promise.all([
        authFetch(`/api/admin/deposits?${params.toString()}`),
        authFetch('/api/admin/wallet/ledger?limit=100'),
      ]);

      if (depRes.ok) {
        const depData = await depRes.json();
        setDeposits(Array.isArray(depData.deposits) ? depData.deposits : []);
      }
      if (ledRes.ok) {
        const ledData = await ledRes.json();
        setLedger(Array.isArray(ledData.ledger) ? ledData.ledger : []);
      }
    } catch {
      showFeedback('Failed to load Telebirr deposits.', 'error');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleInspectDeposit = async (deposit: AdminTelebirrDeposit) => {
    setInspectedDeposit(deposit);
    setInspectedAuditEvents([]);
    setInspectLoading(true);
    try {
      const res = await authFetch(`/api/admin/deposits/${deposit.id}`);
      if (res.ok) {
        const data = await res.json();
        if (data.deposit) setInspectedDeposit(data.deposit);
        if (Array.isArray(data.auditEvents)) setInspectedAuditEvents(data.auditEvents);
      }
    } catch {
      // Keep summary data visible
    } finally {
      setInspectLoading(false);
    }
  };

  const handleReverify = async (depositId: string) => {
    setReverifyingId(depositId);
    try {
      const res = await authFetch(`/api/admin/deposits/${depositId}/reverify`, {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Re-verification failed.');
      }

      if (data.deposit?.processingStatus === 'credited') {
        showFeedback(`Deposit ${data.deposit.transactionReference} verified & credited!`, 'success');
      } else if (data.deposit?.verificationStatus === 'mismatch') {
        showFeedback(`Deposit ${data.deposit.transactionReference} flagged as amount mismatch.`, 'error');
      } else {
        showFeedback(`Status refreshed: ${data.deposit?.verificationStatus || 'updated'}.`, 'success');
      }

      if (inspectedDeposit?.id === depositId && data.deposit) {
        setInspectedDeposit(data.deposit);
        if (Array.isArray(data.auditEvents)) setInspectedAuditEvents(data.auditEvents);
      }
      await loadData();
      onRefreshUsers?.();
    } catch (err: unknown) {
      showFeedback(err instanceof Error ? err.message : 'Failed to re-verify deposit.', 'error');
    } finally {
      setReverifyingId(null);
    }
  };

  const creditedDeposits = deposits.filter((d) => d.processingStatus === 'credited');
  const creditedVolume = creditedDeposits.reduce((sum, d) => sum + (d.verifiedAmount || 0), 0);
  const queuedCount = deposits.filter(
    (d) => d.processingStatus === 'queued' || d.processingStatus === 'submitted_to_provider'
  ).length;
  const flaggedCount = deposits.filter(
    (d) =>
      d.verificationStatus === 'mismatch' ||
      d.verificationStatus === 'failed' ||
      d.verificationStatus === 'rejected'
  ).length;

  return (
    <div className="space-y-4">
      {feedback && (
        <div
          className={`p-3.5 rounded-xl border flex items-center gap-2 text-xs font-semibold ${
            feedback.type === 'success'
              ? 'bg-[#f0fdf4] border-[#bbf7d0] text-[#166534]'
              : 'bg-[#fef2f2] border-[#fecaca] text-[#991b1b]'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-[#15803d] shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-[#dc2626] shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Card padding="sm" className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#faf6e8] border border-[#e5d8a7] text-[#8a6e0b] flex items-center justify-center shrink-0">
            <CreditCard className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase text-[#737370]">Deposits Shown</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#171717]">
              {deposits.length}
            </div>
          </div>
        </Card>

        <Card padding="sm" className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#f0fdf4] border border-[#bbf7d0] text-[#15803d] flex items-center justify-center shrink-0">
            <Wallet className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase text-[#737370]">Credited Volume</div>
            <div className="text-lg font-bold text-[#15803d] font-mono tabular-nums">
              {creditedVolume.toFixed(2)} ETB
            </div>
          </div>
        </Card>

        <Card padding="sm" className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#fffbeb] border border-[#fde68a] text-[#b45309] flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase text-[#737370]">Queued / Pending</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#b45309]">
              {queuedCount}
            </div>
          </div>
        </Card>

        <Card padding="sm" className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-lg bg-[#fef2f2] border border-[#fecaca] text-[#dc2626] flex items-center justify-center shrink-0">
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div>
            <div className="text-[11px] font-bold uppercase text-[#737370]">Mismatch / Failed</div>
            <div className="text-lg font-bold font-mono tabular-nums text-[#dc2626]">
              {flaggedCount}
            </div>
          </div>
        </Card>
      </div>

      {/* Controls Bar */}
      <Card padding="sm" className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant={subTab === 'deposits' ? 'primary' : 'neutral'}
            size="sm"
            onClick={() => setSubTab('deposits')}
            leftIcon={<CreditCard className="w-3.5 h-3.5" />}
          >
            Telebirr Deposits ({deposits.length})
          </Button>
          <Button
            variant={subTab === 'ledger' ? 'primary' : 'neutral'}
            size="sm"
            onClick={() => setSubTab('ledger')}
            leftIcon={<BookOpen className="w-3.5 h-3.5" />}
          >
            Wallet Ledger ({ledger.length})
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {subTab === 'deposits' && (
            <>
              <Input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ref, player, request ID..."
                leftAddon={<Search className="w-4 h-4" />}
              />

              <Select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                options={[
                  { value: 'all', label: 'All Statuses' },
                  { value: 'credited', label: 'Credited' },
                  { value: 'verified', label: 'Verified' },
                  { value: 'queued', label: 'Queued' },
                  { value: 'mismatch', label: 'Mismatch Flagged' },
                  { value: 'failed', label: 'Failed' },
                  { value: 'rejected', label: 'Rejected' },
                ]}
              />
            </>
          )}

          <Button
            variant="neutral"
            size="xs"
            onClick={loadData}
            leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />}
            title="Refresh"
          >
            Refresh
          </Button>
        </div>
      </Card>

      {subTab === 'deposits' ? (
        <TableContainer>
          <Table>
            <TableHeader>
              <tr>
                <TableHead>Player</TableHead>
                <TableHead>Telebirr Ref</TableHead>
                <TableHead align="right">Declared</TableHead>
                <TableHead align="right">Verified</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Submitted</TableHead>
                <TableHead align="right">Actions</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {deposits.length === 0 ? (
                <TableEmpty colSpan={7} title="No Telebirr deposits match the current filter." />
              ) : (
                deposits.map((d) => (
                  <TableRow key={d.id}>
                    <TableCell>
                      <div className="font-semibold text-[#171717]">
                        {d.playerDisplayName || d.playerId}
                      </div>
                      <div className="text-[11px] text-[#737370] font-mono">
                        @{d.playerUsername || d.playerId}
                      </div>
                    </TableCell>
                    <TableCell>
                      <div className="font-mono font-bold text-[#171717]">
                        {d.transactionReference}
                      </div>
                      {d.verifyEtRequestId && (
                        <div className="text-[10px] text-[#737370] font-mono truncate max-w-[140px]">
                          Req: {d.verifyEtRequestId}
                        </div>
                      )}
                    </TableCell>
                    <TableCell align="right" tabular className="font-bold text-[#171717]">
                      {d.declaredAmount.toFixed(2)} ETB
                    </TableCell>
                    <TableCell align="right" tabular className="font-bold">
                      {d.verifiedAmount !== null ? (
                        <span
                          className={
                            d.verificationStatus === 'mismatch'
                              ? 'text-[#dc2626]'
                              : 'text-[#15803d]'
                          }
                        >
                          {d.verifiedAmount.toFixed(2)} ETB
                        </span>
                      ) : (
                        <span className="text-[#737370]">—</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <div>{renderStatusBadge(d)}</div>
                      {d.failureReason && (
                        <div
                          className="text-[10px] text-[#dc2626] mt-1 max-w-[200px] truncate"
                          title={d.failureReason}
                        >
                          {d.failureReason}
                        </div>
                      )}
                    </TableCell>
                    <TableCell tabular className="text-[#737370] text-[11px]">
                      {new Date(d.createdAt).toLocaleString()}
                    </TableCell>
                    <TableCell align="right" className="whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <Button
                          variant="neutral"
                          size="xs"
                          onClick={() => handleInspectDeposit(d)}
                          leftIcon={<Eye className="w-3.5 h-3.5" />}
                        >
                          Inspect
                        </Button>
                        {d.processingStatus !== 'credited' && (
                          <Button
                            variant="primary"
                            size="xs"
                            disabled={reverifyingId === d.id}
                            onClick={() => handleReverify(d.id)}
                            leftIcon={
                              <RotateCw
                                className={`w-3.5 h-3.5 ${reverifyingId === d.id ? 'animate-spin' : ''}`}
                              />
                            }
                          >
                            Re-verify
                          </Button>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableContainer>
      ) : (
        <TableContainer>
          <Table>
            <TableHeader>
              <tr>
                <TableHead>User</TableHead>
                <TableHead>Entry Type</TableHead>
                <TableHead align="right">Amount</TableHead>
                <TableHead>Balance Change</TableHead>
                <TableHead>Note / Ref</TableHead>
                <TableHead>Timestamp</TableHead>
              </tr>
            </TableHeader>
            <TableBody>
              {ledger.length === 0 ? (
                <TableEmpty colSpan={6} title="No wallet ledger entries recorded yet." />
              ) : (
                ledger.map((entry) => (
                  <TableRow key={entry.id}>
                    <TableCell>
                      <div className="font-semibold text-[#171717]">
                        {entry.display_name || entry.user_id}
                      </div>
                      <div className="text-[11px] text-[#737370] font-mono">
                        @{entry.username || entry.user_id}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge
                        variant={entry.direction === 'credit' ? 'success' : 'danger'}
                        icon={
                          entry.direction === 'credit' ? (
                            <ArrowDownLeft className="w-3 h-3" />
                          ) : (
                            <ArrowUpRight className="w-3 h-3" />
                          )
                        }
                      >
                        {entry.entry_type.replace(/_/g, ' ')}
                      </Badge>
                    </TableCell>
                    <TableCell
                      align="right"
                      tabular
                      className={`font-bold ${
                        entry.direction === 'credit' ? 'text-[#15803d]' : 'text-[#dc2626]'
                      }`}
                    >
                      {entry.direction === 'credit' ? '+' : '-'}
                      {entry.amount.toFixed(2)} {entry.currency}
                    </TableCell>
                    <TableCell tabular className="text-[11px] text-[#525250]">
                      {entry.balance_before.toFixed(2)} →{' '}
                      <strong className="text-[#171717]">{entry.balance_after.toFixed(2)}</strong>{' '}
                      ETB
                    </TableCell>
                    <TableCell className="text-[11px] text-[#525250] max-w-xs">
                      <div className="truncate">{entry.note || entry.reference_id}</div>
                      <div className="text-[10px] text-[#737370] font-mono truncate">
                        {entry.idempotency_key}
                      </div>
                    </TableCell>
                    <TableCell tabular className="text-[11px] text-[#737370]">
                      {new Date(entry.created_at).toLocaleString()}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </TableContainer>
      )}

      {/* Deposit Detail Inspection Dialog */}
      <Dialog
        isOpen={Boolean(inspectedDeposit)}
        onClose={() => setInspectedDeposit(null)}
        size="lg"
        title={
          inspectedDeposit ? `Telebirr Deposit #${inspectedDeposit.transactionReference}` : ''
        }
        subtitle={inspectedDeposit?.id}
        footer={
          inspectedDeposit && (
            <DialogFooter className="w-full p-0 border-0 bg-transparent">
              {inspectedDeposit.processingStatus !== 'credited' && (
                <Button
                  variant="primary"
                  size="sm"
                  disabled={reverifyingId === inspectedDeposit.id}
                  onClick={() => handleReverify(inspectedDeposit.id)}
                  leftIcon={
                    <RotateCw
                      className={`w-3.5 h-3.5 ${
                        reverifyingId === inspectedDeposit.id ? 'animate-spin' : ''
                      }`}
                    />
                  }
                >
                  Re-verify with Verify.ET
                </Button>
              )}
              <Button variant="neutral" size="sm" onClick={() => setInspectedDeposit(null)}>
                Close
              </Button>
            </DialogFooter>
          )
        }
      >
        {inspectedDeposit && (
          <DialogBody className="text-xs text-[#525250]">
            <div className="grid grid-cols-2 gap-3 bg-[#fafafa] p-3.5 rounded-xl border border-[#e5e5e3]">
              <div>
                <span className="text-[10px] uppercase font-bold text-[#737370] block">Player</span>
                <span className="font-bold text-[#171717]">
                  {inspectedDeposit.playerDisplayName || inspectedDeposit.playerId}
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[#737370] block">Status</span>
                <div className="mt-0.5">{renderStatusBadge(inspectedDeposit)}</div>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[#737370] block">
                  Declared Amount
                </span>
                <span className="font-mono tabular-nums font-bold text-[#171717]">
                  {inspectedDeposit.declaredAmount.toFixed(2)} ETB
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[#737370] block">
                  Verified Amount
                </span>
                <span className="font-mono tabular-nums font-bold text-[#15803d]">
                  {inspectedDeposit.verifiedAmount !== null
                    ? `${inspectedDeposit.verifiedAmount.toFixed(2)} ETB`
                    : 'Not verified'}
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[#737370] block">
                  Verify.ET Request ID
                </span>
                <span className="font-mono text-[11px]">
                  {inspectedDeposit.verifyEtRequestId || '—'}
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[#737370] block">
                  Provider Status
                </span>
                <span className="font-mono text-[11px]">
                  {inspectedDeposit.providerTransactionStatus || '—'}
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[#737370] block">
                  Verified Receiver
                </span>
                <span className="text-[11px]">
                  {inspectedDeposit.verifiedReceiverName || '—'} (
                  {inspectedDeposit.verifiedReceiverAccount || '—'})
                </span>
              </div>
              <div>
                <span className="text-[10px] uppercase font-bold text-[#737370] block">
                  Verified Payer
                </span>
                <span className="text-[11px]">
                  {inspectedDeposit.verifiedPayerName || '—'} (
                  {inspectedDeposit.verifiedPayerAccount || '—'})
                </span>
              </div>
            </div>

            {inspectedDeposit.failureReason && (
              <div className="p-3 bg-[#fef2f2] border border-[#fecaca] rounded-xl text-[#991b1b]">
                <div className="font-bold text-[11px] uppercase mb-1">Failure / Flag Reason</div>
                <p className="text-xs">{inspectedDeposit.failureReason}</p>
              </div>
            )}

            {inspectedDeposit.rawPaymentSms && (
              <div className="p-3 bg-[#fafafa] border border-[#e5e5e3] rounded-xl">
                <div className="font-bold text-[10px] uppercase text-[#737370] mb-1">
                  Player Submitted SMS
                </div>
                <p className="text-[11px] font-mono whitespace-pre-wrap text-[#171717]">
                  {inspectedDeposit.rawPaymentSms}
                </p>
              </div>
            )}

            <div>
              <h4 className="font-display font-bold text-[#171717] mb-2">Payment Audit Trail</h4>
              {inspectLoading ? (
                <div className="text-[#737370] py-3">Loading audit events...</div>
              ) : inspectedAuditEvents.length === 0 ? (
                <div className="text-[#737370] py-3">No audit events found.</div>
              ) : (
                <div className="space-y-2">
                  {inspectedAuditEvents.map((ev) => (
                    <div
                      key={ev.id}
                      className="p-2.5 bg-[#fafafa] border border-[#e5e5e3] rounded-xl flex items-start justify-between gap-2"
                    >
                      <div>
                        <span className="font-mono font-bold text-[11px] text-[#8a6e0b]">
                          {ev.event_type}
                        </span>
                        <p className="text-[11px] text-[#525250] mt-0.5">{ev.details}</p>
                      </div>
                      <span className="text-[10px] font-mono tabular-nums text-[#737370] shrink-0">
                        {new Date(ev.created_at).toLocaleTimeString()}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </DialogBody>
        )}
      </Dialog>
    </div>
  );
}
