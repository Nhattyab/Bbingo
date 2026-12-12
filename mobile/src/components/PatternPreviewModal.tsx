import React from 'react';
import {
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CheckCircle2, Lightbulb, Star, Trophy, X, XCircle } from 'lucide-react-native';
import type { Winner, WinningPattern } from '../shared/types/bingo';
import { getDisplayCardNumber } from '../shared/utils/bingoRules';
import {
  BINGO_COLUMN_COLORS,
  getThemePalette,
  RADII,
  type ThemeMode,
} from '../theme/tokens';

const COLUMNS = ['B', 'I', 'N', 'G', 'O'] as const;

export function getPatternDescription(pattern: WinningPattern): string {
  switch (pattern) {
    case 'horizontal_line':
      return 'Cover all 5 numbers in any complete horizontal row across B-I-N-G-O. Center FREE square is included.';
    case 'vertical_line':
      return 'Cover all 5 numbers in any complete vertical column under B, I, N, G, or O. Center FREE square is included.';
    case 'diagonal_line':
      return 'Cover all numbers in a complete diagonal from corner to corner passing through center FREE.';
    case 'four_corners':
      return 'Cover all four outer corners of the card (top-left, top-right, bottom-left, bottom-right).';
    case 'blackout':
      return 'Full Card Blackout: Every single space across the entire 5x5 card must be called and marked.';
    case 'not_set':
    default:
      return 'The tournament host has not set the active winning pattern for this game session yet.';
  }
}

function isCorrectCell(pattern: WinningPattern, r: number, c: number): boolean {
  if (r === 2 && c === 2) return true;
  switch (pattern) {
    case 'horizontal_line':
      return r === 0;
    case 'vertical_line':
      return c === 0;
    case 'diagonal_line':
      return r === c;
    case 'four_corners':
      return (r === 0 || r === 4) && (c === 0 || c === 4);
    case 'blackout':
      return true;
    default:
      return r === 2;
  }
}

function isWrongCell(pattern: WinningPattern, r: number, c: number): boolean {
  if (r === 2 && c === 2) return true;
  switch (pattern) {
    case 'horizontal_line':
      // Incomplete row (missing column O)
      return r === 0 && c < 4;
    case 'vertical_line':
      // Incomplete column (missing bottom cell)
      return c === 0 && r < 4;
    case 'diagonal_line':
      // Broken diagonal / L-shape instead of true corner-to-corner diagonal
      return (r === 0 && c === 0) || (r === 1 && c === 1) || (r === 3 && c === 2) || (r === 4 && c === 3);
    case 'four_corners':
      // Only 3 corners marked
      return (r === 0 && c === 0) || (r === 0 && c === 4) || (r === 4 && c === 0);
    case 'blackout':
      // Missing bottom-right square
      return !(r === 4 && c === 4);
    default:
      return (r === 0 && c === 0) || (r === 1 && c === 3);
  }
}

const PatternDiagramCard: React.FC<{
  kind: 'correct' | 'wrong';
  pattern: WinningPattern;
  themeMode: ThemeMode;
}> = ({ kind, pattern, themeMode }) => {
  const palette = getThemePalette(themeMode);
  const isCorrect = kind === 'correct';
  const borderColor = isCorrect ? palette.success : palette.danger;
  const fillColor = isCorrect ? palette.success : palette.danger;

  return (
    <View
      style={[
        styles.diagramCard,
        {
          backgroundColor: palette.surface,
          borderColor,
        },
      ]}
    >
      {/* Colorful B-I-N-G-O column header pills */}
      <View style={styles.bingoBar}>
        {COLUMNS.map((col) => (
          <View
            key={col}
            style={[styles.bingoBarCell, { backgroundColor: BINGO_COLUMN_COLORS[col] }]}
          >
            <Text style={styles.bingoBarLetter}>{col}</Text>
          </View>
        ))}
      </View>

      {/* 5x5 Circle Grid */}
      <View style={styles.circleGrid}>
        {Array.from({ length: 5 }).map((_, r) => (
          <View key={r} style={styles.circleRow}>
            {Array.from({ length: 5 }).map((__, c) => {
              const isFree = r === 2 && c === 2;
              const active = isCorrect
                ? isCorrectCell(pattern, r, c)
                : isWrongCell(pattern, r, c);

              if (isFree) {
                return (
                  <View
                    key={`${r}-${c}`}
                    style={[
                      styles.circleCell,
                      {
                        backgroundColor: palette.surfaceAlt,
                        borderColor: palette.borderStrong,
                      },
                    ]}
                  >
                    <Star size={16} color={palette.textSubtle} fill={palette.textSubtle} />
                  </View>
                );
              }

              return (
                <View
                  key={`${r}-${c}`}
                  style={[
                    styles.circleCell,
                    {
                      backgroundColor: active ? fillColor : palette.surface,
                      borderColor: active ? fillColor : palette.borderStrong,
                    },
                  ]}
                />
              );
            })}
          </View>
        ))}
      </View>

      <View style={styles.verdictRow}>
        {isCorrect ? (
          <CheckCircle2 size={16} color={palette.success} />
        ) : (
          <XCircle size={16} color={palette.danger} />
        )}
        <Text style={[styles.verdictLabel, { color: borderColor }]}>
          {isCorrect ? 'Correct' : 'Wrong'}
        </Text>
      </View>
    </View>
  );
};

