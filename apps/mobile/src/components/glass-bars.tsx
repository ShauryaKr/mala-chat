import { Pressable } from '@/components/pressable';
import { Brand, ink, themed } from '@/constants/brand';
import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import { goBack } from '@/lib/nav';
import type { ReactNode } from 'react';
import { StyleSheet, type StyleProp, type ViewStyle, View } from 'react-native';

/** A rounded floating piece of dark glass, used for the bars that sit over photo grids. */
export function GlassPill({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.pill, style]}>
      <BlurView intensity={50} tint={Brand.scheme} blurMethod="dimezisBlurView" style={StyleSheet.absoluteFill} />
      {children}
    </View>
  );
}

/** The round glass back button. */
export function GlassBack() {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => goBack()}>
      <GlassPill style={styles.round}>
        <Ionicons name="chevron-back" size={26} color={Brand.text} />
      </GlassPill>
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  pill: { borderRadius: 30, overflow: 'hidden', backgroundColor: Brand.glass, borderWidth: StyleSheet.hairlineWidth, borderColor: ink(0.18), alignItems: 'center', justifyContent: 'center' },
  round: { width: 52, height: 52 },
}));
