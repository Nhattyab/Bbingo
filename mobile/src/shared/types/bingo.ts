// AUTO-SYNCED FROM ROOT (src/types/bingo.ts) — DO NOT EDIT DIRECTLY
export type BingoColumn = 'B' | 'I' | 'N' | 'G' | 'O';

export interface BingoBall {
  letter: BingoColumn;
  number: number;
  color: string;
  calledAt: number;
  sequence: number;
}

export type WinningPattern =
  | 'not_set'
  | 'horizontal_line'
  | 'vertical_line'
  | 'diagonal_line'
  | 'four_corners'
  | 'blackout';

export type GameStatus =
  | 'next_game'
  | 'setup'
  | 'registration_open'
  | 'registration_closed'
  | 'starting_countdown'
  | 'running'
  | 'paused'
  | 'stopped'
  | 'claim_review'
  | 'game_completed'
  | 'cancelled'
  // Legacy status aliases for backward compatibility:
  | 'ready_to_start'
  | 'pre_game_countdown'
  | 'in_progress'
  | 'checking_winners'
  | 'winner_confirmed'
  | 'completed';

export interface BingoCard {
  id: string;
  gameId: string;
  gameCode?: string;
  userId: string;
  matrix: (number | 'FREE')[][]; // 5 rows x 5 cols
  marked: boolean[][]; // 5x5 boolean
  isRegistered: boolean;
  registeredAt?: number;
  isBlocked: boolean;
  blockReason?: string;
  createdAt: number;
  cardDateString: string; // YYYY-MM-DD in local time
  isArchived?: boolean;
}

export interface CardRegistration {
  id: string;
  gameId: string;
  gameCode: string;
  cardId: string;
  userId: string;
  registeredAt: number;
}

export interface BlockedCard {
  cardId: string;
  gameId: string;
  userId?: string;
  reason: string;
  status: 'blocked' | 'under_review';
  blockedAt: number;
  blockedBy: string;
}

export type WinnerWalletCreditStatus =
  | 'CREDITED'
  | 'PENDING_FINALIZATION'
  | 'FAILED'
  | 'SKIPPED_ZERO_PRIZE'
  | 'HISTORICAL_UNMIGRATED';

export interface PrizeCreditedNotification {
  displayName: string;
  winningPattern: string;
  prizeAmount: number;
  currency: string;
  gameCode: string;
  cardId: string;
  creditedAt: number;
  walletTransactionId: string;
}

export interface Winner {
  id: string;
  gameId: string;
  gameCode?: string;
  claimId: string;
  cardId: string;
  userId: string;
  displayName: string;
  winningPattern: string;
  prizeCategory: string;
  prizeAmount: number;
  confirmedAt: number;
  cardMatrix?: (number | 'FREE')[][]; // For full card transparency
  calledNumbersAtWin?: number[]; // Numbers called when won
  winningCoordinates?: [number, number][]; // Cells in winning pattern
  allocationId?: string;
  walletCreditStatus?: WinnerWalletCreditStatus;
  walletCreditError?: string;
  walletCreditedAt?: number;
  walletTransactionId?: string;
}

export interface BingoClaim {
  id: string;
  gameId: string;
  gameCode?: string;
  cardId: string;
  userId: string;
  userName: string;
  pattern: WinningPattern;
  status: 'pending' | 'approved' | 'confirmed' | 'rejected' | 'submitted' | 'under_verification';
  prizeCategory: string;
  prizeAmount: number;
  submittedAt: number;
  verifiedAt?: number;
  approvedAt?: number;
  approvedBy?: string;
  rejectionReason?: string;
  cardMatrix?: (number | 'FREE')[][];
  cardMarked?: boolean[][];
  calledNumbersAtClaim?: number[];
  autoVerification?: {
    valid: boolean;
    reason: string;
    diagnostics?: string;
    winningPatternName?: string;
    winningCoordinates?: [number, number][];
  };
}

export interface PrizeTier {
  category: string;
  amount: number;
  pattern: WinningPattern;
}