export const PatternPreviewModal: React.FC<{
  visible: boolean;
  pattern: WinningPattern;
  ruleName: string;
  themeMode?: ThemeMode;
  onClose: () => void;
}> = ({ visible, pattern, ruleName, themeMode = 'light', onClose }) => {
  const palette = getThemePalette(themeMode);
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.sheetBackdrop, { backgroundColor: palette.backdrop }]}>
        <TouchableOpacity style={styles.backdropDismiss} activeOpacity={1} onPress={onClose} />
        <View
          style={[
            styles.sheetContainer,
            {
              backgroundColor: palette.surface,
              paddingBottom: Math.max(18, insets.bottom + 12),
            },
          ]}
        >
          <View style={[styles.dragHandle, { backgroundColor: palette.borderStrong }]} />

          {/* Header */}
          <View style={styles.sheetHeader}>
            <View style={[styles.iconTile, { backgroundColor: palette.royal }]}>
              <Lightbulb size={20} color="#FFFFFF" />
            </View>
            <View style={styles.headerTextWrap}>
              <Text style={[styles.sheetTitle, { color: palette.text }]}>Pattern hints</Text>
              <Text style={[styles.sheetSubtitle, { color: palette.textMuted }]}>
                Correct (green) and wrong (red) bingo patterns for "{ruleName}".
              </Text>
            </View>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.diagramsScroll}
          >
            <PatternDiagramCard kind="correct" pattern={pattern} themeMode={themeMode} />
            <PatternDiagramCard kind="wrong" pattern={pattern} themeMode={themeMode} />

            <View
              style={[
                styles.descBox,
                { backgroundColor: palette.violetTint, borderColor: palette.violetBorder },
              ]}
            >
              <Text style={[styles.descText, { color: palette.text }]}>
                {getPatternDescription(pattern)}
              </Text>
            </View>
          </ScrollView>

          <TouchableOpacity
            onPress={onClose}
            activeOpacity={0.85}
            style={[styles.closeFullBtn, { backgroundColor: palette.royal }]}
          >
            <Text style={styles.closeFullBtnText}>Close</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

