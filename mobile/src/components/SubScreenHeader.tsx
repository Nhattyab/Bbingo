import React from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowLeft } from 'lucide-react-native';
import { getThemePalette, type ThemeMode } from '../theme/tokens';

interface SubScreenHeaderProps {
  title: string;
  subtitle?: string;
  themeMode: ThemeMode;
  onBack: () => void;
  rightSlot?: React.ReactNode;
}

export const SubScreenHeader: React.FC<SubScreenHeaderProps> = ({
  title,
  subtitle,
  themeMode,
  onBack,
  rightSlot,
}) => {
  const palette = getThemePalette(themeMode);
  const insets = useSafeAreaInsets();

  return (
    <View
      style={[
        styles.header,
        {
          paddingTop: Math.max(10, insets.top + 6),
          backgroundColor: palette.surface,
          borderBottomColor: palette.border,
        },
      ]}
    >
      <TouchableOpacity
        onPress={onBack}
        style={[
          styles.backBtn,
          { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
        ]}
        accessibilityLabel="Go back"
      >
        <ArrowLeft size={20} color={palette.text} />
      </TouchableOpacity>

      <View style={styles.titleWrap}>
        <Text style={[styles.title, { color: palette.text }]} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={[styles.subtitle, { color: palette.textSubtle }]} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>

      {rightSlot ? <View>{rightSlot}</View> : <View style={{ width: 38 }} />}
    </View>
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingBottom: 12,
    borderBottomWidth: 1,
    gap: 10,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleWrap: {
    flex: 1,
  },
  title: {
    fontSize: 17,
    fontWeight: '900',
  },
  subtitle: {
    fontSize: 11.5,
    fontWeight: '600',
    marginTop: 1,
  },
});
