import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArchiveRestore, Minus, Plus, Sparkles, X } from 'lucide-react-native';
import { getThemePalette, RADII, type ThemeMode } from '../theme/tokens';

interface GenerateCardsModalProps {
  visible: boolean;
  themeMode: ThemeMode;
  currentCount: number;
  maxAllowed: number;
  entryPrice: number;
  busy: boolean;
  onGenerate: (count: number) => Promise<void>;
  onOpenSavedCards: () => void;
  onClose: () => void;
}

export const GenerateCardsModal: React.FC<GenerateCardsModalProps> = ({
  visible,
  themeMode,
  currentCount,
  maxAllowed,
  entryPrice,
  busy,
  onGenerate,
  onOpenSavedCards,
  onClose,
}) => {
  const palette = getThemePalette(themeMode);
  const insets = useSafeAreaInsets();
  const remaining = Math.max(0, maxAllowed - currentCount);
  const [quantity, setQuantity] = useState(1);

  useEffect(() => {
    if (visible) {
      setQuantity(remaining > 0 ? 1 : 0);
    }
  }, [visible, remaining]);

  const maxStep = Math.max(1, remaining);

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: palette.backdrop }]}>
        <TouchableOpacity style={styles.dismiss} activeOpacity={1} onPress={onClose} />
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

          <View style={styles.header}>
            <View style={[styles.iconTile, { backgroundColor: palette.royal }]}>
              <Plus size={20} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={[styles.title, { color: palette.text }]}>Add Bingo Cards</Text>
              <Text style={[styles.sub, { color: palette.textSubtle }]}>
                Active cards: {currentCount} / {maxAllowed} · Entry:{' '}
                {entryPrice > 0 ? `${entryPrice.toFixed(2)} ETB` : 'Free'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              style={[styles.closeCircle, { backgroundColor: palette.surfaceAlt }]}
            >
              <X size={18} color={palette.textMuted} />
            </TouchableOpacity>
          </View>

          {remaining <= 0 ? (
            <View
              style={[
                styles.limitBox,
                { backgroundColor: palette.warningTint, borderColor: palette.warningBorder },
              ]}
            >
              <Text style={[styles.limitText, { color: palette.warning }]}>
                You already have the maximum {maxAllowed} cards. Delete an unregistered card to
                generate new ones.
              </Text>
            </View>
          ) : (
            <>
              <View
                style={[
                  styles.stepperBox,
                  { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
                ]}
              >
                <Text style={[styles.stepperLabel, { color: palette.textMuted }]}>
                  How many cards?
                </Text>
                <View style={styles.stepperRow}>
                  <TouchableOpacity
                    onPress={() => setQuantity((q) => Math.max(1, q - 1))}
                    style={[
                      styles.stepBtn,
                      { backgroundColor: palette.surface, borderColor: palette.borderStrong },
                    ]}
                  >
                    <Minus size={18} color={palette.text} />
                  </TouchableOpacity>

                  <Text style={[styles.qtyText, { color: palette.text }]}>{quantity}</Text>

                  <TouchableOpacity
                    onPress={() => setQuantity((q) => Math.min(maxStep, q + 1))}
                    style={[
                      styles.stepBtn,
                      { backgroundColor: palette.surface, borderColor: palette.borderStrong },
                    ]}
                  >
                    <Plus size={18} color={palette.text} />
                  </TouchableOpacity>
                </View>

                {/* Quick presets */}
                <View style={styles.presetsRow}>
                  {[1, 2, 3, 5].filter((n) => n <= remaining).map((n) => (
                    <TouchableOpacity
                      key={n}
                      onPress={() => setQuantity(n)}
                      style={[
                        styles.presetChip,
                        {
                          backgroundColor: quantity === n ? palette.violet : palette.surface,
                          borderColor: quantity === n ? palette.violet : palette.borderStrong,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.presetText,
                          { color: quantity === n ? '#FFFFFF' : palette.text },
                        ]}
                      >
                        +{n}
                      </Text>
                    </TouchableOpacity>
                  ))}
                  {remaining > 1 && (
                    <TouchableOpacity
                      onPress={() => setQuantity(remaining)}
                      style={[
                        styles.presetChip,
                        {
                          backgroundColor:
                            quantity === remaining ? palette.violet : palette.surface,
                          borderColor:
                            quantity === remaining ? palette.violet : palette.borderStrong,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.presetText,
                          { color: quantity === remaining ? '#FFFFFF' : palette.text },
                        ]}
                      >
                        Max ({remaining})
                      </Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>

              <TouchableOpacity
                onPress={() => void onGenerate(quantity)}
                disabled={busy || quantity <= 0}
                activeOpacity={0.85}
                style={[styles.primaryBtn, { backgroundColor: palette.royal }]}
              >
                {busy ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <>
                    <Sparkles size={16} color="#FFFFFF" />
                    <Text style={styles.primaryBtnText}>
                      Generate {quantity} {quantity === 1 ? 'Card' : 'Cards'}
                    </Text>
                  </>
                )}
              </TouchableOpacity>
            </>
          )}

          <TouchableOpacity
            onPress={() => {
              onClose();
              onOpenSavedCards();
            }}
            style={[
              styles.secondaryBtn,
              { backgroundColor: palette.surfaceAlt, borderColor: palette.border },
            ]}
          >
            <ArchiveRestore size={16} color={palette.violet} />
            <Text style={[styles.secondaryBtnText, { color: palette.text }]}>
              Restore from Saved Cards
            </Text>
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
  dismiss: {
    flex: 1,
  },
  sheet: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingHorizontal: 18,
    paddingTop: 10,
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
  iconTile: {
    width: 42,
    height: 42,
    borderRadius: RADII.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 18,
    fontWeight: '900',
  },
  sub: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  closeCircle: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  limitBox: {
    borderRadius: RADII.md,
    borderWidth: 1,
    padding: 12,
  },
  limitText: {
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 18,
  },
  stepperBox: {
    borderRadius: RADII.lg,
    borderWidth: 1,
    padding: 14,
    gap: 12,
    alignItems: 'center',
  },
  stepperLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  stepperRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 22,
  },
  stepBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtyText: {
    fontSize: 28,
    fontWeight: '900',
    minWidth: 40,
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
  },
  presetsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'center',
  },
  presetChip: {
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: RADII.full,
    borderWidth: 1,
  },
  presetText: {
    fontSize: 12.5,
    fontWeight: '800',
  },
  primaryBtn: {
    minHeight: 48,
    borderRadius: RADII.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  primaryBtnText: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '800',
  },
  secondaryBtn: {
    minHeight: 44,
    borderRadius: RADII.lg,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  secondaryBtnText: {
    fontSize: 13.5,
    fontWeight: '700',
  },
});
