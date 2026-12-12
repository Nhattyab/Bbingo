import React from 'react';
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Check, Lock, Sparkles, Star, X } from 'lucide-react-native';
import type { BingoCard } from '../shared/types/bingo';
import { getDisplayCardNumber } from '../shared/utils/bingoRules';
import {
  BINGO_COLUMN_COLORS,
  getThemePalette,
  RADII,
  SHADOWS,
  type ThemeMode,
} from '../theme/tokens';

const COLUMNS = ['B', 'I', 'N', 'G', 'O'] as const;

interface BingoCardViewProps {
  card: BingoCard;
  calledSet: Set<number>;
  columnsCount?: 2 | 3 | 4;
  cardWidth?: number;
  themeMode?: ThemeMode;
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
    columnsCount = 2,
    cardWidth,
    themeMode = 'light',
    canRegister,
    canClaim,
    canDelete,
    busyAction = false,
    onToggleCell,
    onRegister,
    onDelete,
    onClaim,
  }) => {
    const palette = getThemePalette(themeMode);
    const displayId = getDisplayCardNumber(card.id);
    const isUltraCompact = columnsCount >= 4;
    const isCompact = columnsCount >= 3;

    // Derive crisp responsive cell height from cardWidth when available
    const innerPad = isUltraCompact ? 6 : isCompact ? 7 : 10;
    const cellGap = isUltraCompact ? 2.5 : isCompact ? 3 : 4;
    const computedCellSize = cardWidth
      ? Math.max(20, Math.floor((cardWidth - innerPad * 2 - cellGap * 4) / 5))
      : isUltraCompact
      ? 24
      : isCompact
      ? 28
      : 36;
    const numFontSize =
      computedCellSize <= 22 ? 9.5 : computedCellSize <= 27 ? 10.5 : computedCellSize <= 33 ? 12 : 13.5;
    const headerFontSize = isUltraCompact ? 9 : isCompact ? 10 : 11.5;
    const starSize = Math.max(10, Math.min(16, Math.floor(computedCellSize * 0.48)));

    const renderActionButton = () => {
      if (card.isBlocked) {
        return (
          <View
            style={[
              styles.actionPill,
              {
                backgroundColor: palette.dangerTint,
                borderColor: palette.dangerBorder,
                borderWidth: 1,
                paddingVertical: isCompact ? 5 : 6,
              },
            ]}
          >
            <Lock size={11} color={palette.danger} />
            <Text
              style={[
                styles.actionPillText,
                { color: palette.danger, fontSize: isUltraCompact ? 9.5 : 11 },
              ]}
              numberOfLines={1}
            >
              Blocked
            </Text>
          </View>
        );
      }

      if (!card.isRegistered) {
        const disabled = !canRegister || busyAction;
        return (
          <TouchableOpacity
            onPress={() => onRegister(card.id)}
            disabled={disabled}
            activeOpacity={0.8}
            style={[
              styles.actionPill,
              {
                backgroundColor: disabled ? palette.borderStrong : palette.royal,
                paddingVertical: isCompact ? 5 : 7,
              },
            ]}
          >
            {busyAction ? (
              <ActivityIndicator size="small" color={palette.white} />
            ) : (
              <Text
                style={[
                  styles.actionPillText,
                  {
                    color: palette.white,
                    fontSize: isUltraCompact ? 9.5 : isCompact ? 10.5 : 11.5,
                  },
                ]}
                numberOfLines={1}
              >
                {canRegister ? 'Register Card' : 'Reg. Closed'}
              </Text>
            )}
          </TouchableOpacity>
        );
      }

      // Registered card: show Claim button when game is claimable, otherwise crisp Registered pill
      if (canClaim) {
        return (
          <TouchableOpacity
            onPress={() => onClaim(card.id)}
            disabled={busyAction}
            activeOpacity={0.8}
            style={[
              styles.actionPill,
              {
                backgroundColor: palette.tealDark,
                paddingVertical: isCompact ? 5 : 7,
              },
            ]}
          >
            {busyAction ? (
              <ActivityIndicator size="small" color={palette.white} />
            ) : (
              <>
                <Sparkles size={isCompact ? 10 : 12} color={palette.white} />
                <Text
                  style={[
                    styles.actionPillText,
                    {
                      color: palette.white,
                      fontSize: isUltraCompact ? 9.5 : isCompact ? 10.5 : 11.5,
                    },
                  ]}
                  numberOfLines={1}
                >
                  CLAIM BINGO!
                </Text>
              </>
            )}
          </TouchableOpacity>
        );
      }

      return (
        <View
          style={[
            styles.actionPill,
            {
              backgroundColor: palette.successTint,
              borderColor: palette.successBorder,
              borderWidth: 1,
              paddingVertical: isCompact ? 4.5 : 6,
            },
          ]}
        >
          <Check size={isCompact ? 10 : 12} color={palette.success} />
          <Text
            style={[
              styles.actionPillText,
              {
                color: palette.success,
                fontSize: isUltraCompact ? 9.5 : isCompact ? 10.5 : 11.5,
              },
            ]}
            numberOfLines={1}
          >
            Registered
          </Text>
        </View>
      );
    };

    return (
      <View
        style={[
          styles.card,
          SHADOWS.card,
          {
            backgroundColor: palette.surface,
            borderColor: card.isBlocked
              ? palette.dangerBorder
              : card.isRegistered
              ? palette.tealBorder
              : palette.border,
            padding: innerPad,
            gap: isCompact ? 5 : 6,
          },
        ]}
      >
        {/* Card Number & Delete Header */}
        <View style={styles.headerRow}>
          <View style={styles.idRow}>
            <Text style={[styles.hashSign, { color: palette.royal, fontSize: isCompact ? 11 : 12 }]}>
              #
            </Text>
            <Text
              style={[
                styles.cardTitle,
                { color: palette.text, fontSize: isUltraCompact ? 11 : isCompact ? 12 : 13.5 },
              ]}
              numberOfLines={1}
            >
              {displayId}
            </Text>
          </View>

          {canDelete ? (
            <TouchableOpacity
              onPress={() => onDelete(card.id)}
              disabled={busyAction}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              style={styles.deleteBtn}
              accessibilityLabel={`Delete card ${displayId}`}
            >
              <X size={isCompact ? 13 : 15} color={palette.textSubtle} />
            </TouchableOpacity>
          ) : (
            <View style={{ width: 14 }} />
          )}
        </View>

        {/* Primary Action Pill */}
        {renderActionButton()}

        {/* Colorful B-I-N-G-O Header Pills */}
        <View style={[styles.gridHeader, { gap: cellGap }]}>
          {COLUMNS.map((letter) => (
            <View
              key={letter}
              style={[
                styles.gridHeaderCell,
                {
                  backgroundColor: BINGO_COLUMN_COLORS[letter],
                  paddingVertical: isUltraCompact ? 3 : isCompact ? 3.5 : 4.5,
                },
              ]}
            >
              <Text style={[styles.gridHeaderText, { fontSize: headerFontSize }]}>{letter}</Text>
            </View>
          ))}
        </View>

        {/* 5x5 Number Grid */}
        <View style={{ gap: cellGap }}>
          {card.matrix.map((rowArr, r) => (
            <View key={r} style={[styles.matrixRow, { gap: cellGap }]}>
              {rowArr.map((val, c) => {
                const isFree = r === 2 && c === 2;
                const isMarked = Boolean(card.marked?.[r]?.[c]);
                const isCalled = typeof val === 'number' && calledSet.has(val);

                if (isFree) {
                  const circleDia = Math.max(18, computedCellSize - 4);
                  return (
                    <View
                      key={`${r}-${c}`}
                      style={[
                        styles.cell,
                        {
                          height: computedCellSize,
                          backgroundColor: 'transparent',
                          borderWidth: 0,
                        },
                      ]}
                      accessibilityLabel="Free center space"
                    >
                      <View
                        style={[
                          styles.freeStarCircle,
                          {
                            width: circleDia,
                            height: circleDia,
                            borderRadius: circleDia / 2,
                            backgroundColor: palette.royal,
                          },
                        ]}
                      >
                        <Star size={starSize} color="#FFFFFF" fill="#FFFFFF" />
                      </View>
                    </View>
                  );
                }

                return (
                  <TouchableOpacity
                    key={`${r}-${c}`}
                    activeOpacity={0.72}
                    disabled={card.isBlocked}
                    onPress={() => onToggleCell(card.id, r, c)}
                    style={[
                      styles.cell,
                      {
                        height: computedCellSize,
                        backgroundColor: isMarked
                          ? palette.violet
                          : isCalled
                          ? palette.tealTint
                          : palette.surfaceAlt,
                        borderColor: isMarked
                          ? palette.violetDark
                          : isCalled
                          ? palette.teal
                          : themeMode === 'dark'
                          ? palette.border
                          : 'transparent',
                        borderWidth: isMarked || isCalled ? 1 : themeMode === 'dark' ? 1 : 0,
                      },
                    ]}
                    accessibilityLabel={`${COLUMNS[c]} ${val} ${isMarked ? 'marked' : ''}`}
                  >
                    <Text
                      numberOfLines={1}
                      adjustsFontSizeToFit
                      style={[
                        styles.cellText,
                        {
                          fontSize: numFontSize,
                          color: isMarked
                            ? '#FFFFFF'
                            : isCalled
                            ? palette.tealDark
                            : palette.text,
                        },
                      ]}
                    >
                      {String(val)}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          ))}
        </View>

        {card.isBlocked && card.blockReason ? (
          <Text style={[styles.blockedText, { color: palette.danger }]} numberOfLines={2}>
            {card.blockReason}
          </Text>
        ) : null}
      </View>
    );
  }
);

const styles = StyleSheet.create({
  card: {
    borderRadius: RADII.lg,
    borderWidth: 1,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
  },
  idRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    flexShrink: 1,
  },
  hashSign: {
    fontWeight: '800',
  },
  cardTitle: {
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  deleteBtn: {
    padding: 2,
  },
  actionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
    borderRadius: RADII.full,
    paddingHorizontal: 8,
  },
  actionPillText: {
    fontWeight: '800',
  },
  gridHeader: {
    flexDirection: 'row',
  },
  gridHeaderCell: {
    flex: 1,
    borderRadius: RADII.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gridHeaderText: {
    color: '#FFFFFF',
    fontWeight: '900',
  },
  matrixRow: {
    flexDirection: 'row',
  },
  cell: {
    flex: 1,
    borderRadius: RADII.sm,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 1,
  },
  freeStarCircle: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  cellText: {
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
  blockedText: {
    fontSize: 10,
    fontWeight: '600',
    textAlign: 'center',
  },
});
