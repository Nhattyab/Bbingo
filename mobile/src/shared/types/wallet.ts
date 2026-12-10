// AUTO-SYNCED FROM ROOT (src/types/wallet.ts) — DO NOT EDIT DIRECTLY
export type WalletCurrency = 'ETB';

export type WalletTransactionType =
  | 'DEPOSIT'
  | 'WITHDRAWAL'
  | 'WITHDRAWAL_RELEASE'
  | 'BINGO_PRIZE'
  | 'REFUND'
  | 'ADMIN_ADJUSTMENT'
  | 'OPENING_BALANCE'
  | 'ENTRY_FEE';

export type WalletTransactionStatus = 'PENDING' | 'COMPLETED' | 'FAILED' | 'REVERSED';

export type WithdrawalRequestStatus =
  | 'PENDING'
  | 'UNDER_REVIEW'
  | 'APPROVED'
  | 'PROCESSING_PAYMENT'
  | 'PAID'
  | 'REJECTED'
  | 'FAILED'
  | 'COMPLETED'
  | 'CANCELLED';

export interface WithdrawalStatusHistoryEntry {
  fromStatus?: WithdrawalRequestStatus;
  toStatus: WithdrawalRequestStatus;
  actorId: string;
  actorRole: 'player' | 'admin' | 'system';
  note?: string;
  timestamp: number;
}

export interface WithdrawalLimitsConfig {
  currency: WalletCurrency;
  supportedCurrencies: WalletCurrency[];
  minWithdrawalETB: number;
  maxWithdrawalETB: number;
  dailyWithdrawalLimitETB?: number;
  withdrawalsEnabled?: boolean;
  supportedProviders: ('TELEBIRR' | 'CBE')[];
}

export interface Wallet {
  id: string;
  userId: string;
  availableBalance: number;
  reservedBalance: number;
  currency: WalletCurrency;
  createdAt: number;
  updatedAt: number;
}

export interface WalletSummary {
  walletId: string;
  userId: string;
  currency: WalletCurrency;
  availableBalance: number;
  reservedBalance: number;
  totalDeposited: number;
  totalWithdrawn: number;
  totalBingoPrizes: number;
  pendingWithdrawalsCount: number;
  transactionCount: number;
}

export interface BingoPrizeLedgerMetadata {
  gameId: string;
  gameCode: string;
  winnerId: string;
  claimId: string;
  cardId: string;
  allocationId: string;
  winningPattern?: string;
  winnerCount?: number;
}

export interface WalletLedgerEntry {
  id: string;
  walletId: string;
  userId: string;
  type: WalletTransactionType;
  direction?: 'credit' | 'debit';
  amount: number;
  currency: WalletCurrency;
  previousBalance: number;
  newBalance: number;
  previousReservedBalance: number;
  newReservedBalance: number;
  referenceType: string;
  referenceId: string;
  externalReference?: string;
  description: string;
  status: WalletTransactionStatus;
  actorId?: string;
  actorName?: string;
  actorRole?: string;
  metadata?: BingoPrizeLedgerMetadata;
  createdAt: number;
}

export interface WithdrawalRequest {
  id: string;
  walletId: string;
  userId: string;
  provider: 'TELEBIRR' | 'CBE';
  amount: number;
  currency: WalletCurrency;
  telebirrPhone: string;
  destinationAccount?: string;
  accountHolderName: string;
  destination: string;
  status: WithdrawalRequestStatus;
  holdTransactionId: string;
  settlementTransactionId?: string;
  outgoingTelebirrRef?: string;
  outgoingPaymentRef?: string;
  reviewedBy?: string;
  reviewedAt?: number;
  reviewNote?: string;
  approvedBy?: string;
  approvedAt?: number;
  processingBy?: string;
  processingAt?: number;
  paidBy?: string;
  paidAt?: number;
  rejectedBy?: string;
  rejectedAt?: number;
  rejectionReason?: string;
  failedBy?: string;
  failedAt?: number;
  failureReason?: string;
  statusHistory?: WithdrawalStatusHistoryEntry[];
  createdAt: number;
  updatedAt: number;
}

