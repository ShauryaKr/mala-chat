import Ionicons from '@expo/vector-icons/Ionicons';
import { BlurView } from 'expo-blur';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, type StyleProp, type ViewStyle, View } from 'react-native';

/** A rounded floating piece of dark glass, used for the bars that sit over photo grids. */
export function GlassPill({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[styles.pill, style]}>
      <BlurView intensity={50} tint="dark" experimentalBlurMethod="dimezisBlurView" style={StyleSheet.absoluteFill} />
      {children}
    </View>
  );
}

/** The round glass back button. */
export function GlassBack() {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))}>
      <GlassPill style={styles.round}>
        <Ionicons name="chevron-back" size={26} color="#FFFFFF" />
      </GlassPill>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: { borderRadius: 30, overflow: 'hidden', backgroundColor: 'rgba(30,30,34,0.6)', borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center' },
  round: { width: 52, height: 52 },
});
