import React from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import type { BingoBall, BingoColumn } from '../shared/types/bingo';
import { BINGO_COLUMN_COLORS, getThemePalette, type ThemeMode } from '../theme/tokens';

const ROWS: { letter: BingoColumn; start: number; end: number }[] = [
  { letter: 'B', start: 1, end: 15 },
  { letter: 'I', start: 16, end: 30 },
  { letter: 'N', start: 31, end: 45 },
  { letter: 'G', start: 46, end: 60 },
  { letter: 'O', start: 61, end: 75 },
];

export const Board75View: React.FC<{
  calledNumbers: BingoBall[];
  latestBall: BingoBall | null;
  themeMode?: ThemeMode;
}> = React.memo(({ calledNumbers, latestBall, themeMode = 'light' }) => {
  const palette = getThemePalette(themeMode);
  const calledSet = new Set(calledNumbers.map((b) => b.number));

  return (
    <View style={styles.container}>
      {ROWS.map((row) => (
        <View key={row.letter} style={styles.boardRow}>
          <View
            style={[
              styles.letterPill,
              { backgroundColor: BINGO_COLUMN_COLORS[row.letter] },
            ]}
          >
            <Text style={styles.letterText}>{row.letter}</Text>
          </View>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.numbersRow}
          >
            {Array.from({ length: row.end - row.start + 1 }, (_, i) => {
              const num = row.start + i;
              const isLatest = latestBall?.number === num;
              const isCalled = calledSet.has(num);
              return (
                <View
                  key={num}
                  style={[
                    styles.numBox,
                    {
                      backgroundColor: isLatest
                        ? palette.teal
                        : isCalled
                        ? palette.navy
                        : palette.surfaceAlt,
                      borderColor: isLatest
                        ? palette.tealDark
                        : isCalled
                        ? palette.navy
                        : palette.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.numText,
                      {
                        color: isLatest || isCalled ? '#FFFFFF' : palette.textSubtle,
                        fontWeight: isLatest ? '900' : '700',
                      },
                    ]}
                  >
                    {num}
                  </Text>
                </View>
              );
            })}
          </ScrollView>
        </View>
      ))}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    gap: 5,
  },
  boardRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  letterPill: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  letterText: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 12,
  },
  numbersRow: {
    flexDirection: 'row',
    gap: 4,
    paddingRight: 4,
  },
  numBox: {
    width: 27,
    height: 27,
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  numText: {
    fontSize: 11,
    fontVariant: ['tabular-nums'],
  },
});
