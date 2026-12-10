import React from 'react';
import { Modal, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Sparkles, Trophy, X } from 'lucide-react-native';
import type { Winner, WinningPattern } from '../shared/types/bingo';
import { getDisplayCardNumber } from '../shared/utils/bingoRules';
import { BINGO_COLUMN_COLORS, COLORS, RADII } from '../theme/tokens';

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

export const PatternPreviewModal: React.FC<{
  visible: boolean;
  pattern: WinningPattern;
  ruleName: string;
  onClose: () => void;
}> = ({ visible, pattern, ruleName, onClose }) => {
  const isCellHighlighted = (r: number, c: number): boolean => {
    if (r === 2 && c === 2) return true;
    switch (pattern) {
      case 'horizontal_line':
        return r === 0;
      case 'vertical_line':
        return c === 0;
      case 'diagonal_line':
        return r === c || r + c === 4;
      case 'four_corners':
        return (r === 0 || r === 4) && (c === 0 || c === 4);
      case 'blackout':
        return true;
      default:
        return false;
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Sparkles size={18} color={COLORS.violet} />
              <View>
                <Text style={styles.title}>Winning Pattern</Text>
                <Text style={styles.subtitle}>{ruleName}</Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={18} color={COLORS.textMuted} />
            </TouchableOpacity>
          </View>

          <View style={styles.diagramBox}>
            <View style={styles.diagramHeader}>
              {COLUMNS.map((col) => (
                <Text key={col} style={styles.diagramColLabel}>
                  {col}
                </Text>
              ))}
            </View>
            {Array.from({ length: 5 }).map((_, r) => (
              <View key={r} style={styles.diagramRow}>
                {Array.from({ length: 5 }).map((__, c) => {
                  const isFree = r === 2 && c === 2;
                  const hi = isCellHighlighted(r, c);
                  return (
                    <View
                      key={`${r}-${c}`}
                      style={[
                        styles.diagramCell,
                        hi && styles.diagramCellHighlight,
                        isFree && styles.diagramCellFree,
                      ]}
                    >
                      <Text style={styles.diagramCellText}>
                        {isFree ? '★' : hi ? '●' : '·'}
                      </Text>
                    </View>
                  );
                })}
              </View>
            ))}
          </View>

          <View style={styles.descBox}>
            <Text style={styles.descText}>{getPatternDescription(pattern)}</Text>
          </View>

          <TouchableOpacity onPress={onClose} style={styles.primaryBtn}>
            <Text style={styles.primaryBtnText}>Got It</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

export const WinnerInspectModal: React.FC<{
  winner: Winner | null;
  onClose: () => void;
}> = ({ winner, onClose }) => {
  if (!winner) return null;
  const winCoordSet = new Set(
    (winner.winningCoordinates || []).map(([r, c]) => `${r}-${c}`)
  );
  const calledSet = new Set(winner.calledNumbersAtWin || []);

  return (
    <Modal visible={Boolean(winner)} transparent animationType="fade" onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.card}>
          <View style={styles.header}>
            <View style={styles.headerLeft}>
              <Trophy size={18} color={COLORS.tealDark} />
              <View>
                <Text style={styles.title}>
                  {winner.displayName} · #{getDisplayCardNumber(winner.cardId)}
                </Text>
                <Text style={styles.subtitle}>
                  {winner.winningPattern} · +{winner.prizeAmount.toFixed(2)} ETB
                </Text>
              </View>
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
              <X size={18} color={COLORS.textMuted} />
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
                          isCalled && styles.winCellCalled,
                          isWinCell && styles.winCellHighlight,
                          isFree && styles.winCellFree,
                        ]}
                      >
                        <Text
                          style={[
                            styles.winCellText,
                            (isWinCell || isFree) && { color: COLORS.white },
                          ]}
                        >
                          {isFree ? 'FREE' : String(val)}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              ))}
            </View>
          ) : (
            <View style={styles.descBox}>
              <Text style={styles.descText}>
                Card matrix snapshot verified on server for Card #{getDisplayCardNumber(winner.cardId)}.
              </Text>
            </View>
          )}

          <TouchableOpacity onPress={onClose} style={styles.primaryBtn}>
            <Text style={styles.primaryBtnText}>Close</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    padding: 20,
  },
  card: {
    backgroundColor: COLORS.surface,
    borderRadius: RADII.xl,
    padding: 18,
    gap: 14,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flexShrink: 1,
  },
  title: {
    fontSize: 16,
    fontWeight: '800',
    color: COLORS.text,
  },
  subtitle: {
    fontSize: 12,
    color: COLORS.textSubtle,
    fontWeight: '600',
  },
  closeBtn: {
    padding: 6,
    borderRadius: RADII.full,
    backgroundColor: COLORS.surfaceAlt,
  },
  diagramBox: {
    alignSelf: 'center',
    backgroundColor: COLORS.navy,
    borderRadius: RADII.lg,
    padding: 12,
    gap: 6,
  },
  diagramHeader: {
    flexDirection: 'row',
    gap: 6,
  },
  diagramColLabel: {
    width: 32,
    textAlign: 'center',
    color: '#93C5FD',
    fontWeight: '800',
    fontSize: 11,
  },
  diagramRow: {
    flexDirection: 'row',
    gap: 6,
  },
  diagramCell: {
    width: 32,
    height: 32,
    borderRadius: 6,
    backgroundColor: 'rgba(30, 58, 138, 0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  diagramCellHighlight: {
    backgroundColor: COLORS.violet,
  },
  diagramCellFree: {
    backgroundColor: COLORS.teal,
  },
  diagramCellText: {
    color: COLORS.white,
    fontWeight: '800',
    fontSize: 12,
  },
  descBox: {
    backgroundColor: COLORS.blueTint,
    borderWidth: 1,
    borderColor: COLORS.blueBorder,
    borderRadius: RADII.md,
    padding: 12,
  },
  descText: {
    color: COLORS.navy,
    fontSize: 12,
    lineHeight: 18,
    fontWeight: '500',
  },
  primaryBtn: {
    backgroundColor: COLORS.navy,
    paddingVertical: 12,
    borderRadius: RADII.md,
    alignItems: 'center',
  },
  primaryBtnText: {
    color: COLORS.white,
    fontWeight: '800',
    fontSize: 14,
  },
  matrixWrap: {
    gap: 5,
  },
  matrixRow: {
    flexDirection: 'row',
    gap: 5,
  },
  winHeaderCell: {
    flex: 1,
    paddingVertical: 5,
    borderRadius: 6,
    alignItems: 'center',
  },
  winHeaderText: {
    color: COLORS.white,
    fontWeight: '800',
    fontSize: 12,
  },
  winCell: {
    flex: 1,
    height: 38,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: COLORS.border,
    backgroundColor: COLORS.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  winCellCalled: {
    backgroundColor: COLORS.blueTint,
    borderColor: COLORS.blueBorder,
  },
  winCellHighlight: {
    backgroundColor: COLORS.violet,
    borderColor: COLORS.violet,
  },
  winCellFree: {
    backgroundColor: COLORS.teal,
    borderColor: COLORS.tealDark,
  },
  winCellText: {
    fontSize: 12,
    fontWeight: '700',
    color: COLORS.text,
  },
});
