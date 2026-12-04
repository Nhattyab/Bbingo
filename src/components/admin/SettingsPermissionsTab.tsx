import React, { useCallback, useState } from 'react';
import { Shield, Save, CheckCircle2, Sliders, Activity, RefreshCw, ChevronDown, ChevronUp } from 'lucide-react';
import { SystemSettings, User } from '../../types/bingo';
import { Badge, Button, Card, Input } from '../ui';
import { authFetch } from '../../utils/apiClient';

interface SettingsPermissionsTabProps {
  settings: SystemSettings;
  onUpdateSettings: (newSettings: Partial<SystemSettings>) => Promise<void>;
  currentUser: User | null;
}

interface SystemMetricsSnapshot {
  collectedAt: number;
  uptimeSeconds: number;
  process: {
    cpuPercent: number;
    memoryMb: { rss: number; heapUsed: number; heapTotal: number };
    eventLoopDelayMs: { mean: number; p95: number; p99: number; max: number };
  };
  http: {
    totalRequests: number;
    activeRequests: number;
    status2xx: number;
    status4xx: number;
    status5xx: number;
    routes: Array<{
      route: string;
      count: number;
      errors: number;
      avgMs: number;
      p95Ms: number;
      p99Ms: number;
      maxMs: number;
    }>;
  };
  realtime: {
    activeSseClients: number;
    totalConnectionsOpened: number;
    totalEventsBroadcast: number;
    totalWritesDelivered: number;
    droppedConnections: number;
  };
  database: {
    journalMode: string;
    sqliteBytes: number;
    walBytes: number;
    activeSessionsCount: number;
    trackedQueries: number;
    slowQueries: number;
    avgQueryMs: number;
    maxQueryMs: number;
  };
  persistence: {
    flushCount: number;
    coalescedRequests: number;
    avgFlushMs: number;
    maxFlushMs: number;
    inMemoryCards: number;
    inMemoryRegistrations: number;
    inMemoryUsers: number;
  };
}