export interface WalletMigrationRecord {
  id: string;
  name: string;
  appliedAt: number;
}

export type DepositProvider = 'TELEBIRR' | 'CBE';

export type DepositVerificationOutcome =
  | 'VERIFIED_AND_RESERVED'
  | 'PENDING'
  | 'WRONG_RECIPIENT'
  | 'DUPLICATE'
  | 'AMOUNT_MISMATCH'
  | 'INVALID'
  | 'UNCONFIRMED'
  | 'VERIFICATION_FAILED';

export type DepositRequestStatus =
  | 'PENDING'
  | 'VERIFIED'
  | 'REJECTED'
  | 'DUPLICATE'
  | 'RECEIVER_MISMATCH'
  | 'AMOUNT_MISMATCH'
  | 'FAILED'
  | 'MANUAL_REVIEW'
  | 'VERIFYING'
  | 'VERIFIED_AND_RESERVED'
  | 'COMPLETION_PENDING'
  | 'COMPLETED'
  | 'REQUIRES_REVIEW'
  | 'PENDING_VERIFICATION'
  | 'UNDER_REVIEW'
  | 'CREDITED';

export type ExternalCompletionStatus = 'NOT_STARTED' | 'PENDING' | 'COMPLETED' | 'FAILED';

export interface ReceivingAccount {
  id: string;
  provider: DepositProvider;
  accountNumber: string;
  accountHolderName: string;
  accountLabel?: string;
  currency: WalletCurrency;
  isActive: boolean;
  isAuthorized: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface DepositLimitsConfig {
  currency: WalletCurrency;
  supportedCurrencies: WalletCurrency[];
  minDepositETB: number;
  maxDepositETB: number;
  dailyDepositLimitETB?: number;
  depositsEnabled?: boolean;
  telebirrEnabled?: boolean;
  cbeEnabled?: boolean;
  depositInstructions?: string[];
  telebirrInstructions?: string;
  cbeInstructions?: string;
  supportedProviders: DepositProvider[];
}

export type ExtractionConfidenceLevel = 'HIGH' | 'MEDIUM' | 'LOW';

export interface ExtractedSmsDetails {
  providerDetected: DepositProvider | 'UNKNOWN';
  providerConfidence: ExtractionConfidenceLevel;
  requiresManualProviderSelection: boolean;
  transactionReference: string | null;
  candidateReferences: string[];
  hasMultipleReferences: boolean;
  requiresReferenceConfirmation: boolean;
  amount: number | null;
  currency: string | null;
  senderName: string | null;
  senderAccount: string | null;
  recipientName: string | null;
  recipientAccount: string | null;
  transactionDateText: string | null;
  parseConfidence: 'PARSED' | 'PARTIAL' | 'UNRECOGNIZED';
  confidenceLevel: ExtractionConfidenceLevel;
  requiresManualCorrection: boolean;
  warnings: string[];
}

export interface DepositVerificationSummary {
  outcome: DepositVerificationOutcome;
  eligibleForCredit: boolean;
  transactionExists: boolean | null;
  transactionSuccessful: boolean | null;
  providerMatched: boolean | null;
  amountMatched: boolean | null;
  currencyMatched: boolean | null;
  recipientMatched: boolean | null;
  notAlreadyConsumed: boolean | null;
  notReservedElsewhere: boolean | null;
  reservedForThisDeposit: boolean;
  reservationId?: string;
  verifiedAmount?: number;
  verifiedCurrency?: string;
  verifiedProvider?: DepositProvider;
  verifiedRecipientAccount?: string;
  verifiedAt?: number;
  attemptCount: number;
  lastAttemptAt?: number;
  canRetry: boolean;
  reason: string;
  errorCode?: string;
}

export interface DepositRequest {
  id: string;
  walletId: string;
  userId: string;
  provider: DepositProvider;
  receivingAccountId: string;
  receivingAccountNumber: string;
  receivingAccountHolderName: string;
  receivingAccountLabel?: string;
  receivingAccountMatchReason?: string;
  requestedAmount: number;
  verifiedAmount?: number;
  currency: WalletCurrency;
  verifiedCurrency?: string;
  smsSha256?: string;
  verifyEtRequestId?: string;
  payerAccount?: string;
  payerName?: string;
  receiverAccount?: string;
  receiverName?: string;
  manualReviewStatus?: string;
  manualReviewNote?: string;
  reviewedBy?: string;
  reviewedAt?: number;
  extractedDetails: ExtractedSmsDetails;
  confirmedReferenceId?: string;
  status: DepositRequestStatus;
  verification?: DepositVerificationSummary;
  ledgerTransactionId?: string;
  externalCompletionStatus?: ExternalCompletionStatus;
  completionAttempts?: number;
  lastCompletionAttemptAt?: number;
  lastCompletionError?: string;
  creditedAt?: number;
  completedAt?: number;
  verificationDisclaimer: string;
  createdAt: number;
  updatedAt: number;
}

export interface PaymentSettingsConfig {
  currency: WalletCurrency;
  supportedCurrencies: WalletCurrency[];
  depositsEnabled: boolean;
  withdrawalsEnabled: boolean;
  telebirrEnabled: boolean;
  cbeEnabled: boolean;
  minDepositETB: number;
  maxDepositETB: number;
  dailyDepositLimitETB: number;
  minWithdrawalETB: number;
  maxWithdrawalETB: number;
  dailyWithdrawalLimitETB: number;
  depositInstructions: string[];
  telebirrInstructions: string;
  cbeInstructions: string;
  verifyRateLimitPerMin?: number;
  verifyRateLimitPerHour?: number;
  invalidRefThreshold?: number;
  mismatchThreshold?: number;
  unusualAmountThresholdETB?: number;
  tempRestrictionMinutes?: number;
  updatedAt: number;
  updatedBy?: string;
}

export type FinancialRestrictionScope = 'NONE' | 'DEPOSIT' | 'WITHDRAWAL' | 'BOTH';

export interface PlayerRiskRestrictionInfo {
  scope: FinancialRestrictionScope;
  reason?: string;
  expiresAt?: number | null;
  appliedBy?: string;
  updatedAt?: number;
  isEscalated: boolean;
  escalationReason?: string;
  escalatedAt?: number;
  escalatedBy?: string;
}

export type FraudAlertType =
  | 'REPEATED_INVALID_REF'
  | 'CROSS_ACCOUNT_DUPLICATE'
  | 'RATE_LIMIT_EXCEEDED'
  | 'RECEIVER_MISMATCH'
  | 'AMOUNT_MISMATCH'
  | 'UNUSUAL_PATTERN'
  | 'HIGH_FREQUENCY'
  | 'SUSPICIOUS_WITHDRAWAL_PATTERN'
  | 'MANIPULATED_REQUEST';

export type FraudAlertSeverity = 'low' | 'medium' | 'high' | 'critical';

export type FraudAlertStatus = 'OPEN' | 'UNDER_REVIEW' | 'ESCALATED' | 'RESOLVED' | 'DISMISSED';

export interface FraudAlertRecord {
  id: string;
  playerId?: string;
  playerUsername?: string;
  playerDisplayName?: string;
  depositId?: string;
  provider?: DepositProvider | string;
  transactionReference?: string;
  alertType: FraudAlertType;
  severity: FraudAlertSeverity;
  status: FraudAlertStatus;
  riskScore: number;
  reason: string;
  metadata?: Record<string, unknown>;
  reviewedBy?: string;
  reviewedAt?: number;
  reviewNote?: string;
  createdAt: number;
  updatedAt: number;
}

export interface PlayerFraudRiskProfile {
  userId: string;
  username: string;
  displayName: string;
  accountStatus: 'active' | 'suspended' | 'frozen';
  depositCooldownUntil?: number;
  depositCooldownReason?: string;
  restrictionScope?: FinancialRestrictionScope;
  restrictionUntil?: number | null;
  restrictionReason?: string;
  restrictionBy?: string;
  restrictionUpdatedAt?: number;
  riskEscalated?: boolean;
  riskEscalationReason?: string;
  escalatedAt?: number;
  escalatedBy?: string;
  depositRiskFlag: boolean;
  openAlertsCount: number;
  totalAlertsCount: number;
  failedAttempts24h: number;
  mismatchAttempts24h: number;
  duplicateAttempts24h: number;
  manipulatedAttempts24h: number;
  highestSeverity: FraudAlertSeverity | 'none';
  maxRiskScore: number;
  lastAlertAt?: number;
}

export interface FraudRateLimitConfig {
  verifyRateLimitPerMin: number;
  verifyRateLimitPerHour: number;
  invalidRefThreshold: number;
  mismatchThreshold: number;
  unusualAmountThresholdETB: number;
  tempRestrictionMinutes: number;
}

export interface FraudSuspiciousDepositRecord {
  id: string;
  playerId: string;
  playerUsername?: string;
  playerDisplayName?: string;
  provider: DepositProvider | string;
  transactionReference: string;
  declaredAmountETB: number;
  verifiedAmountETB?: number;
  depositStatus: string;
  receivingAccountNumber?: string;
  verifiedReceiverAccount?: string;
  failureReason?: string;
  submittedAt: number;
}

export interface PlayerFraudHistoryResponse {
  profile: PlayerFraudRiskProfile & {
    balanceETB: number;
    email?: string;
  };
  deposits: FraudSuspiciousDepositRecord[];
  alerts: FraudAlertRecord[];
  auditEvents: Array<{
    id: string;
    eventType: string;
    actorName?: string;
    actorRole: string;
    details: string;
    severity: string;
    createdAt: number;
  }>;
}

export interface FraudMonitoringSummary {
  openAlertsCount: number;
  criticalAlertsCount: number;
  restrictedPlayersCount: number;
  duplicateAttemptsCount: number;
  mismatchesCount: number;
  failedVerificationsCount: number;
  manipulatedRequestsCount: number;
  alerts: FraudAlertRecord[];
  suspiciousDeposits: FraudSuspiciousDepositRecord[];
  playerRisks: PlayerFraudRiskProfile[];
  rateLimitConfig: FraudRateLimitConfig;
  generatedAt: number;
}

export interface ProviderDepositBreakdown {
  successfulCount: number;
  successfulETB: number;
  pendingCount: number;
  pendingETB: number;
  rejectedCount: number;
  rejectedETB: number;
}

export interface FinancialOverviewMetrics {
  currency: WalletCurrency;
  walletCount: number;
  totalPlayerLiabilitiesETB: number;
  totalAvailableETB: number;
  totalReservedETB: number;
  successfulDepositsCount: number;
  successfulDepositsETB: number;
  adminDirectDepositsCount: number;
  adminDirectDepositsETB: number;
  pendingDepositsCount: number;
  pendingDepositsETB: number;
  rejectedDepositsCount: number;
  rejectedDepositsETB: number;
  rejectedWithdrawalsCount?: number;
  rejectedWithdrawalsETB?: number;
  rejectedTransactionsCount?: number;
  rejectedTransactionsETB?: number;
  totalWithdrawalsPaidCount: number;
  totalWithdrawalsPaidETB: number;
  pendingWithdrawalsCount: number;
  pendingWithdrawalsETB: number;
  totalBingoPrizesCount: number;
  totalBingoPrizesETB: number;
  totalRefundsCount?: number;
  totalRefundsETB: number;
  adjustmentsCount?: number;
  totalAdjustmentCreditsETB?: number;
  totalAdjustmentDebitsETB?: number;
  totalNetAdjustmentsETB: number;
  totalEntryFeesCount?: number;
  totalEntryFeesETB?: number;
  houseGamingMarginETB?: number;
  depositsByProvider: Record<DepositProvider, ProviderDepositBreakdown>;
  ledgerEntryCount: number;
  generatedAt: number;
}

export type FinancialReportPeriod = 'daily' | 'weekly' | 'monthly';

export interface FinancialReportBucket {
  periodKey: string;
  label: string;
  startTimestamp: number;
  endTimestamp: number;
  depositsCount: number;
  depositsETB: number;
  telebirrDepositsETB: number;
  cbeDepositsETB: number;
  withdrawalsPaidCount: number;
  withdrawalsPaidETB: number;
  bingoPrizesCount: number;
  bingoPrizesETB: number;
  entryFeesCount?: number;
  entryFeesETB?: number;
  refundsETB: number;
  adjustmentCreditsETB?: number;
  adjustmentDebitsETB?: number;
  adjustmentsNetETB: number;
  netCashflowETB: number;
  houseGamingMarginETB?: number;
}

export interface FinancialReportResponse {
  period: FinancialReportPeriod;
  transactionType?: WalletTransactionType | 'ALL';
  currency: WalletCurrency;
  generatedAt: number;
  liabilitiesSnapshot?: {
    walletCount: number;
    totalAvailableETB: number;
    totalReservedETB: number;
    totalPlayerLiabilitiesETB: number;
  };
  totals: {
    depositsCount: number;
    depositsETB: number;
    telebirrDepositsETB: number;
    cbeDepositsETB: number;
    withdrawalsPaidCount: number;
    withdrawalsPaidETB: number;
    bingoPrizesCount: number;
    bingoPrizesETB: number;
    entryFeesCount?: number;
    entryFeesETB?: number;
    refundsETB: number;
    adjustmentCreditsETB?: number;
    adjustmentDebitsETB?: number;
    adjustmentsNetETB: number;
    netCashflowETB: number;
    houseGamingMarginETB?: number;
  };
  buckets: FinancialReportBucket[];
}

export type ReconciliationCategory =
  | 'WALLET_LEDGER'
  | 'DEPOSIT_RESERVATION'
  | 'BINGO_PRIZE'
  | 'WITHDRAWAL_SETTLEMENT';

export type ReconciliationSeverity = 'warning' | 'critical';

export interface ReconciliationDiscrepancy {
  id: string;
  category: ReconciliationCategory;
  severity: ReconciliationSeverity;
  code: string;
  entityType: 'wallet' | 'deposit' | 'withdrawal' | 'prize' | 'ledger';
  entityId: string;
  userId?: string;
  expected: string;
  actual: string;
  description: string;
  recommendedAction: string;
}

export interface ReconciliationDomainSummary {
  checkedCount: number;
  discrepancyCount: number;
  status: 'CLEAN' | 'DISCREPANCIES_FOUND';
}

export interface ReconciliationReport {
  id: string;
  generatedAt: number;
  checkedExternalReservations: boolean;
  overallStatus: 'CLEAN' | 'DISCREPANCIES_FOUND';
  totalDiscrepancies: number;
  criticalCount: number;
  warningCount: number;
  domains: {
    walletsVsLedger: ReconciliationDomainSummary;
    depositsVsReservations: ReconciliationDomainSummary;
    prizesVsLedger: ReconciliationDomainSummary;
    withdrawalsVsReserved: ReconciliationDomainSummary;
  };
  discrepancies: ReconciliationDiscrepancy[];
}

export type NotificationAudience = 'player' | 'admin';

export type NotificationCategory =
  | 'DEPOSIT'
  | 'WITHDRAWAL'
  | 'PRIZE'
  | 'ADJUSTMENT'
  | 'FRAUD_ALERT'
  | 'RECONCILIATION'
  | 'SYSTEM';

export type NotificationSeverity = 'info' | 'success' | 'warning' | 'critical';

export interface FinancialNotification {
  id: string;
  audience: NotificationAudience;
  recipientUserId?: string | null;
  category: NotificationCategory;
  eventType: string;
  severity: NotificationSeverity;
  title: string;
  message: string;
  amountETB?: number | null;
  currency: WalletCurrency;
  relatedEntityType?: string | null;
  relatedEntityId?: string | null;
  referenceId?: string | null;
  metadata?: Record<string, unknown>;
  isRead: boolean;
  readAt?: number | null;
  readBy?: string | null;
  createdAt: number;
}

export interface NotificationListResponse {
  notifications: FinancialNotification[];
  unreadCount: number;
  total: number;
}
