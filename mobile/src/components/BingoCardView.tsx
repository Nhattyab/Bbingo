import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { CheckCircle2, Lock, Sparkles, Trash2 } from 'lucide-react-native';
import type { BingoCard } from '../shared/types/bingo';
import { getDisplayCardNumber } from '../shared/utils/bingoRules';
import { BINGO_COLUMN_COLORS, COLORS, RADII } from '../theme/tokens';
import { Badge } from './Badge';

const COLUMNS = ['B', 'I', 'N', 'G', 'O'] as const;

interface BingoCardViewProps {
  card: BingoCard;
  calledSet: Set<number>;
  compact?: boolean;
  canRegister: boolean;
  canClaim: boolean;
  canDelete: boolean;
  busyAction?: boolean;
  onToggleCell: (cardId: string, row: number, col: number) => void;
  onRegister: (cardId: string) => void;
  onDelete: (cardId: string) => void;
  onClaim: (cardId: string) => void;
}

export const BingoCardView: React.FC<BingoCardViewProps> = React.memo(
  ({
    card,
    calledSet,
    compact = false,
    canRegister,
    canClaim,
    canDelete,
    busyAction = false,
    onToggleCell,
    onRegister,
    onDelete,
    onClaim,
  }) => {
    const displayId = getDisplayCardNumber(card.id);
    const markedCount = card.marked.reduce(
      (sum, row) => sum + row.filter(Boolean).length,
      0
    );

    return (
      <View
        style={[
          styles.card,
          card.isBlocked && styles.cardBlocked,
          compact && styles.cardCompact,
        ]}
      >
        {/* Top Header */}
        <View style={styles.headerRow}>
          <View style={styles.titleRow}>
            <Text style={styles.cardTitle}>#{displayId}</Text>
            {card.isBlocked ? (
              <Badge label="Blocked" tone="danger" />
            ) : card.isRegistered ? (
              <Badge label="Registered" tone="success" />
            ) : (
              <Badge label="Unregistered" tone="warning" />
            )}
          </View>

          <View style={styles.headerActions}>
            <Text style={styles.markedCounter}>{markedCount}/25</Text>
            {canDelete && (
              <TouchableOpacity
                onPress={() => onDelete(card.id)}
                disabled={busyAction}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                style={styles.deleteBtn}
                accessibilityLabel={`Delete card ${displayId}`}
              >
                <Trash2 size={14} color={COLORS.danger} />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {card.isBlocked && card.blockReason ? (
          <View style={styles.blockedNotice}>
            <Lock size={12} color={COLORS.danger} />
            <Text style={styles.blockedNoticeText} numberOfLines={2}>
              {card.blockReason}
            </Text>
          </View>
        ) : null}

        {/* B-I-N-G-O Header Row */}
        <View style={styles.gridHeader}>
          {COLUMNS.map((letter) => (
            <View
              key={letter}
              style={[
                styles.gridHeaderCell,
                { backgroundColor: BINGO_COLUMN_COLORS[letter] },
              ]}
            >
              <Text style={[styles.gridHeaderText, compact && styles.gridHeaderTextCompact]}>
                {letter}
              </Text>
            </View>
          ))}
        </View>

        {/* 5x5 Matrix */}
        <View style={styles.matrix}>
          {card.matrix.map((rowArr, r) => (
            <View key={r} style={styles.matrixRow}>
              {rowArr.map((val, c) => {
                const isFree = r === 2 && c === 2;
                const isMarked = Boolean(card.marked?.[r]?.[c]);
                const isCalled = typeof val === 'number' && calledSet.has(val);

                return (
                  <TouchableOpacity
                    key={`${r}-${c}`}
                    activeOpacity={0.7}
                    disabled={isFree || card.isBlocked}
                    onPress={() => onToggleCell(card.id, r, c)}
                    style={[
                      styles.cell,
                      compact && styles.cellCompact,
                      isCalled && !isMarked && styles.cellCalledHint,
                      isMarked && !isFree && styles.cellMarked,
                      isFree && styles.cellFree,
                    ]}
                    accessibilityLabel={
                      isFree ? 'Free square' : `${COLUMNS[c]} ${val} ${isMarked ? 'marked' : ''}`
                    }
                  >
                    <Text
                      style={[
                        styles.cellText,
                        compact && styles.cellTextCompact,
                        isMarked && styles.cellTextMarked,
                        isFree && styles.cellTextFree,
                      ]}
                    >
                      {isFree ? 'FREE' : String(val)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
        </View>

        {/* Card Footer Actions */}
        {!card.isBlocked && (
          <View style={styles.footerRow}>
            {!card.isRegistered ? (
              <TouchableOpacity
                onPress={() => onRegister(card.id)}
                disabled={!canRegister || busyAction}
                style={[
                  styles.actionBtn,
                  styles.registerBtn,
                  (!canRegister || busyAction) && styles.actionBtnDisabled,
                ]}
              >
                {busyAction ? (
                  <ActivityIndicator size="small" color={COLORS.white} />
                ) : (
                  <>
                    <CheckCircle2 size={14} color={COLORS.white} />
                    <Text style={styles.actionBtnText}>
                      {canRegister ? 'Register Card' : 'Registration Closed'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                onPress={() => onClaim(card.id)}
                disabled={!canClaim || busyAction}
                style={[
                  styles.actionBtn,
                  styles.claimBtn,
                  (!canClaim || busyAction) && styles.actionBtnDisabled,
                ]}
              >
                {busyAction ? (
                  <ActivityIndicator size="small" color={COLORS.white} />
                ) : (
                  <>
                    <Sparkles size={14} color={COLORS.white} />
                    <Text style={styles.actionBtnText}>
                      {canClaim ? 'CLAIM BINGO!' : 'Registered'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>
    );
  }
);

const styles = StyleSheet.create({
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.lg,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 12,
    gap: 8,
  },
  cardCompact: {
    padding: 8,
    gap: 6,
  },
  cardBlocked: {
    borderColor: COLORS.dangerBorder,
    backgroundColor: '#FFFDFD',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    flexShrink: 1,
  },
  cardTitle: {
    fontSize: 15,
    fontWeight: '800',
    color: COLORS.navy,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  markedCounter: {
    fontSize: 11,
    fontWeight: '700',
    color: COLORS.textSubtle,
  },
  deleteBtn: {
    padding: 4,
    borderRadius: RADII.sm,
    backgroundColor: COLORS.dangerTint,
  },
  blockedNotice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.dangerTint,
    borderColor: COLORS.dangerBorder,
    borderWidth: 1,
    borderRadius: RADII.sm,
    paddingHorizontal: 8,
    paddingVertical: 5,
  },
  blockedNoticeText: {
    flex: 1,
    fontSize: 11,
    color: COLORS.danger,
    fontWeight: '600',
  },
  gridHeader: {
    flexDirection: 'row',
    gap: 4,
  },
  gridHeaderCell: {
    flex: 1,
    borderRadius: 6,
    paddingVertical: 5,
    alignItems: 'center',
  },
  gridHeaderText: {
    color: COLORS.white,
    fontWeight: '800',
    fontSize: 13,
  },
  gridHeaderTextCompact: {
    fontSize: 11,
  },
  matrix: {
    gap: 4,
  },
  matrixRow: {
    flexDirection: 'row',
    gap: 4,
  },
  cell: {
    flex: 1,
    minHeight: 42,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellCompact: {
    minHeight: 34,
    borderRadius: 6,
  },
  cellCalledHint: {
    borderColor: COLORS.teal,
    backgroundColor: COLORS.tealTint,
  },
  cellMarked: {
    backgroundColor: COLORS.violet,
    borderColor: COLORS.violet,
  },
  cellFree: {
    backgroundColor: COLORS.teal,
    borderColor: COLORS.tealDark,
  },
  cellText: {
    fontSize: 14,
    fontWeight: '700',
    color: COLORS.text,
  },
  cellTextCompact: {
    fontSize: 11,
  },
  cellTextMarked: {
    color: COLORS.white,
  },
  cellTextFree: {
    color: COLORS.white,
    fontSize: 10,
    fontWeight: '800',
  },
  footerRow: {
    marginTop: 2,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: RADII.md,
  },
  registerBtn: {
    backgroundColor: COLORS.navy,
  },
  claimBtn: {
    backgroundColor: COLORS.tealDark,
  },
  actionBtnDisabled: {
    backgroundColor: COLORS.borderStrong,
  },
  actionBtnText: {
    color: COLORS.white,
    fontSize: 12,
    fontWeight: '800',
  },
});