export function SettingsPermissionsTab({
  settings,
  onUpdateSettings,
  currentUser,
}: SettingsPermissionsTabProps) {
  const [formData, setFormData] = useState<SystemSettings>({ ...settings });
  const [saving, setSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);

  const [metricsOpen, setMetricsOpen] = useState(false);
  const [metricsLoading, setMetricsLoading] = useState(false);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  const [metrics, setMetrics] = useState<SystemMetricsSnapshot | null>(null);

  const fetchMetrics = useCallback(async () => {
    setMetricsLoading(true);
    setMetricsError(null);
    try {
      const res = await authFetch('/api/admin/system/metrics');
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || 'Failed to load performance metrics.');
      }
      const data = await res.json();
      setMetrics(data);
    } catch (err) {
      setMetricsError(err instanceof Error ? err.message : 'Unable to fetch metrics.');
    } finally {
      setMetricsLoading(false);
    }
  }, []);

  const handleToggleMetrics = () => {
    const next = !metricsOpen;
    setMetricsOpen(next);
    if (next && !metrics && !metricsLoading) {
      void fetchMetrics();
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setSavedSuccess(false);
    try {
      await onUpdateSettings(formData);
      setSavedSuccess(true);
      setTimeout(() => setSavedSuccess(false), 3000);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-4xl space-y-4">
      <Card padding="md">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#171717]">
              System Configuration &amp; Policies
            </h2>
            <p className="text-xs text-[#737370] mt-0.5">
              Global gameplay timers, limits, and host administrative policies
              {currentUser ? ` · Signed in as ${currentUser.displayName}` : ''}
            </p>
          </div>
          {savedSuccess && (
            <Badge variant="success" size="md" icon={<CheckCircle2 className="w-3.5 h-3.5" />}>
              Settings saved successfully!
            </Badge>
          )}
        </div>
      </Card>

      <form onSubmit={handleSubmit} className="space-y-4">
        {/* Gameplay Timings */}
        <Card padding="md" className="space-y-4">
          <div className="flex items-center gap-2 border-b border-[#e5e5e3] pb-3">
            <Sliders className="w-4 h-4 text-[#8a6e0b]" />
            <h3 className="font-display font-bold text-[#171717] text-sm">
              Timings &amp; Interval Rules
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Input
              type="number"
              min="5"
              max="20"
              tabular
              label="Default Auto-Call Interval (seconds)"
              hint="Pace between ball draws (5 - 20s). Default: 7s."
              value={formData.defaultAutoCallInterval}
              onChange={(e) =>
                setFormData({ ...formData, defaultAutoCallInterval: Number(e.target.value) })
              }
            />

            <Input
              type="number"
              min="1"
              max="24"
              tabular
              label="Max Cards Per Player"
              hint="Maximum registered cards allowed per user session."
              value={formData.maxCardsPerPlayer}
              onChange={(e) =>
                setFormData({ ...formData, maxCardsPerPlayer: Number(e.target.value) })
              }
            />

            <Input
              type="number"
              min="10"
              max="60"
              tabular
              label="Pre-Game Countdown Duration (seconds)"
              hint="Official preparation timer before ball draws begin (15s)."
              value={formData.countdownDurationSeconds}
              onChange={(e) =>
                setFormData({ ...formData, countdownDurationSeconds: Number(e.target.value) })
              }
            />

            <Input
              type="number"
              min="10"
              max="30"
              tabular
              label="Winner Claim Window Duration (seconds)"
              hint="Time window when a player claims Bingo (15s)."
              value={formData.claimWindowDurationSeconds}
              onChange={(e) =>
                setFormData({ ...formData, claimWindowDurationSeconds: Number(e.target.value) })
              }
            />
          </div>
        </Card>

        {/* Security & Enforcement */}
        <Card padding="md" className="space-y-4">
          <div className="flex items-center gap-2 border-b border-[#e5e5e3] pb-3">
            <Shield className="w-4 h-4 text-[#ba2961]" />
            <h3 className="font-display font-bold text-[#171717] text-sm">
              Security &amp; Claim Verification Policies
            </h3>
          </div>

          <div className="space-y-3 text-xs">
            <label className="flex items-start gap-3 cursor-pointer p-3.5 rounded-xl border border-[#e5e5e3] bg-[#fafafa] hover:bg-[#ededed]/60 transition-colors">
              <input
                type="checkbox"
                checked={formData.autoBlockFalseClaims}
                onChange={(e) =>
                  setFormData({ ...formData, autoBlockFalseClaims: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 rounded accent-[#8a6e0b] cursor-pointer"
              />
              <div>
                <span className="font-display font-bold text-[#171717] block">
                  Strict Auto-Block for Fraudulent Claims
                </span>
                <span className="text-[#525250] text-[11px] leading-relaxed">
                  Automatically block any card that claims Bingo without meeting official verified numbers or winning patterns.
                </span>
              </div>
            </label>

            <label className="flex items-start gap-3 cursor-pointer p-3.5 rounded-xl border border-[#e5e5e3] bg-[#fafafa] hover:bg-[#ededed]/60 transition-colors">
              <input
                type="checkbox"
                checked={formData.announcementsEnabled}
                onChange={(e) =>
                  setFormData({ ...formData, announcementsEnabled: e.target.checked })
                }
                className="mt-0.5 h-4 w-4 rounded accent-[#8a6e0b] cursor-pointer"
              />
              <div>
                <span className="font-display font-bold text-[#171717] block">
                  Broadcast Live Announcements
                </span>
                <span className="text-[#525250] text-[11px] leading-relaxed">
                  Deliver real-time text announcements and notifications to all active player dashboards.
                </span>
              </div>
            </label>
          </div>
        </Card>

        <div className="flex items-center justify-end gap-3 pt-1">
          <Button
            type="submit"
            variant="primary"
            size="md"
            loading={saving}
            disabled={saving}
            leftIcon={<Save className="w-4 h-4" />}
          >
            {saving ? 'Saving...' : 'Save Configuration'}
          </Button>
        </div>
      </form>

      {currentUser?.role === 'admin' && (
        <Card padding="md" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleToggleMetrics}
              className="flex items-center gap-2 text-left cursor-pointer"
            >
              <Activity className="w-4 h-4 text-[#0a8754]" />
              <div>
                <h3 className="font-display font-bold text-[#171717] text-sm">
                  Server Performance &amp; Health Diagnostics
                </h3>
                <p className="text-[11px] text-[#737370]">
                  API latency percentiles, SQLite WAL stats, event-loop lag, and active SSE streams
                </p>
              </div>
            </button>
            <div className="flex items-center gap-2">
              {metricsOpen && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  loading={metricsLoading}
                  onClick={() => void fetchMetrics()}
                  leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
                >
                  Refresh
                </Button>
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleToggleMetrics}
                rightIcon={metricsOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
              >
                {metricsOpen ? 'Hide' : 'Inspect'}
              </Button>
            </div>
          </div>

          {metricsOpen && (
            <div className="border-t border-[#e5e5e3] pt-3 space-y-3 text-xs">
              {metricsError && (
                <div className="p-2.5 rounded-lg bg-[#fff1f4] border border-[#f5c2cf] text-[#ba2961]">
                  {metricsError}
                </div>
              )}

              {metrics && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="p-2.5 rounded-xl bg-[#fafafa] border border-[#e5e5e3]">
                      <div className="text-[10px] uppercase tracking-wider text-[#737370]">Process RSS / Heap</div>
                      <div className="font-mono font-bold text-[#171717] mt-0.5">
                        {metrics.process.memoryMb.rss} / {metrics.process.memoryMb.heapUsed} MB
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#fafafa] border border-[#e5e5e3]">
                      <div className="text-[10px] uppercase tracking-wider text-[#737370]">Event Loop P95</div>
                      <div className="font-mono font-bold text-[#171717] mt-0.5">
                        {metrics.process.eventLoopDelayMs.p95} ms (max {metrics.process.eventLoopDelayMs.max} ms)
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#fafafa] border border-[#e5e5e3]">
                      <div className="text-[10px] uppercase tracking-wider text-[#737370]">SSE Streams</div>
                      <div className="font-mono font-bold text-[#171717] mt-0.5">
                        {metrics.realtime.activeSseClients} active · {metrics.realtime.totalEventsBroadcast} events
                      </div>
                    </div>
                    <div className="p-2.5 rounded-xl bg-[#fafafa] border border-[#e5e5e3]">
                      <div className="text-[10px] uppercase tracking-wider text-[#737370]">SQLite ({metrics.database.journalMode.toUpperCase()})</div>
                      <div className="font-mono font-bold text-[#171717] mt-0.5">
                        {metrics.database.avgQueryMs} ms avg · {metrics.database.slowQueries} slow
                      </div>
                    </div>
                  </div>

                  {metrics.http.routes.length > 0 && (
                    <div className="overflow-x-auto rounded-xl border border-[#e5e5e3]">
                      <table className="w-full text-left border-collapse">
                        <thead>
                          <tr className="bg-[#fafafa] border-b border-[#e5e5e3] text-[10px] uppercase text-[#737370]">
                            <th className="py-2 px-3">Endpoint</th>
                            <th className="py-2 px-2 text-right">Req</th>
                            <th className="py-2 px-2 text-right">Avg</th>
                            <th className="py-2 px-2 text-right">P95</th>
                            <th className="py-2 px-3 text-right">Max</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#ededed] font-mono text-[11px]">
                          {metrics.http.routes.slice(0, 10).map((r) => (
                            <tr key={r.route}>
                              <td className="py-1.5 px-3 text-[#171717] truncate max-w-[220px]">{r.route}</td>
                              <td className="py-1.5 px-2 text-right">{r.count}</td>
                              <td className="py-1.5 px-2 text-right">{r.avgMs} ms</td>
                              <td className="py-1.5 px-2 text-right">{r.p95Ms} ms</td>
                              <td className="py-1.5 px-3 text-right">{r.maxMs} ms</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