export interface GameSession {
  id: string;
  gameCode: string;
  title: string;
  gameType: string;
  status: GameStatus;
  activeWinningRule: WinningPattern; // Single active winning rule for the shared game
  isRuleLocked: boolean; // Locked once registration opens
  registrationOpen: boolean;
  startTime: string;
  entryPrice: number;
  individualPrize: number; // Stored separately from total prize pool
  totalPrizePool: number; // Stored separately from individual prize
  prizes: PrizeTier[];
  registeredPlayersCount: number;
  hostName: string;
  hostId: string;
  announcements: string[];
  calledNumbers: BingoBall[];
  currentNumber: BingoBall | null;
  blockedCards: BlockedCard[];
  winners: Winner[];
  autoCallActive: boolean;
  autoCallIntervalSeconds: number; // 5-15s, default 7s
  maxCardsPerPlayer: number;
  countdownDeadline?: number; // Pre-game 15s countdown end timestamp
  numberCallingStartTimestamp?: number; // Start of calling after 5s post-countdown delay
  claimWindowDeadline?: number; // 15s winner claim window end timestamp
  claimWindowActive?: boolean;
  completionDeadline?: number; // Exact 20-second Game Completed end timestamp
  isServiceSuspended?: boolean; // Global admin Stop/Start Bingo service state
  prizeDistributionStatus?: string;
  prizeDistributionSummary?: {
    totalWinners: number;
    creditedCount: number;
    failedCount: number;
    pendingCount: number;
    totalDistributedAmount: number;
    totalCreditedETB?: number;
    creditedAmount?: number;
  };
}

export interface User {
  id: string;
  username: string;
  displayName: string;
  email: string;
  phoneNumber?: string;
  accountStatus?: 'active' | 'suspended' | 'frozen';
  role: 'player' | 'host' | 'admin';
  balance: number;
  stats: {
    gamesPlayed: number;
    bingosWon: number;
    cardsPlayed: number;
  };
}

export interface CellCoord {
  cardId: string;
  row: number;
  col: number;
}

export interface LocalUndoAction {
  type: 'MARK_CELL' | 'UNMARK_CELL';
  cardId: string;
  row: number;
  col: number;
  syncedCells?: CellCoord[];
  number?: number;
  timestamp: number;
}

export interface UserPreferences {
  soundEnabled: boolean;
  voiceCallerEnabled: boolean;
  vibrationEnabled: boolean;
  theme: 'light' | 'dark' | 'system';
  customAppName: string;
  autoComplete: boolean; // Explicit toggle for automatically marking called numbers
  gridColumns: number; // 1, 2, or 3 columns
  sortBy: 'id' | 'recent' | 'registration' | 'marked';
  notificationsEnabled: boolean;
  language?: 'en' | 'am';
}

export type AdminNavigationTab =
  | 'overview'
  | 'setup'
  | 'live-control'
  | 'users'
  | 'players-cards'
  | 'claims'
  | 'winners'
  | 'history'
  | 'wallet'
  | 'payment-settings'
  | 'settings'
  | 'audit-logs';

export type VerifyEtPaymentMethod = 'telebirr' | 'cbe';

export type VerifyEtState = 'idle' | 'loading' | 'pending' | 'verified' | 'failed';

export interface ReceivingAccountConfig {
  id: string;
  method: VerifyEtPaymentMethod;
  accountNumber: string;
  accountName: string;
  isActive: boolean;
  createdAt: number;
  updatedAt?: number;
}

export interface PaymentMethodToggleConfig {
  enabled: boolean;
  updatedAt?: number;
}

export interface PaymentMethodSettingsMap {
  telebirr: PaymentMethodToggleConfig;
  cbe: PaymentMethodToggleConfig;
}

export interface AvailablePlayerPaymentMethod {
  method: VerifyEtPaymentMethod;
  enabled: boolean;
  accounts: ReceivingAccountConfig[];
}

export interface VerifyEtSettlementAccountMatch {
  matched: boolean;
  ambiguous: boolean;
  matchType?: string | null;
  matchConfidence?: string | null;
  source?: string | null;
  reason?: string | null;
  receiverAccount?: string | null;
  matchedSettlementAccount?: string | null;
}

export interface VerifyEtDepositValidation {
  hasAssignedAccounts: boolean;
  receiverMatched: boolean;
  ambiguous?: boolean;
  matchedAccountId?: string | null;
  matchedAccountNumber?: string | null;
  matchedAccountName?: string | null;
  expectedAmount: number | null;
  verifiedAmount: number | null;
  verifiedCurrency?: string | null;
  currencyMatched?: boolean | null;
  amountMatched: boolean | null;
  canMakeDeposit: boolean;
  message: string;
  settlementAccountMatch?: VerifyEtSettlementAccountMatch | null;
}

export interface VerifyEtTransactionDetails {
  status: string | null;
  senderName: string | null;
  senderAccount: string | null;
  receiverName: string | null;
  receiverAccount: string | null;
  transactionDate: string | null;
  amount: number | string | null;
  currency: string | null;
  referenceNumber: string | null;
}

