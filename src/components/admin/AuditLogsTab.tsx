import React, { useState, useMemo, useEffect } from 'react';
import { FileText, Search, ChevronLeft, ChevronRight } from 'lucide-react';
import { AuditLogEntry } from '../../types/bingo';
import {
  Badge,
  Button,
  Card,
  Input,
  Select,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableEmpty,
  TableHead,
  TableHeader,
  TableRow,
} from '../ui';
import type { BadgeRole } from '../../design-system/tokens';

interface AuditLogsTabProps {
  logs: AuditLogEntry[];
}

const PAGE_SIZE = 25;

const ROLE_BADGE_VARIANT: Record<string, BadgeRole> = {
  admin: 'danger',
  host: 'primary',
  system: 'secondary',
  player: 'neutral',
};

export function AuditLogsTab({ logs }: AuditLogsTabProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterRole, setFilterRole] = useState<string>('all');
  const [page, setPage] = useState(1);

  const filteredLogs = useMemo(() => {
    const query = searchTerm.toLowerCase().trim();
    return logs.filter((log) => {
      const matchesSearch =
        !query ||
        log.action.toLowerCase().includes(query) ||
        log.details.toLowerCase().includes(query) ||
        log.actorName.toLowerCase().includes(query) ||
        log.entityType.toLowerCase().includes(query);
      const matchesRole = filterRole === 'all' || log.actorRole === filterRole;
      return matchesSearch && matchesRole;
    });
  }, [logs, searchTerm, filterRole]);

  useEffect(() => {
    setPage(1);
  }, [searchTerm, filterRole]);

  const totalPages = Math.max(1, Math.ceil(filteredLogs.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedLogs = filteredLogs.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  return (
    <div className="space-y-4">
      <Card padding="md">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#171717]">
              Security &amp; Operational Audit Logs
            </h2>
            <p className="text-xs text-[#737370] mt-0.5">
              Immutable trail of game events, card changes, and host administrative actions
            </p>
          </div>
          <Badge variant="neutral" size="md">
            {logs.length} Total Events
          </Badge>
        </div>
      </Card>

      <Card padding="md" className="space-y-4">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <Input
            type="text"
            placeholder="Search logs by action, actor, or details..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            leftAddon={<Search className="w-4 h-4" />}
            containerClassName="flex-1"
          />
          <div className="w-full sm:w-44">
            <Select
              value={filterRole}
              onChange={(e) => setFilterRole(e.target.value)}
              aria-label="Filter logs by actor role"
            >
              <option value="all">All Roles</option>
              <option value="admin">Admin</option>
              <option value="host">Host</option>
              <option value="system">System</option>
              <option value="player">Player</option>
            </Select>
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <div className="text-center py-10 bg-[#fafafa] rounded-xl border border-dashed border-[#d1d1ce] space-y-2">
            <FileText className="w-9 h-9 text-[#a3a3a0] mx-auto" />
            <p className="font-display text-sm font-semibold text-[#171717]">
              No matching log entries
            </p>
            <p className="text-xs text-[#737370]">
              Adjust your search terms or role filter to view audit records.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Desktop Table */}
            <TableContainer className="hidden md:block">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Timestamp</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Action</TableHead>
                    <TableHead>Entity</TableHead>
                    <TableHead>Details</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pagedLogs.length === 0 ? (
                    <TableEmpty colSpan={5} title="No matching log entries" />
                  ) : (
                    pagedLogs.map((log) => (
                      <TableRow key={log.id}>
                        <TableCell tabular className="whitespace-nowrap text-[#737370] text-xs">
                          {new Date(log.timestamp).toLocaleTimeString()}
                        </TableCell>
                        <TableCell>
                          <div className="flex items-center gap-2">
                            <span className="font-display font-semibold text-xs text-[#171717]">
                              {log.actorName}
                            </span>
                            <Badge
                              variant={ROLE_BADGE_VARIANT[log.actorRole] || 'neutral'}
                              size="sm"
                              className="uppercase"
                            >
                              {log.actorRole}
                            </Badge>
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-xs font-semibold text-[#171717]">
                          {log.action}
                        </TableCell>
                        <TableCell className="font-mono text-xs uppercase text-[#525250]">
                          {log.entityType}
                        </TableCell>
                        <TableCell className="text-xs text-[#525250] max-w-md truncate" title={log.details}>
                          {log.details}
                        </TableCell>
                      </TableRow>
                    ))
                  )}
                </TableBody>
              </Table>
            </TableContainer>

            {/* Mobile Cards */}
            <div className="md:hidden divide-y divide-[#e5e5e3] rounded-xl border border-[#e5e5e3] bg-white overflow-hidden">
              {pagedLogs.map((log) => (
                <div key={log.id} className="p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-display font-bold text-[#171717] truncate">
                        {log.actorName}
                      </span>
                      <Badge
                        variant={ROLE_BADGE_VARIANT[log.actorRole] || 'neutral'}
                        size="sm"
                        className="uppercase"
                      >
                        {log.actorRole}
                      </Badge>
                    </div>
                    <span className="font-mono tabular-nums text-[11px] text-[#737370] shrink-0">
                      {new Date(log.timestamp).toLocaleTimeString()}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-mono text-[11px] text-[#8a6e0b] font-semibold">
                    <span>{log.action}</span>
                    <span className="text-[#d1d1ce]">·</span>
                    <span className="uppercase text-[#525250]">{log.entityType}</span>
                  </div>
                  <p className="text-[#525250] text-xs break-words">{log.details}</p>
                </div>
              ))}
            </div>

            {totalPages > 1 && (
              <div className="px-3 py-2.5 rounded-xl border border-[#e5e5e3] bg-[#fafafa] flex items-center justify-between gap-2 text-xs">
                <span className="text-[#737370] font-mono tabular-nums">
                  Page {safePage} of {totalPages} · {filteredLogs.length} events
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