export const WinnerInspectModal: React.FC<{
  winner: Winner | null;
  themeMode?: ThemeMode;
  onClose: () => void;
}> = ({ winner, themeMode = 'light', onClose }) => {
  const palette = getThemePalette(themeMode);
  const insets = useSafeAreaInsets();
  if (!winner) return null;
  const winCoordSet = new Set(
    (winner.winningCoordinates || []).map(([r, c]) => `${r}-${c}`)
  );
  const calledSet = new Set(winner.calledNumbersAtWin || []);

  return (
    <Modal visible={Boolean(winner)} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.sheetBackdrop, { backgroundColor: palette.backdrop }]}>
        <TouchableOpacity style={styles.backdropDismiss} activeOpacity={1} onPress={onClose} />
        <View
          style={[
            styles.sheetContainer,
            {
              backgroundColor: palette.surface,
              paddingBottom: Math.max(18, insets.bottom + 12),
            },
          ]}
        >
          <View style={[styles.dragHandle, { backgroundColor: palette.borderStrong }]} />

          <View style={styles.winnerHeader}>
            <View style={styles.headerLeft}>
              <View style={[styles.iconTileSmall, { backgroundColor: palette.tealTint }]}>
                <Trophy size={18} color={palette.tealDark} />
              </View>
              <View style={{ flexShrink: 1 }}>
                <Text style={[styles.sheetTitle, { color: palette.text }]} numberOfLines={1}>
                  {winner.displayName} · #{getDisplayCardNumber(winner.cardId)}
                </Text>
                <Text style={[styles.sheetSubtitle, { color: palette.tealDark }]}>
                  {winner.winningPattern} · +{winner.prizeAmount.toFixed(2)} ETB
                </Text>
              </View>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={[styles.roundCloseBtn, { backgroundColor: palette.surfaceAlt }]}
            >
              <X size={18} color={palette.textMuted} />
            </TouchableOpacity>
          </View>

          {winner.cardMatrix ? (
            <View style={styles.matrixWrap}>
              <View style={styles.matrixRow}>
                {COLUMNS.map((col) => (
                  <View
                    key={col}
                    style={[
                      styles.winHeaderCell,
                      { backgroundColor: BINGO_COLUMN_COLORS[col] },
                    ]}
                  >
                    <Text style={styles.winHeaderText}>{col}</Text>
                  </View>
                ))}
              </View>
              {winner.cardMatrix.map((rowArr, r) => (
                <View key={r} style={styles.matrixRow}>
                  {rowArr.map((val, c) => {
                    const isFree = r === 2 && c === 2;
                    const isWinCell = winCoordSet.has(`${r}-${c}`);
                    const isCalled = typeof val === 'number' && calledSet.has(val);
                    return (
                      <View
                        key={`${r}-${c}`}
                        style={[
                          styles.winCell,
                          {
                            backgroundColor: isFree
                              ? palette.royal
                              : isWinCell
                              ? palette.violet
                              : isCalled
                              ? palette.tealTint
                              : palette.surfaceAlt,
                            borderColor: isFree
                              ? palette.royal
                              : isWinCell
                              ? palette.violetDark
                              : isCalled
                              ? palette.teal
                              : palette.border,
                          },
                        ]}
                      >
                        {isFree ? (
                          <Star size={14} color="#FFFFFF" fill="#FFFFFF" />
                        ) : (
                          <Text
                            style={[
                              styles.winCellText,
                              {
                                color: isWinCell ? '#FFFFFF' : palette.text,
                              },
                            ]}
                          >
                            {String(val)}
                          </Text>
                        )}
                      </View>
                    );
                  })}
                </View>
              ))}
            </View>
          ) : (
            <View
              style={[
                styles.descBox,
                { backgroundColor: palette.blueTint, borderColor: palette.blueBorder },
              ]}
            >
              <Text style={[styles.descText, { color: palette.text }]}>
                Card matrix snapshot verified on server for Card #{getDisplayCardNumber(winner.cardId)}.
              </Text>
            </View>
          )}

          <TouchableOpacity
            onPress={onClose}
            activeOpacity={0.85}
            style={[styles.closeFullBtn, { backgroundColor: palette.navy }]}
          >
            <Text style={styles.closeFullBtnText}>Close</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  sheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdropDismiss: {
    flex: 1,
  },
  sheetContainer: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 18,
    paddingTop: 10,
    maxHeight: '88%',
    gap: 14,
  },
  dragHandle: {
    width: 42,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: 4,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconTile: {
    width: 44,
    height: 44,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconTileSmall: {
    width: 38,
    height: 38,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextWrap: {
    flex: 1,
    gap: 2,
  },
  sheetTitle: {
    fontSize: 18,
    fontWeight: '900',
  },
  sheetSubtitle: {
    fontSize: 12.5,
    lineHeight: 17,
    fontWeight: '600',
  },
  diagramsScroll: {
    gap: 12,
    paddingBottom: 4,
  },
  diagramCard: {
    borderRadius: RADII.xl,
    borderWidth: 1.5,
    padding: 14,
    gap: 10,
  },
  bingoBar: {
    flexDirection: 'row',
    gap: 8,
  },
  bingoBarCell: {
    flex: 1,
    borderRadius: 8,
    paddingVertical: 6,
    alignItems: 'center',
  },
  bingoBarLetter: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 14,
  },
  circleGrid: {
    gap: 8,
  },
  circleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  circleCell: {
    flex: 1,
    aspectRatio: 1,
    maxHeight: 46,
    borderRadius: RADII.full,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  verdictRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingTop: 2,
  },
  verdictLabel: {
    fontSize: 14,
    fontWeight: '900',
  },
  descBox: {
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: 12,
  },
  descText: {
    fontSize: 12.5,
    lineHeight: 18,
    fontWeight: '600',
  },
  closeFullBtn: {
    minHeight: 48,
    borderRadius: RADII.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeFullBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  winnerHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  roundCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  matrixWrap: {
    gap: 6,
  },
  matrixRow: {
    flexDirection: 'row',
    gap: 6,
  },
  winHeaderCell: {
    flex: 1,
    paddingVertical: 6,
    borderRadius: RADII.full,
    alignItems: 'center',
  },
  winHeaderText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 13,
  },
  winCell: {
    flex: 1,
    height: 40,
    borderRadius: RADII.md,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  winCellText: {
    fontSize: 13,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
  },
});
