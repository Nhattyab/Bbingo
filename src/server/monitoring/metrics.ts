import fs from 'node:fs';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import type Database from 'better-sqlite3';

interface RouteMetricsBucket {
  count: number;
  errors: number;
  totalMs: number;
  maxMs: number;
  samples: number[];
}

const MAX_ROUTE_SAMPLES = 256;
const MAX_SLOW_EVENTS = 40;

export interface SlowOperationRecord {
  kind: 'http' | 'db' | 'disk';
  label: string;
  durationMs: number;
  timestamp: number;
  statusCode?: number;
}

const elHistogram = monitorEventLoopDelay({ resolution: 20 });
elHistogram.enable();

const startedAt = Date.now();
let prevCpuUsage = process.cpuUsage();
let prevCpuTimeNs = process.hrtime.bigint();
let lastCpuPercent = 0;

let totalRequests = 0;
let activeRequests = 0;
let status2xx = 0;
let status4xx = 0;
let status5xx = 0;
let lastHttpError: { path: string; statusCode: number; timestamp: number } | null = null;

const routeBuckets = new Map<string, RouteMetricsBucket>();
const slowOperations: SlowOperationRecord[] = [];

const dbStats = {
  totalQueries: 0,
  slowQueries: 0,
  totalDbMs: 0,
  maxDbMs: 0,
};

const sseStats = {
  totalConnectionsOpened: 0,
  totalEventsBroadcast: 0,
  totalWritesDelivered: 0,
  droppedConnections: 0,
};

const diskPersistStats = {
  flushCount: 0,
  coalescedRequests: 0,
  totalFlushMs: 0,
  maxFlushMs: 0,
  lastFlushAt: 0,
  lastError: null as string | null,
};

function recordSlowOperation(rec: SlowOperationRecord): void {
  slowOperations.unshift(rec);
  if (slowOperations.length > MAX_SLOW_EVENTS) {
    slowOperations.length = MAX_SLOW_EVENTS;
  }
}

export function normalizeApiRoute(method: string, rawPath: string): string {
  const cleanPath = rawPath.split('?')[0] || '/';
  const normalized = cleanPath
    .replace(/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '/:uuid')
    .replace(/\/(?:usr|card|game|claim|win|dep|wdr|ntf|led|prt)-[a-zA-Z0-9_-]+/g, '/:id')
    .replace(/\/\d{3,}/g, '/:num');
  return `${method.toUpperCase()} ${normalized}`;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return Number(sorted[idx].toFixed(2));
}

export function recordHttpRequest(
  method: string,
  rawPath: string,
  statusCode: number,
  durationMs: number
): void {
  totalRequests += 1;
  if (statusCode >= 500) {
    status5xx += 1;
    lastHttpError = { path: rawPath, statusCode, timestamp: Date.now() };
  } else if (statusCode >= 400) {
    status4xx += 1;
  } else if (statusCode >= 200) {
    status2xx += 1;
  }

  const key = normalizeApiRoute(method, rawPath);
  let bucket = routeBuckets.get(key);
  if (!bucket) {
    bucket = { count: 0, errors: 0, totalMs: 0, maxMs: 0, samples: [] };
    routeBuckets.set(key, bucket);
  }
  bucket.count += 1;
  if (statusCode >= 500) bucket.errors += 1;
  bucket.totalMs += durationMs;
  if (durationMs > bucket.maxMs) bucket.maxMs = durationMs;

  if (bucket.samples.length >= MAX_ROUTE_SAMPLES) {
    bucket.samples.shift();
  }
  bucket.samples.push(durationMs);

  if (durationMs >= 200) {
    recordSlowOperation({
      kind: 'http',
      label: key,
      durationMs: Number(durationMs.toFixed(2)),
      timestamp: Date.now(),
      statusCode,
    });
  }
}

export function incrementActiveRequests(): void {
  activeRequests += 1;
}

export function decrementActiveRequests(): void {
  if (activeRequests > 0) activeRequests -= 1;
}

export function measureDbOp<T>(label: string, fn: () => T): T {
  const start = performance.now();
  try {
    return fn();
  } finally {
    const elapsed = performance.now() - start;
    dbStats.totalQueries += 1;
    dbStats.totalDbMs += elapsed;
    if (elapsed > dbStats.maxDbMs) dbStats.maxDbMs = elapsed;
    if (elapsed >= 25) {
      dbStats.slowQueries += 1;
      recordSlowOperation({
        kind: 'db',
        label,
        durationMs: Number(elapsed.toFixed(2)),
        timestamp: Date.now(),
      });
    }
  }
}

export function recordSseConnect(): void {
  sseStats.totalConnectionsOpened += 1;
}

export function recordSseBroadcast(deliveredCount: number, droppedCount: number): void {
  sseStats.totalEventsBroadcast += 1;
  sseStats.totalWritesDelivered += deliveredCount;
  sseStats.droppedConnections += droppedCount;
}

export function recordSseDrop(count: number = 1): void {
  sseStats.droppedConnections += count;
}

export function recordDiskCoalesce(): void {
  diskPersistStats.coalescedRequests += 1;
}

