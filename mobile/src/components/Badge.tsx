import React from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { DARK_THEME, LIGHT_THEME, RADII, type ThemeMode } from '../theme/tokens';

export type BadgeTone = 'primary' | 'accent' | 'secondary' | 'success' | 'warning' | 'danger' | 'neutral';

export const Badge: React.FC<{
  label: string;
  tone?: BadgeTone;
  themeMode?: ThemeMode;
  style?: ViewStyle;
}> = ({ label, tone = 'neutral', themeMode = 'light', style }) => {
  const palette = themeMode === 'dark' ? DARK_THEME : LIGHT_THEME;
  const toneMap: Record<BadgeTone, { bg: string; border: string; text: string }> = {
    primary: { bg: palette.blueTint, border: palette.blueBorder, text: themeMode === 'dark' ? '#93C5FD' : palette.navy },
    accent: { bg: palette.tealTint, border: palette.tealBorder, text: palette.tealDark },
    secondary: { bg: palette.violetTint, border: palette.violetBorder, text: palette.violet },
    success: { bg: palette.successTint, border: palette.successBorder, text: palette.success },
    warning: { bg: palette.warningTint, border: palette.warningBorder, text: palette.warning },
    danger: { bg: palette.dangerTint, border: palette.dangerBorder, text: palette.danger },
    neutral: { bg: palette.surfaceAlt, border: palette.border, text: palette.textMuted },
  };
  const colors = toneMap[tone];

  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: colors.bg, borderColor: colors.border },
        style,
      ]}
    >
      <Text style={[styles.text, { color: colors.text }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.full,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  text: {
    fontSize: 11,
    fontWeight: '700',
  },
});