export type VerifyEtFailureCategory =
  | 'validation'
  | 'not_found'
  | 'transaction_failed'
  | 'receiver_mismatch'
  | 'amount_mismatch'
  | 'duplicate'
  | 'rate_limit'
  | 'api_error'
  | 'network_error';

export type Phase1DepositStatus =
  | 'PENDING'
  | 'VERIFIED'
  | 'REJECTED'
  | 'DUPLICATE'
  | 'RECEIVER_MISMATCH'
  | 'AMOUNT_MISMATCH'
  | 'FAILED'
  | 'MANUAL_REVIEW';

export interface VerifyEtApiResponse {
  success: boolean;
  state: 'pending' | 'verified' | 'failed';
  depositId?: string;
  depositStatus?: Phase1DepositStatus;
  credited?: boolean;
  alreadyApplied?: boolean;
  newBalanceETB?: number;
  creditedAmountETB?: number;
  rateLimited?: boolean;
  retryAfterSeconds?: number;
  depositLockedUntil?: number;
  requestId?: string;
  pollAfterMs?: number;
  processingStatus?: string;
  transactionStatus?: string | null;
  failureCategory?: VerifyEtFailureCategory;
  errorCode?: string;
  retryable?: boolean;
  message?: string;
  error?: string;
  code?: string;
  provider?: VerifyEtPaymentMethod;
  transaction?: VerifyEtTransactionDetails | null;
  settlementAccountMatch?: VerifyEtSettlementAccountMatch | null;
  depositValidation?: VerifyEtDepositValidation | null;
}

export interface AuditLogEntry {
  id: string;
  timestamp: number;
  actorId: string;
  actorName: string;
  actorRole: 'admin' | 'host' | 'system' | 'player';
  action: string;
  entityType: 'game' | 'card' | 'claim' | 'winner' | 'player' | 'settings';
  entityId?: string;
  details: string;
  severity?: 'info' | 'warning' | 'critical';
}

export interface HistoricalGame {
  id: string;
  gameCode: string;
  title: string;
  completedAt: number;
  durationMinutes: number;
  winningRule: WinningPattern;
  ballsCalledCount: number;
  registeredPlayersCount: number;
  totalCardsCount: number;
  entryPrice?: number;
  individualPrize?: number;
  prizePool: number;
  status: 'completed' | 'cancelled';
  winners: Winner[];
  ballSequence: BingoBall[];
  blockedCards?: BlockedCard[];
  winningBall?: BingoBall | null;
  participantCards?: BingoCard[];
  prizeDistributionStatus?: string;
}

export interface TelebirrDeposit {
  id: string;
  playerId: string;
  transactionReference: string;
  declaredAmount: number;
  verifiedAmount: number | null;
  verificationStatus: 'pending' | 'verified' | 'mismatch' | 'failed' | 'rejected';
  processingStatus: 'queued' | 'submitted_to_provider' | 'credited' | 'failed' | 'rejected';
  failureReason?: string | null;
  rawPaymentSms?: string | null;
  verifyEtRequestId?: string | null;
  providerTransactionStatus?: string | null;
  verifiedReceiverName?: string | null;
  verifiedReceiverAccount?: string | null;
  verifiedPayerName?: string | null;
  verifiedPayerAccount?: string | null;
  createdAt: number;
}

export interface AdminTelebirrDeposit extends TelebirrDeposit {
  playerDisplayName?: string;
  playerUsername?: string;
}

export interface PaymentAuditEvent {
  id: string;
  event_type: string;
  details: string;
  created_at: number;
}

export interface WalletLedgerEntry {
  id: string;
  user_id: string;
  display_name?: string;
  username?: string;
  direction: 'credit' | 'debit';
  entry_type: string;
  amount: number;
  currency: string;
  balance_before: number;
  balance_after: number;
  note?: string;
  reference_id?: string;
  idempotency_key?: string;
  created_at: number;
}

export interface WalletSummary {
  balance: number;
  recentDeposits: TelebirrDeposit[];
  ledger: WalletLedgerEntry[];
  instructions?: {
    receivingAccount: string;
    receivingName: string;
    minDepositEtb: number;
    maxDepositEtb: number;
    verificationConfigured: boolean;
  };
}

export interface SystemSettings {
  defaultAutoCallInterval: number;
  maxCardsPerPlayer: number;
  claimWindowDurationSeconds: number;
  countdownDurationSeconds: number;
  autoCallInitialDelaySeconds: number;
  defaultPrizeAmount: number;
  defaultEntryPrice: number;
  requireManualClaimVerification: boolean;
  autoBlockFalseClaims: boolean;
  announcementsEnabled: boolean;
  maintenanceMode: boolean;
}
