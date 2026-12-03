export interface VerifyEtData {
  source?: string;
  processingStatus?: string;
  transactionStatus?: string;
  receiptNo?: string;
  paymentDate?: string;
  settledAmount?: string | number;
  totalPaidAmount?: string | number;
  serviceFee?: string | number;
  payerName?: string;
  payerTelebirrNo?: string;
  payerAccountType?: string;
  creditedPartyName?: string;
  creditedPartyAccountNo?: string;
  paymentReason?: string;
  paymentMode?: string;
  paymentChannel?: string;
  error?: string;
  message?: string;
  [key: string]: unknown;
}

export interface VerifyEtApiResponse {
  httpStatus: number;
  success: boolean;
  queued: boolean;
  requestId?: string;
  status?: string;
  message?: string;
  data?: VerifyEtData;
  raw?: unknown;
}

export function isVerifyEtConfigured(): boolean {
  return Boolean(process.env.VERIFY_ET_API_KEY && process.env.VERIFY_ET_API_KEY.trim().length > 0);
}

function getBaseUrl(): string {
  const raw = (process.env.VERIFY_ET_BASE_URL || 'https://verify.et').trim();
  return raw.replace(/\/+$/, '');
}

function getApiKey(): string {
  const key = (process.env.VERIFY_ET_API_KEY || '').trim();
  if (!key) {
    throw new Error('VERIFY_ET_API_KEY is not configured on the server.');
  }
  return key;
}

export async function submitTelebirrVerification(params: {
  depositId: string;
  transactionReference: string;
  waitMs?: number;
}): Promise<VerifyEtApiResponse> {
  const apiKey = getApiKey();
  const url = `${getBaseUrl()}/api/verify`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'Idempotency-Key': params.depositId,
    },
    body: JSON.stringify({
      bank: 'telebirr',
      transactionNumber: params.transactionReference,
      waitMs: params.waitMs ?? 8000,
    }),
    signal: AbortSignal.timeout(15000),
  });

  const rawText = await res.text();
  let parsed: any = {};
  try {
    parsed = rawText ? JSON.parse(rawText) : {};
  } catch {
    parsed = { message: rawText };
  }

  const requestId =
    parsed?.requestId || parsed?.id || parsed?.data?.requestId || undefined;
  const processingStatus =
    parsed?.data?.processingStatus || parsed?.processingStatus || parsed?.status;

  const isQueued =
    res.status === 202 ||
    processingStatus === 'pending' ||
    processingStatus === 'queued' ||
    processingStatus === 'processing';

  return {
    httpStatus: res.status,
    success: res.ok && (parsed?.success !== false),
    queued: Boolean(isQueued),
    requestId,
    status: processingStatus,
    message: parsed?.message || parsed?.error,
    data: parsed?.data as VerifyEtData | undefined,
    raw: parsed,
  };
}

export async function fetchVerificationStatus(requestId: string): Promise<VerifyEtApiResponse> {
  const apiKey = getApiKey();
  const url = `${getBaseUrl()}/api/verify/${encodeURIComponent(requestId)}`;

  const res = await fetch(url, {
    method: 'GET',
    headers: {
      'x-api-key': apiKey,
      Accept: 'application/json',
    },
    signal: AbortSignal.timeout(12000),
  });

  const rawText = await res.text();
  let parsed: any = {};
  try {
    parsed = rawText ? JSON.parse(rawText) : {};
  } catch {
    parsed = { message: rawText };
  }

  const processingStatus =
    parsed?.data?.processingStatus || parsed?.processingStatus || parsed?.status;
  const isQueued =
    res.status === 202 ||
    processingStatus === 'pending' ||
    processingStatus === 'queued' ||
    processingStatus === 'processing';

  return {
    httpStatus: res.status,
    success: res.ok && (parsed?.success !== false),
    queued: Boolean(isQueued),
    requestId: parsed?.requestId || requestId,
    status: processingStatus,
    message: parsed?.message || parsed?.error,
    data: parsed?.data as VerifyEtData | undefined,
    raw: parsed,
  };
}
