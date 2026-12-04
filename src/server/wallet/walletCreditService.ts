import {
  walletService,
  type LedgerDirection,
  type LedgerEntryType,
  type SerializedLedgerEntry,
  type TelebirrDepositRow,
  type WalletLedgerRow,
  type WalletUpdateHook,
} from './walletService.ts';

export type {
  LedgerDirection,
  LedgerEntryType,
  SerializedLedgerEntry,
  TelebirrDepositRow,
  WalletLedgerRow,
};

export function registerWalletUpdateHook(cb: WalletUpdateHook): void {
  walletService.registerWalletUpdateHook(cb);
}

export function creditVerifiedDeposit(depositId: string, actorId?: string | null) {
  return walletService.creditVerifiedDeposit(depositId, actorId);
}

export function adjustUserBalanceAtomic(params: {
  targetUserId: string;
  amount: number;
  direction: 'credit' | 'debit';
  entryType: 'admin_credit' | 'admin_debit' | 'prize_payout' | 'entry_fee';
  referenceType: string;
  referenceId: string;
  idempotencyKey: string;
  actorId?: string;
  note?: string;
}) {
  return walletService.adjustBalance({
    userId: params.targetUserId,
    amountEtb: params.amount,
    direction: params.direction,
    entryType: params.entryType,
    referenceType: params.referenceType,
    referenceId: params.referenceId,
    idempotencyKey: params.idempotencyKey,
    actorId: params.actorId,
    description: params.note,
  });
}

export function listUserLedger(userId: string, limit: number = 50): SerializedLedgerEntry[] {
  return walletService.listUserLedger(userId, limit);
}

export function listAllLedger(limit: number = 100): SerializedLedgerEntry[] {
  return walletService.listAllLedger(limit);
}
