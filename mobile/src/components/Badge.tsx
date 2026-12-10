import React from 'react';
import { StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { COLORS, RADII } from '../theme/tokens';

export type BadgeTone = 'primary' | 'accent' | 'secondary' | 'success' | 'warning' | 'danger' | 'neutral';

const TONE_STYLES: Record<BadgeTone, { bg: string; border: string; text: string }> = {
  primary: { bg: COLORS.blueTint, border: COLORS.blueBorder, text: COLORS.navy },
  accent: { bg: COLORS.tealTint, border: COLORS.tealBorder, text: COLORS.tealDark },
  secondary: { bg: COLORS.violetTint, border: COLORS.violetBorder, text: COLORS.violet },
  success: { bg: COLORS.successTint, border: COLORS.successBorder, text: COLORS.success },
  warning: { bg: COLORS.warningTint, border: COLORS.warningBorder, text: COLORS.warning },
  danger: { bg: COLORS.dangerTint, border: COLORS.dangerBorder, text: COLORS.danger },
  neutral: { bg: COLORS.surfaceAlt, border: COLORS.border, text: COLORS.textMuted },
};

export const Badge: React.FC<{
  label: string;
  tone?: BadgeTone;
  style?: ViewStyle;
}> = ({ label, tone = 'neutral', style }) => {
  const palette = TONE_STYLES[tone];
  return (
    <View
      style={[
        styles.badge,
        { backgroundColor: palette.bg, borderColor: palette.border },
        style,
      ]}
    >
      <Text style={[styles.text, { color: palette.text }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
};

const styles = StyleSheet.create({
  badge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: RADII.sm,
    borderWidth: 1,
    alignSelf: 'flex-start',
  },
  text: {
    fontSize: 11,
    fontWeight: '700',
  },
});
