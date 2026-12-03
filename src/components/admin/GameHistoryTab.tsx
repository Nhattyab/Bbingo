import React, { useState, useMemo, useEffect } from 'react';
import {
  History,
  Eye,
  Download,
  Search,
  Calendar,
  Trophy,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { HistoricalGame } from '../../types/bingo';
import { WINNING_RULE_LABELS } from '../../utils/bingoRules';
import {
  Badge,
  Button,
  Card,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui';

interface GameHistoryTabProps {
  history: HistoricalGame[];
  onViewRecap: (game: HistoricalGame) => void;
}

const PAGE_SIZE = 20;

export function GameHistoryTab({ history, onViewRecap }: GameHistoryTabProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [datePreset, setDatePreset] = useState<'all' | 'today' | '7days' | '30days'>('all');
  const [page, setPage] = useState(1);

  const applyPreset = (preset: 'all' | 'today' | '7days' | '30days') => {
    setDatePreset(preset);
    const now = new Date();
    const todayStr = now.toISOString().split('T')[0];

    if (preset === 'all') {
      setFromDate('');
      setToDate('');
    } else if (preset === 'today') {
      setFromDate(todayStr);
      setToDate(todayStr);
    } else if (preset === '7days') {
      const past = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      setFromDate(past.toISOString().split('T')[0]);
      setToDate(todayStr);
    } else if (preset === '30days') {
      const past = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      setFromDate(past.toISOString().split('T')[0]);
      setToDate(todayStr);
    }
  };

  const clearAllFilters = () => {
    setSearchTerm('');
    setFromDate('');
    setToDate('');
    setDatePreset('all');
  };

  const filteredHistory = useMemo(() => {
    return [...history]
      .filter((g) => {
        const ruleLabel = WINNING_RULE_LABELS[g.winningRule] || g.winningRule;
        const searchLower = searchTerm.toLowerCase().trim();
        const matchesSearch =
          !searchLower ||
          g.gameCode.toLowerCase().includes(searchLower) ||
          ruleLabel.toLowerCase().includes(searchLower) ||
          g.winners.some((w) => w.displayName.toLowerCase().includes(searchLower));

        if (!matchesSearch) return false;

        if (fromDate) {
          const fromTimestamp = new Date(fromDate + 'T00:00:00').getTime();
          if (g.completedAt < fromTimestamp) return false;
        }

        if (toDate) {
          const toTimestamp = new Date(toDate + 'T23:59:59.999').getTime();
          if (g.completedAt > toTimestamp) return false;
        }

        return true;
      })
      .sort((a, b) => b.completedAt - a.completedAt);
  }, [history, searchTerm, fromDate, toDate]);

  useEffect(() => {
    setPage(1);
  }, [searchTerm, fromDate, toDate]);

  const totalPages = Math.max(1, Math.ceil(filteredHistory.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedHistory = filteredHistory.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const hasActiveFilters = Boolean(searchTerm || fromDate || toDate);

  const exportCSV = () => {
    const headers = [
      'Game Code',
      'Winning Rule',
      'Date Completed',
      'Entry Price',
      'Registered Cards',
      'Registered Players',
      'Balls Called',
      'Winners',
      'Prize Pool',
    ];
    const rows = filteredHistory.map((g) => [
      g.gameCode,
      `"${(WINNING_RULE_LABELS[g.winningRule] || g.winningRule).replace(/"/g, '""')}"`,
      new Date(g.completedAt).toISOString(),
      (g.entryPrice ?? 1.0).toFixed(2),
      g.totalCardsCount ?? 0,
      g.registeredPlayersCount ?? 0,
      g.ballsCalledCount,
      `"${g.winners.map((w) => w.displayName).join(', ')}"`,
      g.prizePool.toFixed(2),
    ]);
    const csvContent =
      'data:text/csv;charset=utf-8,' +
      [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `bingo_game_history_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <Card padding="md">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#171717]">
              Game History &amp; Reports
            </h2>
            <p className="text-xs text-[#737370] mt-0.5">
              Archived game rounds, winning rules, entry fees, registered cards, and auditable ball histories
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={exportCSV}
            disabled={filteredHistory.length === 0}
            leftIcon={<Download className="w-4 h-4" />}
          >
            Export CSV Report
          </Button>
        </div>
      </Card>

      {/* Filter and Date Search Controls */}
      <Card padding="md" className="space-y-3.5">
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
          <Input
            type="text"
            placeholder="Search by game code, winning rule, or winner name..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            leftAddon={<Search className="w-4 h-4" />}
            containerClassName="flex-1"
          />

          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#ededed] border border-[#e5e5e3] overflow-x-auto shrink-0">
            {[
              { id: 'all', label: 'All Time' },
              { id: 'today', label: 'Today' },
              { id: '7days', label: 'Last 7 Days' },
              { id: '30days', label: 'Last 30 Days' },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => applyPreset(p.id as any)}
                className={`min-h-[34px] px-3 py-1 rounded-lg font-display text-xs font-semibold transition-colors cursor-pointer shrink-0 ${
                  datePreset === p.id && (!fromDate || p.id !== 'all')
                    ? 'bg-[#8a6e0b] text-white shadow-[var(--shadow-xs)]'
                    : 'text-[#525250] hover:text-[#171717]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>

        {/* Date Filter (From - To) */}
        <div className="flex flex-wrap items-center gap-2.5 pt-2.5 border-t border-[#e5e5e3] text-xs">
          <div className="flex items-center gap-1.5 text-[#525250] font-display font-semibold">
            <Calendar className="w-4 h-4 text-[#737370]" />
            <span>Date Filter:</span>
          </div>

          <Input
            type="date"
            value={fromDate}
            onChange={(e) => {
              setFromDate(e.target.value);
              setDatePreset('all');
            }}
            leftAddon={<span className="text-[11px] font-medium">From</span>}
            containerClassName="w-40"
          />

          <Input
            type="date"
            value={toDate}
            onChange={(e) => {
              setToDate(e.target.value);
              setDatePreset('all');
            }}
            leftAddon={<span className="text-[11px] font-medium">To</span>}
            containerClassName="w-36"
          />

          {hasActiveFilters && (
            <Button
              variant="outline"
              size="xs"
              onClick={clearAllFilters}
              leftIcon={<RotateCcw className="w-3 h-3" />}
            >
              Clear Filters
            </Button>
          )}

          <div className="ml-auto text-[#737370] text-xs font-mono tabular-nums">
            Showing <strong className="text-[#171717]">{filteredHistory.length}</strong> of{' '}
            {history.length} games
          </div>
        </div>

        {/* Games Table & Empty State */}
        {filteredHistory.length === 0 ? (
          <div className="text-center py-12 bg-[#fafafa] rounded-xl border border-dashed border-[#d1d1ce] space-y-2">
            <History className="w-9 h-9 text-[#a3a3a0] mx-auto" />
            <p className="font-display text-sm font-semibold text-[#171717]">
              No game records match your criteria
            </p>
            <p className="text-xs text-[#737370]">
              Try adjusting your search terms or expanding the date filter.
            </p>
            {hasActiveFilters && (
              <Button variant="outline" size="xs" onClick={clearAllFilters}>
                Reset All Filters
              </Button>
            )}
          </div>
        ) : (
          <div className="rounded-xl border border-[#e5e5e3] overflow-hidden">
            <div className="hidden md:block">
              <Table className="border-0 rounded-none shadow-none">
                <TableHeader>
                  <TableRow>
                    <TableHead>Game Code</TableHead>
                    <TableHead>Winning Rule</TableHead>
                    <TableHead>Date Completed</TableHead>
                    <TableHead>Cards &amp; Players</TableHead>
                    <TableHead>Entry Price</TableHead>
                    <TableHead>Balls Drawn</TableHead>
                    <TableHead>Winner(s)</TableHead>
                    <TableHead>Prize Pool</TableHead>
                    <TableHead align="right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pagedHistory.map((g) => {
                    const ruleLabel =
                      WINNING_RULE_LABELS[g.winningRule] || g.winningRule.replace(/_/g, ' ');
                    const entryPrice = g.entryPrice ?? 1.0;
                    const cardsCount = g.totalCardsCount ?? 0;
                    const playersCount = g.registeredPlayersCount ?? 0;

                    return (
                      <TableRow key={g.id}>
                        <TableCell>
                          <span className="font-mono font-bold text-[#8a6e0b] bg-[#faf6e8] px-2 py-0.5 rounded border border-[#e5d8a7]">
                            {g.gameCode}
                          </span>
                        </TableCell>
                        <TableCell>
                          <Badge variant="neutral">{ruleLabel}</Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <div className="font-mono tabular-nums text-[#171717]">
                            {new Date(g.completedAt).toLocaleDateString()}
                          </div>
                          <span className="text-[11px] font-mono tabular-nums text-[#737370]">
                            {new Date(g.completedAt).toLocaleTimeString([], {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </span>
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono tabular-nums">
                          <div className="font-bold text-[#171717]">
                            {cardsCount} {cardsCount === 1 ? 'card' : 'cards'}
                          </div>
                          <div className="text-[11px] text-[#737370]">
                            {playersCount} {playersCount === 1 ? 'player' : 'players'}
                          </div>
                        </TableCell>
                        <TableCell className="whitespace-nowrap">
                          <Badge variant="success">${entryPrice.toFixed(2)}</Badge>
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono tabular-nums">
                          <span className="font-bold text-[#171717]">{g.ballsCalledCount}</span>{' '}
                          <span className="text-[11px] text-[#737370]">/ 75</span>
                        </TableCell>
                        <TableCell>
                          {g.winners.length === 0 ? (
                            <span className="text-[#737370] italic">No winners</span>
                          ) : (
                            <div className="space-y-0.5">
                              {g.winners.map((w) => (
                                <div
                                  key={w.id}
                                  className="flex items-center gap-1.5 text-[#15803d] font-semibold"
                                >
                                  <Trophy className="w-3.5 h-3.5 text-[#8a6e0b] shrink-0" />
                                  <span className="truncate max-w-[130px]">{w.displayName}</span>
                                </div>
                              ))}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="whitespace-nowrap font-mono tabular-nums font-bold text-[#15803d]">
                          ${g.prizePool.toFixed(2)}
                        </TableCell>
                        <TableCell align="right" className="whitespace-nowrap">
                          <Button
                            variant="primary"
                            size="xs"
                            onClick={() => onViewRecap(g)}
                            leftIcon={<Eye className="w-3.5 h-3.5" />}
                          >
                            Recap
                          </Button>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>

            {/* Mobile Card Layout */}
            <div className="md:hidden divide-y divide-[#e5e5e3] bg-white">
              {pagedHistory.map((g) => {
                const ruleLabel =
                  WINNING_RULE_LABELS[g.winningRule] || g.winningRule.replace(/_/g, ' ');
                const entryPrice = g.entryPrice ?? 1.0;

                return (
                  <div key={g.id} className="p-4 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-mono font-bold text-[#8a6e0b]">{g.gameCode}</span>
                        <div className="text-[11px] font-mono tabular-nums text-[#737370] mt-0.5">
                          {new Date(g.completedAt).toLocaleString()}
                        </div>
                      </div>
                      <Badge variant="neutral">{ruleLabel}</Badge>
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#525250]">
                      <span>
                        {g.totalCardsCount ?? 0} cards · {g.ballsCalledCount}/75 balls · Entry $
                        {entryPrice.toFixed(2)}
                      </span>
                      <strong className="text-[#15803d]">Pool ${g.prizePool.toFixed(2)}</strong>
                    </div>
                    <div className="flex items-center justify-between gap-2 pt-1">
                      <span className="text-[11px] text-[#525250] truncate">
                        {g.winners.length === 0
                          ? 'No winners'
                          : `Winner(s): ${g.winners.map((w) => w.displayName).join(', ')}`}
                      </span>
                      <Button
                        variant="primary"
                        size="xs"
                        onClick={() => onViewRecap(g)}
                        leftIcon={<Eye className="w-3.5 h-3.5" />}
                      >
                        Recap
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>

            {totalPages > 1 && (
              <div className="px-4 py-3 border-t border-[#e5e5e3] bg-[#fafafa] flex items-center justify-between gap-2 text-xs">
                <span className="text-[#737370] font-mono tabular-nums">
                  Page {safePage} of {totalPages} · {filteredHistory.length} total
                </span>
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    leftIcon={<ChevronLeft className="w-3.5 h-3.5" />}
                  >
                    Prev
                  </Button>
                  <Button
                    variant="outline"
                    size="xs"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    rightIcon={<ChevronRight className="w-3.5 h-3.5" />}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
