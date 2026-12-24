import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import type { ReactNode } from 'react';
import { Platform, StyleSheet, Text, useWindowDimensions, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Pressable } from '@/components/pressable';
import { Night } from '@/constants/brand';
import { DESKTOP_MIN_WIDTH } from '@/lib/layout';

/** Room for one row of controls under the picture. */
const ROW = 76;

export type StageBox = {
  width: number;
  height: number;
  top: number;
  left: number;
  /** There is room for a row of controls under the picture. If not, that row sits on the picture. */
  roomy: boolean;
  /** How far from the picture's bottom edge things on it must stay. */
  foot: number;
  /** How far from the picture's top edge things on it must stay. */
  head: number;
  /** Distance of the control row from the bottom of the screen. */
  row: number;
  desktop: boolean;
};

/**
 * Where a full-screen photo or video goes, for the camera and stories: the whole width and as tall as a phone video
 * (9:16), with a row of controls under it when the screen is long enough. On a computer it is a phone-shaped box.
 */
export function useStage(): StageBox {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  if (Platform.OS === 'web' && width >= DESKTOP_MIN_WIDTH) {
    const tall = Math.max(320, height - 32);
    const wide = Math.round((tall * 9) / 16);
    return { width: wide, height: tall, top: 16, left: Math.round((width - wide) / 2), roomy: false, foot: ROW, head: 12, row: 28, desktop: true };
  }
  const tall = Math.round((width * 16) / 9);
  const roomy = height - insets.top - insets.bottom - tall >= ROW;
  return roomy
    ? { width, height: tall, top: insets.top, left: 0, roomy, foot: 14, head: 12, row: Math.round((height - insets.top - tall - 56 + insets.bottom / 2) / 2), desktop: false }
    : { width, height, top: 0, left: 0, roomy, foot: insets.bottom + ROW, head: insets.top + 10, row: insets.bottom + 12, desktop: false };
}

/** The picture area itself. */
export function Stage({ box, children, color = '#000' }: { box: StageBox; children: ReactNode; color?: string }) {
  return <View style={[styles.stage, { width: box.width, height: box.height, top: box.top, left: box.left, backgroundColor: color, borderRadius: box.roomy || box.desktop ? 18 : 0 }]}>{children}</View>;
}

/** Dark glass, whatever the look of the app: these screens always sit on a photo. */
export const NightGlass = () => <BlurView intensity={36} tint="dark" blurMethod="dimezisBlurView" style={StyleSheet.absoluteFill} />;

/** A round glass button on a photo, with its name beside or under it if there is room. */
export function RoundTool({ icon, label, onPress, on, name, disabled, children, style }: {
  icon?: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
  on?: boolean;
  /** Short words shown next to the icon. */
  name?: string;
  disabled?: boolean;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ ...(on === undefined ? {} : { selected: on }), disabled: !!disabled }} disabled={disabled} onPress={onPress} hitSlop={4} style={[name ? styles.named : undefined, disabled && styles.off, style]}>
      {name ? <Text style={styles.name}>{name}</Text> : null}
      <View style={[styles.round, on && styles.roundOn]}>
        {on ? null : <NightGlass />}
        {children ?? <Ionicons name={icon!} size={23} color={on ? Night.onSaffron : Night.text} />}
      </View>
    </Pressable>
  );
}

/** A wide glass button; `strong` is the saffron one for the next step. */
export function PillButton({ label, icon, onPress, strong, disabled, children, style }: { label: string; icon?: keyof typeof Ionicons.glyphMap; onPress: () => void; strong?: boolean; disabled?: boolean; children?: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!disabled }} disabled={disabled} onPress={onPress} style={[styles.pill, strong && styles.pillStrong, disabled && styles.off, style]}>
      {strong ? null : <NightGlass />}
      {children}
      {icon ? <Ionicons name={icon} size={18} color={strong ? Night.onSaffron : Night.text} /> : null}
      <Text style={[styles.pillText, strong && { color: Night.onSaffron }]} numberOfLines={1}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  stage: { position: 'absolute', overflow: 'hidden' },
  round: { width: 46, height: 46, borderRadius: 16, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(20,20,24,0.36)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.28)' },
  roundOn: { backgroundColor: Night.saffron, borderColor: Night.saffron },
  named: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 10 },
  name: { color: Night.text, fontSize: 14, fontWeight: '700', textShadowColor: 'rgba(0,0,0,0.7)', textShadowRadius: 5, textShadowOffset: { width: 0, height: 1 } },
  pill: { height: 48, borderRadius: 17, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14, backgroundColor: 'rgba(60,60,68,0.5)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.24)' },
  pillStrong: { backgroundColor: Night.saffron, borderColor: Night.saffron },
  pillText: { color: Night.text, fontSize: 15, fontWeight: '700', flexShrink: 1 },
  off: { opacity: 0.4 },
});
