import React from 'react';
import {
  Alert,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArchiveRestore,
  ArrowUpDown,
  CheckSquare,
  Filter,
  Grid2x2,
  Grid3x3,
  LayoutGrid,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Volume2,
} from 'lucide-react-native';
import type { BoardColumnsPref, CardSortPref } from '../services/secureStorage';
import { getThemePalette, RADII, type ThemeMode } from '../theme/tokens';

interface GameSettingsModalProps {
  visible: boolean;
  themeMode: ThemeMode;
  activeColumns: 2 | 3 | 4;
  boardColumnsPref: BoardColumnsPref;
  sortCards: CardSortPref;
  autoCompleteEnabled: boolean;
  hideUnregistered: boolean;
  soundEnabled: boolean;
  voiceCallerEnabled: boolean;
  vibrationEnabled: boolean;
  canRegisterAll: boolean;
  unregisteredCount: number;
  onSelectColumns: (cols: 2 | 3 | 4) => void;
  onCycleSort: () => void;
  onToggleAutoComplete: (val: boolean) => void;
  onToggleHideUnregistered: (val: boolean) => void;
  onToggleSound: (val: boolean) => void;
  onToggleVoice: (val: boolean) => void;
  onToggleVibration: (val: boolean) => void;
  onRegisterAll: () => void;
  onClearMarks: () => void;
  onOpenSavedCards: () => void;
  onClose: () => void;
}

const SORT_LABELS: Record<CardSortPref, string> = {
  default: 'Off',
  registered: 'Registered First',
  marked: 'Most Marked',
};

