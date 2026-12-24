import { StyleSheet, Text } from 'react-native';

import { Pressable } from '@/components/pressable';
import { Brand, themed } from '@/constants/brand';

/** A wide, quiet button (grey, like Edit profile). The saffron Button is for the main action of a screen. */
export function PressableLabel({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.button}>
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

const styles = themed(() => StyleSheet.create({
  button: { minHeight: 48, borderRadius: 12, backgroundColor: Brand.raised, alignItems: 'center', justifyContent: 'center' },
  text: { color: Brand.text, fontSize: 16, fontWeight: '600' },
}));
