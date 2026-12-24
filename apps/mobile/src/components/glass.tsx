import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import { createContext, useContext, type ReactNode } from 'react';
import { Modal, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { Pressable } from '@/components/pressable';
import { Brand, themed, ink } from '@/constants/brand';
import { useKeyboardHeight } from '@/lib/keyboard';

/** A full-screen dimmed layer with floating glass panels on top. Tapping outside closes it. */
export function GlassModal({ visible, onClose, children }: { visible: boolean; onClose: () => void; children: ReactNode }) {
  // While a keyboard is up, the panels stand in the space above it.
  const keyboard = useKeyboardHeight();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      {/* The close area sits behind the panels, not around them, so lists inside a panel scroll from anywhere. */}
      <View style={[styles.shade, keyboard > 0 && { paddingBottom: keyboard + 12, paddingTop: 50 }]}>
        <Pressable accessibilityLabel="Close menu" style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.stack} pointerEvents="box-none">{children}</View>
      </View>
    </Modal>
  );
}

/** See-through dark glass: blurs what is behind it. Without blur support it is just a darker translucent panel. */
export function GlassPanel({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.panel, style]}>
      <BlurView intensity={45} tint={Brand.scheme} blurMethod="dimezisBlurView" style={StyleSheet.absoluteFill} />
      {children}
    </View>
  );
}

/** Inside this, menu rows are smaller, for a menu that shouldn't fill the screen. */
export const GlassSmall = createContext(false);

export function GlassItem({ icon, label, onPress, danger, sub }: {
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  danger?: boolean;
  sub?: string;
}) {
  const small = useContext(GlassSmall);
  const color = danger ? Brand.danger : Brand.text;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [styles.item, small && styles.itemSmall, pressed && styles.itemPressed]}>
      <Ionicons name={icon} size={small ? 19 : 22} color={danger ? Brand.danger : Brand.accent} />
      <View style={styles.itemWords}>
        <Text style={[styles.itemText, small && styles.itemTextSmall, { color }]}>{label}</Text>
        {sub ? <Text style={styles.itemSub}>{sub}</Text> : null}
      </View>
    </Pressable>
  );
}

/** A text-and-buttons dialog in glass: title and words and buttons go inside. */
export function GlassDialog({ visible, onClose, children }: { visible: boolean; onClose: () => void; children: ReactNode }) {
  return (
    <GlassModal visible={visible} onClose={onClose}>
      <GlassPanel style={styles.dialog}>{children}</GlassPanel>
    </GlassModal>
  );
}

export const GlassDivider = () => <View style={styles.divider} />;

const styles = themed(() => StyleSheet.create({
  shade: { flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 20 },
  stack: { flexShrink: 1, width: '100%', maxWidth: 360, alignSelf: 'center', gap: 12 },
  panel: {
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: Brand.glass,
    borderWidth: 1,
    borderColor: ink(0.14),
  },
  dialog: { padding: 20, gap: 12 },
  item: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 52, paddingHorizontal: 20, paddingVertical: 8 },
  // 44 is the smallest height that is easy to tap.
  itemSmall: { gap: 12, minHeight: 44, paddingHorizontal: 14, paddingVertical: 6 },
  itemTextSmall: { fontSize: 15 },
  itemPressed: { backgroundColor: ink(0.08) },
  itemWords: { flex: 1 },
  itemText: { fontSize: 17, fontWeight: '500' },
  itemSub: { color: Brand.silver, fontSize: 13 },
  divider: { height: 1, backgroundColor: ink(0.12), marginHorizontal: 16 },
}));