export const GameSettingsModal: React.FC<GameSettingsModalProps> = ({
  visible,
  themeMode,
  activeColumns,
  sortCards,
  autoCompleteEnabled,
  hideUnregistered,
  soundEnabled,
  voiceCallerEnabled,
  vibrationEnabled,
  canRegisterAll,
  unregisteredCount,
  onSelectColumns,
  onCycleSort,
  onToggleAutoComplete,
  onToggleHideUnregistered,
  onToggleSound,
  onToggleVoice,
  onToggleVibration,
  onRegisterAll,
  onClearMarks,
  onOpenSavedCards,
  onClose,
}) => {
  const palette = getThemePalette(themeMode);
  const insets = useSafeAreaInsets();

  const confirmClear = () => {
    Alert.alert(
      'Reset Marked Numbers',
      'Clear all manually marked numbers across your active Bingo cards?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset Marks',
          style: 'destructive',
          onPress: () => {
            onClearMarks();
            onClose();
          },
        },
      ]
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: palette.backdrop }]}>
        <TouchableOpacity style={styles.dismissArea} activeOpacity={1} onPress={onClose} />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: palette.surface,
              paddingBottom: Math.max(18, insets.bottom + 12),
            },
          ]}
        >
          <View style={[styles.dragHandle, { backgroundColor: palette.borderStrong }]} />

          {/* Header */}
          <View style={styles.header}>
            <View style={[styles.headerIconTile, { backgroundColor: palette.royal }]}>
              <SlidersHorizontal size={20} color="#FFFFFF" />
            </View>
            <Text style={[styles.headerTitle, { color: palette.text }]}>Game Settings</Text>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            contentContainerStyle={styles.scrollBody}
          >
            {/* Top Two Quick Action Tiles */}
            <View style={styles.quickRow}>
              <TouchableOpacity
                onPress={() => {
                  onClose();
                  if (canRegisterAll && unregisteredCount > 0) {
                    onRegisterAll();
                  } else {
                    onOpenSavedCards();
                  }
                }}
                activeOpacity={0.8}
                style={[
                  styles.quickCard,
                  {
                    backgroundColor: palette.royalTint,
                    borderColor: palette.royalBorder,
                  },
                ]}
              >
                <View style={[styles.quickCircle, { backgroundColor: palette.royal }]}>
                  {canRegisterAll && unregisteredCount > 0 ? (
                    <CheckSquare size={18} color="#FFFFFF" />
                  ) : (
                    <ArchiveRestore size={18} color="#FFFFFF" />
                  )}
                </View>
                <Text style={[styles.quickTitle, { color: palette.text }]}>
                  {canRegisterAll && unregisteredCount > 0
                    ? `Register All (${unregisteredCount})`
                    : 'Restore Saved Cards'}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={confirmClear}
                activeOpacity={0.8}
                style={[
                  styles.quickCard,
                  {
                    backgroundColor: palette.dangerTint,
                    borderColor: palette.dangerBorder,
                  },
                ]}
              >
                <View style={[styles.quickCircle, { backgroundColor: palette.danger }]}>
                  <RotateCcw size={18} color="#FFFFFF" />
                </View>
                <Text style={[styles.quickTitle, { color: palette.text }]}>
                  Reset / Clear Marked Numbers
                </Text>
              </TouchableOpacity>
            </View>

            {/* Board Section */}
            <View
              style={[
                styles.sectionCard,
                { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
              ]}
            >
              <View style={styles.sectionLabelRow}>
                <View style={[styles.miniIconBadge, { backgroundColor: palette.tealTint }]}>
                  <LayoutGrid size={14} color={palette.tealDark} />
                </View>
                <Text style={[styles.sectionTitle, { color: palette.text }]}>Board</Text>
              </View>

              <View style={styles.columnsRow}>
                {([2, 3, 4] as const).map((cols) => {
                  const selected = activeColumns === cols;
                  return (
                    <TouchableOpacity
                      key={cols}
                      onPress={() => onSelectColumns(cols)}
                      activeOpacity={0.8}
                      style={[
                        styles.colTile,
                        {
                          backgroundColor: selected ? palette.royalTint : palette.surface,
                          borderColor: selected ? palette.royal : palette.border,
                          borderWidth: selected ? 2 : 1,
                        },
                      ]}
                    >
                      {cols === 2 ? (
                        <Grid2x2 size={24} color={selected ? palette.royal : palette.textSubtle} />
                      ) : cols === 3 ? (
                        <Grid3x3 size={24} color={selected ? palette.royal : palette.textSubtle} />
                      ) : (
                        <LayoutGrid
                          size={24}
                          color={selected ? palette.royal : palette.textSubtle}
                        />
                      )}
                      <Text
                        style={[
                          styles.colNumText,
                          { color: selected ? palette.royal : palette.text },
                        ]}
                      >
                        {cols}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                onPress={onCycleSort}
                style={[styles.sortRow, { borderTopColor: palette.border }]}
              >
                <View style={styles.sortLeft}>
                  <ArrowUpDown size={16} color={palette.textMuted} />
                  <Text style={[styles.rowTitle, { color: palette.text }]}>Sort Cards</Text>
                </View>
                <Text style={[styles.sortValue, { color: palette.textMuted }]}>
                  {SORT_LABELS[sortCards]} ›
                </Text>
              </TouchableOpacity>
            </View>

            {/* While Playing Section */}
            <View
              style={[
                styles.sectionCard,
                { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
              ]}
            >
              <View style={styles.sectionLabelRow}>
                <View style={[styles.miniIconBadge, { backgroundColor: palette.violetTint }]}>
                  <Sparkles size={14} color={palette.violet} />
                </View>
                <Text style={[styles.sectionTitle, { color: palette.text }]}>While playing</Text>
              </View>

              <View
                style={[
                  styles.switchItem,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <Sparkles size={18} color={palette.violet} />
                <View style={styles.switchCopy}>
                  <Text style={[styles.rowTitle, { color: palette.text }]}>
                    Auto-mark called numbers
                  </Text>
                  <Text style={[styles.rowSub, { color: palette.textSubtle }]}>
                    Every called number is marked on your cards.
                  </Text>
                </View>
                <Switch
                  value={autoCompleteEnabled}
                  onValueChange={onToggleAutoComplete}
                  trackColor={{ false: palette.borderStrong, true: palette.teal }}
                  thumbColor="#FFFFFF"
                />
              </View>

              <View
                style={[
                  styles.switchItem,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <Filter size={18} color={palette.royal} />
                <View style={styles.switchCopy}>
                  <Text style={[styles.rowTitle, { color: palette.text }]}>
                    Hide unregistered cards
                  </Text>
                  <Text style={[styles.rowSub, { color: palette.textSubtle }]}>
                    Only the cards you registered stay on the board.
                  </Text>
                </View>
                <Switch
                  value={hideUnregistered}
                  onValueChange={onToggleHideUnregistered}
                  trackColor={{ false: palette.borderStrong, true: palette.teal }}
                  thumbColor="#FFFFFF"
                />
              </View>

              <View
                style={[
                  styles.switchItem,
                  { backgroundColor: palette.surface, borderColor: palette.border },
                ]}
              >
                <Volume2 size={18} color={palette.tealDark} />
                <View style={styles.switchCopy}>
                  <Text style={[styles.rowTitle, { color: palette.text }]}>
                    Sound, Voice & Vibration
                  </Text>
                  <Text style={[styles.rowSub, { color: palette.textSubtle }]}>
                    Audio alerts ({soundEnabled ? 'On' : 'Off'}) · Caller (
                    {voiceCallerEnabled ? 'On' : 'Off'}) · Haptics (
                    {vibrationEnabled ? 'On' : 'Off'})
                  </Text>
                </View>
                <View style={styles.miniToggles}>
                  <Switch
                    value={voiceCallerEnabled}
                    onValueChange={(v) => {
                      onToggleVoice(v);
                      onToggleSound(v || soundEnabled);
                      onToggleVibration(v || vibrationEnabled);
                    }}
                    trackColor={{ false: palette.borderStrong, true: palette.teal }}
                    thumbColor="#FFFFFF"
                  />
                </View>
              </View>
            </View>
          </ScrollView>

          <TouchableOpacity
            onPress={onClose}
            activeOpacity={0.85}
            style={[styles.closeBtn, { backgroundColor: palette.royalTint, borderColor: palette.royalBorder }]}
          >
            <Text style={[styles.closeBtnText, { color: palette.royal }]}>Close</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  dismissArea: {
    flex: 1,
  },
  sheet: {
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
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  headerIconTile: {
    width: 42,
    height: 42,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 19,
    fontWeight: '900',
  },
  scrollBody: {
    gap: 12,
    paddingBottom: 4,
  },
  quickRow: {
    flexDirection: 'row',
    gap: 10,
  },
  quickCard: {
    flex: 1,
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  quickCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickTitle: {
    fontSize: 13,
    fontWeight: '800',
    lineHeight: 17,
  },
  sectionCard: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: 12,
    gap: 10,
  },
  sectionLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  miniIconBadge: {
    width: 26,
    height: 26,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '800',
  },
  columnsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  colTile: {
    flex: 1,
    borderRadius: RADII.md,
    paddingVertical: 12,
    alignItems: 'center',
    gap: 6,
  },
  colNumText: {
    fontSize: 14,
    fontWeight: '900',
  },
  sortRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderTopWidth: 1,
    paddingTop: 10,
    marginTop: 2,
  },
  sortLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sortValue: {
    fontSize: 13,
    fontWeight: '700',
  },
  switchItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: RADII.md,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  switchCopy: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontSize: 13.5,
    fontWeight: '800',
  },
  rowSub: {
    fontSize: 11.5,
    lineHeight: 15,
  },
  miniToggles: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  closeBtn: {
    minHeight: 46,
    borderRadius: RADII.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeBtnText: {
    fontSize: 15,
    fontWeight: '800',
  },
});