export function recordDiskFlush(durationMs: number, errorMsg?: string | null): void {
  diskPersistStats.flushCount += 1;
  diskPersistStats.totalFlushMs += durationMs;
  if (durationMs > diskPersistStats.maxFlushMs) diskPersistStats.maxFlushMs = durationMs;
  diskPersistStats.lastFlushAt = Date.now();
  diskPersistStats.lastError = errorMsg || null;
  if (durationMs >= 50) {
    recordSlowOperation({
      kind: 'disk',
      label: 'state_json_flush',
      durationMs: Number(durationMs.toFixed(2)),
      timestamp: Date.now(),
    });
  }
}

export function getMetricsSnapshot(params: {
  sqliteDb: Database.Database;
  dbPath: string;
  activeSseClients: number;
  activeSessionsCount: number;
  inMemoryCards: number;
  inMemoryRegistrations: number;
  inMemoryUsers: number;
}) {
  const nowCpu = process.cpuUsage(prevCpuUsage);
  const nowTimeNs = process.hrtime.bigint();
  const elapsedUs = Number(nowTimeNs - prevCpuTimeNs) / 1000;
  if (elapsedUs > 50_000) {
    lastCpuPercent = Number((((nowCpu.user + nowCpu.system) / elapsedUs) * 100).toFixed(1));
    prevCpuUsage = process.cpuUsage();
    prevCpuTimeNs = nowTimeNs;
  }

  const mem = process.memoryUsage();
  let sqliteBytes = 0;
  let walBytes = 0;
  try {
    if (fs.existsSync(params.dbPath)) sqliteBytes = fs.statSync(params.dbPath).size;
    if (fs.existsSync(`${params.dbPath}-wal`)) walBytes = fs.statSync(`${params.dbPath}-wal`).size;
  } catch {
    // Ignore stat failures
  }

  const routeSummary = Array.from(routeBuckets.entries())
    .map(([route, b]) => {
      const sorted = [...b.samples].sort((x, y) => x - y);
      return {
        route,
        count: b.count,
        errors: b.errors,
        avgMs: Number((b.totalMs / Math.max(1, b.count)).toFixed(2)),
        p95Ms: percentile(sorted, 95),
        p99Ms: percentile(sorted, 99),
        maxMs: Number(b.maxMs.toFixed(2)),
      };
    })
    .sort((a, b) => b.count - a.count)
    .slice(0, 30);

  return {
    collectedAt: Date.now(),
    uptimeSeconds: Math.round((Date.now() - startedAt) / 1000),
    process: {
      pid: process.pid,
      nodeVersion: process.version,
      cpuPercent: lastCpuPercent,
      memoryMb: {
        rss: Number((mem.rss / (1024 * 1024)).toFixed(1)),
        heapUsed: Number((mem.heapUsed / (1024 * 1024)).toFixed(1)),
        heapTotal: Number((mem.heapTotal / (1024 * 1024)).toFixed(1)),
        external: Number((mem.external / (1024 * 1024)).toFixed(1)),
      },
      eventLoopDelayMs: {
        mean: Number((elHistogram.mean / 1e6).toFixed(2)),
        p95: Number((elHistogram.percentile(95) / 1e6).toFixed(2)),
        p99: Number((elHistogram.percentile(99) / 1e6).toFixed(2)),
        max: Number((elHistogram.max / 1e6).toFixed(2)),
      },
    },
    http: {
      totalRequests,
      activeRequests,
      status2xx,
      status4xx,
      status5xx,
      lastHttpError,
      routes: routeSummary,
    },
    realtime: {
      activeSseClients: params.activeSseClients,
      totalConnectionsOpened: sseStats.totalConnectionsOpened,
      totalEventsBroadcast: sseStats.totalEventsBroadcast,
      totalWritesDelivered: sseStats.totalWritesDelivered,
      droppedConnections: sseStats.droppedConnections,
    },
    database: {
      journalMode: String(params.sqliteDb.pragma('journal_mode', { simple: true })),
      synchronous: Number(params.sqliteDb.pragma('synchronous', { simple: true })),
      cacheSize: Number(params.sqliteDb.pragma('cache_size', { simple: true })),
      sqliteBytes,
      walBytes,
      activeSessionsCount: params.activeSessionsCount,
      trackedQueries: dbStats.totalQueries,
      slowQueries: dbStats.slowQueries,
      avgQueryMs: Number((dbStats.totalDbMs / Math.max(1, dbStats.totalQueries)).toFixed(3)),
      maxQueryMs: Number(dbStats.maxDbMs.toFixed(3)),
    },
    persistence: {
      ...diskPersistStats,
      avgFlushMs: Number(
        (diskPersistStats.totalFlushMs / Math.max(1, diskPersistStats.flushCount)).toFixed(2)
      ),
      maxFlushMs: Number(diskPersistStats.maxFlushMs.toFixed(2)),
      inMemoryCards: params.inMemoryCards,
      inMemoryRegistrations: params.inMemoryRegistrations,
      inMemoryUsers: params.inMemoryUsers,
    },
    slowOperations,
  };
}
