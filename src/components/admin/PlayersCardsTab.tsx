import React, { useState, useMemo, useEffect } from 'react';
import { Search, Eye, RefreshCw, ChevronLeft, ChevronRight } from 'lucide-react';
import { User, BingoCard } from '../../types/bingo';
import { getDisplayCardNumber } from '../../utils/bingoRules';
import {
  Badge,
  Button,
  Card,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui';

interface PlayersCardsTabProps {
  players: (User & {
    cardsCount?: number;
    registeredCardsCount?: number;
    blockedCardsCount?: number;
  })[];
  cards: (BingoCard & {
    ownerName?: string;
    ownerUsername?: string;
    markedCount?: number;
    markedPercentage?: number;
  })[];
  onInspectCard: (card: BingoCard) => void;
  onBlockCard: (cardId: string) => void;
  onUnblockCard: (cardId: string) => void;
  onRefresh: () => void;
}

const PAGE_SIZE = 25;

export function PlayersCardsTab({
  players,
  cards,
  onInspectCard,
  onBlockCard,
  onUnblockCard,
  onRefresh,
}: PlayersCardsTabProps) {
  const [subTab, setSubTab] = useState<'cards' | 'players'>('cards');
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [page, setPage] = useState(1);

  const filteredCards = useMemo(() => {
    return [...cards]
      .sort((a, b) => {
        const timeA = a.registeredAt || (a.createdAt ? new Date(a.createdAt).getTime() : 0);
        const timeB = b.registeredAt || (b.createdAt ? new Date(b.createdAt).getTime() : 0);
        return timeB - timeA;
      })
      .filter((c) => {
        const q = search.toLowerCase();
        const matchQ =
          c.id.toLowerCase().includes(q) ||
          (c.ownerName && c.ownerName.toLowerCase().includes(q)) ||
          c.userId.toLowerCase().includes(q) ||
          (c.gameCode && c.gameCode.toLowerCase().includes(q));

        if (!matchQ) return false;
        if (filterStatus === 'registered') return c.isRegistered && !c.isBlocked;
        if (filterStatus === 'unregistered') return !c.isRegistered && !c.isBlocked;
        if (filterStatus === 'blocked') return c.isBlocked;

        const cardTime = c.registeredAt || (c.createdAt ? new Date(c.createdAt).getTime() : 0);
        if (fromDate) {
          const start = new Date(fromDate).getTime();
          if (cardTime < start) return false;
        }
        if (toDate) {
          const end = new Date(toDate).getTime() + 86400000;
          if (cardTime >= end) return false;
        }

        return true;
      });
  }, [cards, search, filterStatus, fromDate, toDate]);

  const filteredPlayers = useMemo(() => {
    const q = search.toLowerCase().trim();
    if (!q) return players;
    return players.filter(
      (p) =>
        p.displayName.toLowerCase().includes(q) ||
        p.username.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
    );
  }, [players, search]);

  useEffect(() => {
    setPage(1);
  }, [subTab, search, filterStatus, fromDate, toDate]);

  const activeTotal = subTab === 'cards' ? filteredCards.length : filteredPlayers.length;
  const totalPages = Math.max(1, Math.ceil(activeTotal / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedCards = filteredCards.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const pagedPlayers = filteredPlayers.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <div className="space-y-4">
      {/* Subtab selection & Search bar */}
      <Card padding="sm" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-[#ededed] border border-[#e5e5e3]">
            <button
              type="button"
              onClick={() => setSubTab('cards')}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg font-display font-semibold text-xs transition-colors cursor-pointer ${
                subTab === 'cards'
                  ? 'bg-white text-[#171717] shadow-[var(--shadow-xs)]'
                  : 'text-[#525250] hover:text-[#171717]'
              }`}
            >
              All Cards Directory ({cards.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('players')}
              className={`min-h-[36px] px-3 py-1.5 rounded-lg font-display font-semibold text-xs transition-colors cursor-pointer ${
                subTab === 'players'
                  ? 'bg-white text-[#171717] shadow-[var(--shadow-xs)]'
                  : 'text-[#525250] hover:text-[#171717]'
              }`}
            >
              Players Directory ({players.length})
            </button>
          </div>

          <Button
            variant="outline"
            size="sm"
            onClick={onRefresh}
            leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
          >
            Refresh
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by card ID, game code, player name..."
            leftAddon={<Search className="w-3.5 h-3.5" />}
            containerClassName="w-full sm:flex-1 sm:min-w-[220px]"
          />

          {subTab === 'cards' && (
            <>
              <div className="w-full sm:w-44">
                <Select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  aria-label="Filter cards by status"
                >
                  <option value="all">All Statuses</option>
                  <option value="registered">Registered</option>
                  <option value="unregistered">Unregistered</option>
                  <option value="blocked">Blocked</option>
                </Select>
              </div>

              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <Input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  leftAddon={<span className="text-[11px] font-medium">From</span>}
                  containerClassName="w-full sm:w-40"
                />
                <Input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  leftAddon={<span className="text-[11px] font-medium">To</span>}
                  containerClassName="w-full sm:w-40"
                />
                {(fromDate || toDate) && (
                  <Button
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      setFromDate('');
                      setToDate('');
                    }}
                  >
                    Clear
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      </Card>

      {/* Cards Directory */}
      {subTab === 'cards' ? (
        <Card padding="none" className="overflow-hidden">
          <div className="hidden md:block">
            <Table className="border-0 rounded-none shadow-none">
              <TableHeader>
                <TableRow>
                  <TableHead>Card ID</TableHead>
                  <TableHead>Game Code</TableHead>
                  <TableHead>Owner</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Marked Cells</TableHead>
                  <TableHead>Created Date</TableHead>
                  <TableHead align="right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pagedCards.length === 0 ? (
                  <TableEmpty colSpan={7} title="No cards match current filter." />
                ) : (
                  pagedCards.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-mono font-bold text-[#171717]">
                        #{getDisplayCardNumber(c.id)}
                      </TableCell>
                      <TableCell className="font-mono font-semibold text-[#8a6e0b]">
                        {c.gameCode || '—'}
                      </TableCell>
                      <TableCell className="text-[#171717]">{c.ownerName || c.userId}</TableCell>
                      <TableCell>
                        {c.isBlocked ? (
                          <Badge variant="danger">Blocked</Badge>
                        ) : c.isRegistered ? (
                          <Badge variant="success">Registered</Badge>
                        ) : (
                          <Badge variant="neutral">Unregistered</Badge>
                        )}
                      </TableCell>
                      <TableCell className="font-mono tabular-nums text-[#525250]">
                        {c.markedCount ?? 0} / 25 ({c.markedPercentage ?? 0}%)
                      </TableCell>
                      <TableCell className="font-mono tabular-nums text-[#737370]">
                        {c.cardDateString}
                      </TableCell>
                      <TableCell align="right">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          <Button
                            variant="outline"
                            size="xs"
                            onClick={() => onInspectCard(c)}
                            leftIcon={<Eye className="w-3.5 h-3.5" />}
                          >
                            Inspect
                          </Button>
                          {c.isBlocked ? (
                            <Button
                              variant="success"
                              size="xs"
                              onClick={() => onUnblockCard(c.id)}
                            >
                              Unblock
                            </Button>
                          ) : (
                            <Button
                              variant="danger"
                              size="xs"
                              onClick={() => onBlockCard(c.id)}
                            >
                              Block
                            </Button>
                          )}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <div className="md:hidden divide-y divide-[#e5e5e3]">
            {pagedCards.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#737370]">
                No cards match current filter.
              </div>
            ) : (
              pagedCards.map((c) => (
                <div key={c.id} className="p-4 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono font-bold text-[#171717]">
                        #{getDisplayCardNumber(c.id)} ·{' '}
                        <span className="text-[#8a6e0b]">{c.gameCode || '—'}</span>
                      </div>
                      <div className="text-[#525250] mt-0.5">{c.ownerName || c.userId}</div>
                    </div>
                    {c.isBlocked ? (
                      <Badge variant="danger">Blocked</Badge>
                    ) : c.isRegistered ? (
                      <Badge variant="success">Registered</Badge>
                    ) : (
                      <Badge variant="neutral">Unregistered</Badge>
                    )}
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#737370]">
                    <span>
                      Marked: {c.markedCount ?? 0}/25 ({c.markedPercentage ?? 0}%)
                    </span>
                    <span>{c.cardDateString}</span>
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => onInspectCard(c)}
                      leftIcon={<Eye className="w-3.5 h-3.5" />}
                    >
                      Inspect
                    </Button>
                    {c.isBlocked ? (
                      <Button variant="success" size="xs" onClick={() => onUnblockCard(c.id)}>
                        Unblock
                      </Button>
                    ) : (
                      <Button variant="danger" size="xs" onClick={() => onBlockCard(c.id)}>
                        Block
                      </Button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>

          {totalPages > 1 && (
            <div className="px-4 py-3 border-t border-[#e5e5e3] bg-[#fafafa] flex items-center justify-between gap-2 text-xs">
              <span className="text-[#737370] font-mono tabular-nums">
                Page {safePage} of {totalPages} · {activeTotal} total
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
        </Card>
      ) : (
        /* Players Directory */
        <Card padding="none" className="overflow-hidden">
          <div className="hidden md:block">
            <Table className="border-0 rounded-none shadow-none">
              <TableHeader>
                <TableRow>
                  <TableHead>Display Name</TableHead>
                  <TableHead>Username / ID</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Active Cards</TableHead>
                  <TableHead>Bingos Won</TableHead>
                  <TableHead align="right">Balance</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pagedPlayers.length === 0 ? (
                  <TableEmpty colSpan={6} title="No players match current search." />
                ) : (
                  pagedPlayers.map((p) => (
                    <TableRow key={p.id}>
                      <TableCell className="font-display font-bold text-[#171717]">
                        {p.displayName}
                      </TableCell>
                      <TableCell className="font-mono text-[#737370]">{p.username}</TableCell>
                      <TableCell>
                        <Badge
                          variant={
                            p.role === 'admin'
                              ? 'secondary'
                              : p.role === 'host'
                              ? 'warning'
                              : 'primary'
                          }
                          className="uppercase"
                        >
                          {p.role}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono tabular-nums text-[#525250]">
                        {p.registeredCardsCount ?? 0} registered
                      </TableCell>
                      <TableCell className="font-mono tabular-nums font-bold text-[#8a6e0b]">
                        {p.stats?.bingosWon ?? 0}
                      </TableCell>
                      <TableCell align="right" className="font-mono tabular-nums font-bold text-[#171717]">
                        {(p.balance ?? 0).toFixed(2)} ETB
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>

          <div className="md:hidden divide-y divide-[#e5e5e3]">
            {pagedPlayers.length === 0 ? (
              <div className="p-8 text-center text-xs text-[#737370]">
                No players match current search.
              </div>
            ) : (
              pagedPlayers.map((p) => (
                <div key={p.id} className="p-4 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-display font-bold text-[#171717]">{p.displayName}</div>
                      <div className="font-mono text-[11px] text-[#737370]">@{p.username}</div>
                    </div>
                    <Badge
                      variant={
                        p.role === 'admin'
                          ? 'secondary'
                          : p.role === 'host'
                          ? 'warning'
                          : 'primary'
                      }
                      className="uppercase"
                    >
                      {p.role}
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#525250]">
                    <span>
                      {p.registeredCardsCount ?? 0} cards · {p.stats?.bingosWon ?? 0} wins
                    </span>
                    <strong className="text-[#171717]">{(p.balance ?? 0).toFixed(2)} ETB</strong>
                  </div>
                </div>
              ))
            )}
          </div>

          {totalPages > 1 && (
            <div className="px-4 py-3 border-t border-[#e5e5e3] bg-[#fafafa] flex items-center justify-between gap-2 text-xs">
              <span className="text-[#737370] font-mono tabular-nums">
                Page {safePage} of {totalPages} · {activeTotal} total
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
        </Card>
      )}
    </div>
  );
}
