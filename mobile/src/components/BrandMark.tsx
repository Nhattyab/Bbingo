import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Stop, Text as SvgText } from 'react-native-svg';
import { DARK_THEME, LIGHT_THEME, type ThemeMode } from '../theme/tokens';

export const BrandMark: React.FC<{
  size?: number;
  showWordmark?: boolean;
  themeMode?: ThemeMode;
}> = ({ size = 34, showWordmark = true, themeMode = 'light' }) => {
  const palette = themeMode === 'dark' ? DARK_THEME : LIGHT_THEME;

  return (
    <View style={styles.row}>
      <Svg width={size} height={size} viewBox="0 0 40 40">
        <Defs>
          <LinearGradient id="badgeRim" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0%" stopColor="#F59E0B" />
            <Stop offset="50%" stopColor="#FDE047" />
            <Stop offset="100%" stopColor="#D97706" />
          </LinearGradient>
          <LinearGradient id="badgeCore" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0%" stopColor="#7F1D1D" />
            <Stop offset="100%" stopColor="#172554" />
          </LinearGradient>
        </Defs>
        <Circle cx="20" cy="20" r="19" fill="url(#badgeRim)" />
        <Circle cx="20" cy="20" r="16.5" fill="url(#badgeCore)" />
        <SvgText
          x="20"
          y="18.5"
          textAnchor="middle"
          fill="#FFFFFF"
          fontSize="7.4"
          fontWeight="900"
          letterSpacing="0.3"
        >
          BINGO
        </SvgText>
        <SvgText
          x="20"
          y="27.5"
          textAnchor="middle"
          fill="#FDE047"
          fontSize="6.8"
          fontWeight="800"
        >
          10:20
        </SvgText>
      </Svg>

      {showWordmark && (
        <View style={styles.wordmarkRow}>
          <Text style={[styles.brandTen, { color: themeMode === 'dark' ? '#38BDF8' : '#0284C7' }]}>
            10
          </Text>
          <Text style={[styles.brandColon, { color: palette.violet }]}>:</Text>
          <Text style={[styles.brandTwenty, { color: themeMode === 'dark' ? '#A78BFA' : '#7C3AED' }]}>
            20
          </Text>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  wordmarkRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  brandTen: {
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: -0.6,
  },
  brandColon: {
    fontSize: 20,
    fontWeight: '900',
    marginHorizontal: 0.5,
  },
  brandTwenty: {
    fontSize: 20,
    fontWeight: '900',
    letterSpacing: -0.6,
  },
});
